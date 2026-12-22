// Keeps pictures on the phone in IndexedDB, the browser's built-in storage.
//   pictures: the puzzle itself, written once
//   photos:   the cropped photo, kept for the finish
//   progress: which squares are painted, written after every stroke
//   drafts:   pictures waiting in the gift maker
//   extras:   the hint count
//   videos:   home videos that earn hints. Ones still in the gift maker have 'draft:' ids
const Store = (() => {
  const STORES = ['pictures', 'photos', 'progress', 'drafts', 'extras', 'videos'];
  const HINTS = { start: 3, each: 3, cap: 10, ad: 2 };
  let opening = null;

  function connect() {
    opening ??= new Promise((done, fail) => {
      const ask = indexedDB.open('pixel-painter', 4);
      ask.onupgradeneeded = () => {
        for (const name of STORES) {
          if (!ask.result.objectStoreNames.contains(name)) ask.result.createObjectStore(name, { keyPath: 'id' });
        }
      };
      ask.onerror = () => fail(ask.error);
      ask.onsuccess = () => {
        const db = ask.result;
        db.onclose = () => { opening = null; };
        db.onversionchange = () => { db.close(); opening = null; };
        done(db);
      };
    });
    opening.catch(() => { opening = null; });
    return opening;
  }

  // Runs one all-or-nothing batch of work. iPhones sometimes drop the storage
  // connection while the app is in the background, so try a second time.
  async function run(mode, work, again = true) {
    try {
      const db = await connect();
      return await new Promise((done, fail) => {
        const tx = db.transaction(STORES, mode);
        const out = work(...STORES.map((s) => tx.objectStore(s)));
        tx.oncomplete = () => done(out?.result ?? out);
        tx.onabort = () => fail(tx.error ?? new Error('Storage stopped'));
      });
    } catch (err) {
      if (!again || err?.name === 'QuotaExceededError') throw err;
      opening?.then((db) => db.close(), () => {});
      opening = null;
      return run(mode, work, false);
    }
  }

  const add = (picture, photo, progress) => run('readwrite', (pictures, photos, all) => {
    pictures.put(picture);
    if (photo) photos.put({ id: picture.id, ...photo });
    all.put(progress);
  });

  // Painted squares are only ever added, so an older open copy of the app can
  // never wipe out newer painting.
  function mergeInto(all, progress) {
    const ask = all.get(progress.id);
    ask.onsuccess = () => {
      const old = ask.result;
      if (!old) return; // the picture was deleted
      const filled = progress.filled.slice();
      old.filled.forEach((v, i) => { if (v) filled[i] = 1; });
      const newest = progress.updated >= old.updated ? progress : old;
      all.put({ ...newest, filled, revealed: Boolean(old.revealed || progress.revealed), paid: Boolean(old.paid || progress.paid) });
    };
  }

  // IndexedDB takes a moment to write. If the app is closed in that moment the
  // last stroke would be lost, so first jot the painted squares in localStorage,
  // which writes at once, and pick up any leftover jotting at the next start.
  const NOTE = 'pixel-painter-stroke:';
  let turn = 0;

  function jot(progress) {
    const bits = new Uint8Array(Math.ceil(progress.filled.length / 8));
    progress.filled.forEach((v, i) => { if (v) bits[i >> 3] |= 1 << (i & 7); });
    const note = JSON.stringify({ ...progress, filled: toText(bits), size: progress.filled.length, turn: ++turn });
    try { localStorage.setItem(NOTE + progress.id, note); } catch { /* the main save still runs */ }
    return note;
  }

  function dropNote(id, note) {
    try {
      if (note === undefined || localStorage.getItem(NOTE + id) === note) localStorage.removeItem(NOTE + id);
    } catch { /* nothing to drop */ }
  }

  async function saveProgress(progress) {
    const note = jot(progress);
    await run('readwrite', (_, __, all) => mergeInto(all, progress));
    dropNote(progress.id, note);
  }

  async function recover() {
    let notes = [];
    try {
      notes = Object.keys(localStorage).filter((k) => k.startsWith(NOTE)).map((k) => [k, localStorage.getItem(k)]);
    } catch { return; }
    for (const [key, note] of notes) {
      const id = key.slice(NOTE.length);
      let progress;
      try {
        const { size, turn: _, ...rest } = JSON.parse(note);
        const bits = toBytes(rest.filled);
        progress = { ...rest, filled: Uint8Array.from({ length: size }, (_, i) => (bits[i >> 3] >> (i & 7)) & 1) };
      } catch {
        dropNote(id, note);
        continue;
      }
      await run('readwrite', (_, __, all) => mergeInto(all, progress));
      dropNote(id, note);
    }
  }

  async function remove(id) {
    await run('readwrite', (...stores) => { stores.forEach((s) => s.delete(id)); });
    dropNote(id);
  }

  async function list() {
    await recover().catch(() => {}); // a full phone must not hide the gallery
    const [pictures, progress] = await run('readonly', (p, _, g) => [p.getAll(), g.getAll()])
      .then((asks) => asks.map((a) => a.result));
    const byId = new Map(progress.map((g) => [g.id, g]));
    return pictures.filter((p) => byId.has(p.id))
      .map((p) => ({ ...p, progress: byId.get(p.id) }))
      .sort((a, b) => b.progress.updated - a.progress.updated);
  }

  const photo = (id) => run('readonly', (_, photos) => photos.get(id));

  // ---------- Hints ----------
  // Reads the count, hands it to `change`, and saves what comes back.
  function withHints(extras, change) {
    const ask = extras.get('hints');
    ask.onsuccess = () => {
      const left = Math.min(HINTS.cap, Math.max(0, change(ask.result?.left ?? HINTS.start)));
      extras.put({ id: 'hints', left });
    };
  }
  const hints = async () => (await run('readonly', (_, __, ___, ____, extras) => extras.get('hints')))?.left ?? HINTS.start;
  const useHint = () => run('readwrite', (_, __, ___, ____, extras) => withHints(extras, (n) => n - 1));

  // Pays for a finished picture, once. Both changes are saved together, so
  // closing the app halfway can't lose the hints or pay twice.
  async function earnHints(id) {
    const out = { added: 0 };
    await run('readwrite', (_, __, all, ___, extras) => {
      const ask = all.get(id);
      ask.onsuccess = () => {
        const progress = ask.result;
        if (!progress || progress.paid || !progress.filled.every(Boolean)) return;
        all.put({ ...progress, paid: true });
        withHints(extras, (n) => {
          out.added = Math.max(0, Math.min(HINTS.cap, n + HINTS.each) - n);
          return n + out.added;
        });
      };
    });
    return { ...out, left: await hints() };
  }

  // Adds hints up to the cap. Returns how many fitted.
  async function addHints(more) {
    let added = 0;
    await run('readwrite', (_, __, ___, ____, extras) => withHints(extras, (n) => {
      added = Math.max(0, Math.min(HINTS.cap, n + more) - n);
      return n + added;
    }));
    return { added, left: await hints() };
  }

  // ---------- Videos ----------
  const DRAFT = 'draft:';
  const onVideos = (mode, work) => run(mode, (_, __, ___, ____, _____, videos) => work(videos));
  const isDraft = (id) => id.startsWith(DRAFT);
  const videoIds = async () => (await onVideos('readonly', (v) => v.getAllKeys())).filter((id) => !isDraft(id));
  const video = (id) => onVideos('readonly', (v) => v.get(id));
  const videos = async () => (await onVideos('readonly', (v) => v.getAll()))
    .map((v) => ({ ...v, draft: isDraft(v.id) }))
    .sort((a, b) => a.created - b.created);
  const saveVideoDraft = ({ type, bytes }) =>
    onVideos('readwrite', (v) => { v.put({ id: DRAFT + crypto.randomUUID(), created: Date.now(), type, bytes }); });
  const removeVideo = (id) => onVideos('readwrite', (v) => { v.delete(id); });

  // ---------- Gift maker drafts ----------
  const saveDraft = (draft) => run('readwrite', (_, __, ___, drafts) => { drafts.put(draft); });
  const removeDraft = (id) => run('readwrite', (_, __, ___, drafts) => { drafts.delete(id); });
  const drafts = async () => (await run('readonly', (_, __, ___, all) => all.getAll()))
    .sort((a, b) => a.created - b.created);

  // ---------- Files: backups and gifts ----------
  function toText(bytes) {
    let s = '';
    for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192));
    return btoa(s);
  }
  const toBytes = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

  // Notes are scrambled so a glance at the file can't spoil them. This is not a
  // lock: someone determined could still read them.
  const hide = (note) => toText(new TextEncoder().encode(note));
  const unhide = (text) => new TextDecoder().decode(toBytes(text));

  // Shapes pictures are mostly long runs of one color, so files store the runs.
  function squeeze(cells) {
    const out = [];
    for (let i = 0; i < cells.length;) {
      let k = 1;
      while (k < 255 && cells[i + k] === cells[i]) k++;
      out.push(k, cells[i]);
      i += k;
    }
    return Uint8Array.from(out);
  }
  function unsqueeze(runs, length) {
    const out = new Uint8Array(length);
    let at = 0;
    for (let i = 0; i < runs.length; i += 2) {
      if (at + runs[i] > length) throw new Error('Damaged picture');
      out.fill(runs[i + 1], at, at += runs[i]);
    }
    if (at !== length) throw new Error('Damaged picture');
    return out;
  }

  function wrap({ progress, note, ...p }, photo) {
    return {
      ...p,
      hidden: note ? hide(note) : undefined,
      puzzle: { ...p.puzzle, cells: toText(Puzzle.isShapes(p.puzzle) ? squeeze(p.puzzle.cells) : p.puzzle.cells) },
      progress: progress && { ...progress, filled: toText(progress.filled) },
      photo: photo && { type: photo.type, bytes: toText(new Uint8Array(photo.bytes)) },
    };
  }

  // Videos are big, so they ride behind the text as they are, and the file ends
  // with a tag saying how long the text is. Files without videos are only text.
  const TAG = 'DABBLE-VIDEOS:';
  const TAIL = TAG.length + 12;

  function pack(content, videos) {
    if (!videos.length) return [JSON.stringify(content)];
    const list = videos.map(({ id, created, type, bytes }) =>
      ({ id: isDraft(id) ? id.slice(DRAFT.length) : id, created, type, size: bytes.byteLength }));
    const text = new TextEncoder().encode(JSON.stringify({ ...content, videos: list }));
    return [text, ...videos.map((v) => v.bytes), TAG + String(text.length).padStart(12, '0')];
  }

  async function unpack(file) {
    const tail = await file.slice(-TAIL).text();
    if (!tail.startsWith(TAG)) return { content: JSON.parse(await file.text()), videos: [] };
    let at = Number(tail.slice(TAG.length));
    const content = JSON.parse(await file.slice(0, at).text());
    const videos = [];
    for (const { id, created, type, size } of content.videos) {
      const fine = typeof id === 'string' && id && !isDraft(id) && /^video\//.test(type) && Number.isInteger(size) && size > 0;
      if (!fine) throw new Error('Damaged video');
      videos.push({ id, created: Number(created) || 0, type, bytes: await file.slice(at, at += size).arrayBuffer() });
    }
    if (at + TAIL !== file.size) throw new Error('Damaged video');
    return { content, videos };
  }

  // Gives back the parts of the file, for `new File(parts, ...)`.
  function wrapGift(items, videos) {
    const pictures = items.map(({ photo, title, ...d }, i) =>
      wrap({ ...d, gift: true, title: title.trim() || `Gift ${i + 1}`, note: d.note.trim() }, photo));
    return pack({ kind: 'pixel-painter-gift', version: 1, pictures }, videos);
  }

  async function backup() {
    const pictures = await list();
    const photos = new Map((await run('readonly', (_, p) => p.getAll())).map((p) => [p.id, p]));
    const out = pictures.map((p) => wrap(p, photos.get(p.id)));
    const ads = (await videos()).filter((v) => !v.draft);
    const parts = pack({ kind: 'pixel-painter-backup', version: 1, hints: await hints(), pictures: out }, ads);
    return { count: out.length, videos: ads.length, parts };
  }

  // Check everything before touching storage, so a bad file changes nothing.
  function readPicture({ photo, progress, hidden, ...p }) {
    const { type, n, palette } = p.puzzle;
    const shapes = type === 'shapes';
    if (type !== undefined && !shapes) throw new Error('Made by a newer app');
    if (!Number.isInteger(n) || n < 1 || (shapes ? n !== Shapes.N : n > 256)) throw new Error('Damaged picture');
    const cells = shapes ? unsqueeze(toBytes(p.puzzle.cells), n * n) : toBytes(p.puzzle.cells);
    if (cells.length !== n * n) throw new Error('Damaged picture');
    const puzzle = { ...(shapes && { type }), n, cells, palette };
    const items = Puzzle.itemColors(puzzle);
    const filled = progress ? toBytes(progress.filled) : new Uint8Array(items.length); // gifts start blank
    const words = { title: p.title ?? '', note: hidden ? unhide(hidden) : '' };
    const byte = (v) => Number.isInteger(v) && v >= 0 && v <= 255;
    const fine = typeof p.id === 'string' && p.id && filled.length === items.length && filled.every((v) => v <= 1) &&
      Array.isArray(palette) && palette.length > 0 && palette.length <= 255 &&
      palette.every((c) => c.rgb.length === 3 && c.rgb.every(byte)) &&
      cells.every((c) => c < palette.length);
    if (!fine || typeof words.title !== 'string') throw new Error('Damaged picture');
    const count = palette.map(() => 0);
    items.forEach((c) => count[c]++);
    return {
      picture: { ...p, ...words, puzzle: { ...puzzle, palette: palette.map((c, i) => ({ rgb: c.rgb, count: count[i] })) } },
      photo: photo && { type: String(photo.type), bytes: toBytes(photo.bytes).buffer },
      progress: { color: 0, spot: null, ...progress, id: p.id, updated: Number(progress?.updated) || 0, filled },
    };
  }

  // Opens a backup or a gift. Adds missing pictures, keeps all painting from
  // both copies, and deletes nothing.
  async function openFile(source) {
    const { content: file, videos: ads } = await unpack(source);
    const gift = file.kind === 'pixel-painter-gift';
    if (!(gift || file.kind === 'pixel-painter-backup') || file.version !== 1) throw new Error('Not our file');
    const items = file.pictures.map(readPicture);
    // The first gift goes at the top of the gallery.
    if (gift) items.forEach((it, i) => { it.progress.updated = Date.now() - i; });
    const have = new Set((await list()).map((p) => p.id));
    const haveAds = new Set(await videoIds());
    await run('readwrite', (pictures, photos, all, _, extras, videoStore) => {
      ads.forEach((v) => videoStore.put(v));
      // Keep whichever hint count is higher, so restoring never costs her any.
      if (!gift && Number.isInteger(file.hints)) withHints(extras, (n) => Math.max(n, file.hints));
      for (const { picture, photo, progress } of items) {
        if (have.has(picture.id)) {
          if (gift) { // opened again, perhaps with a corrected note
            const ask = pictures.get(picture.id);
            ask.onsuccess = () => pictures.put({ ...ask.result, title: picture.title, note: picture.note });
          } else mergeInto(all, progress);
        } else {
          pictures.put(picture);
          if (photo) photos.put({ id: picture.id, ...photo });
          all.put(progress);
        }
      }
    });
    return {
      gift,
      total: items.length,
      added: items.filter((i) => !have.has(i.picture.id)).length,
      videos: ads.filter((v) => !haveAds.has(v.id)).length,
    };
  }

  return { add, saveProgress, remove, list, photo, saveDraft, removeDraft, drafts, HINTS, hints, useHint, earnHints, addHints, videoIds, video, videos, saveVideoDraft, removeVideo, wrapGift, backup, openFile };
})();
