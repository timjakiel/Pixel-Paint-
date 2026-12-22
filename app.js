{
  // Add or change sizes here; the rest of the page follows this list.
  // minArea, thin and passes say how small, how narrow and how smoothed shapes get.
  const SIZES = [
    { id: 'easy', name: 'Easy', grid: 48, pixels: { colors: 16 },
      shapes: { colors: 16, hint: 'Chunky', minArea: 260, thin: 3, passes: 5 } },
    { id: 'medium', name: 'Medium', grid: 64, pixels: { colors: 24 },
      shapes: { colors: 24, hint: 'Bigger', minArea: 120, thin: 2.6, passes: 4 } },
    { id: 'hard', name: 'Hard', grid: 96, pixels: { colors: 32 },
      shapes: { colors: 36, hint: 'Smaller', minArea: 36, thin: 2, passes: 2 } },
    { id: 'huge', name: 'Huge', grid: 128, pixels: { colors: 40 },
      shapes: { colors: 48, hint: 'Tiny', minArea: 14, thin: 1.5, passes: 1 } },
  ];
  const START_SIZE = 'medium';
  const VERSION = '6.3'; // keep the same as in sw.js
  const MAX_PHOTO = 2048; // longest side kept in memory; iPhones limit canvas size

  const $ = (id) => document.getElementById(id);
  const css = (rgb) => `rgb(${rgb.join(',')})`;
  const inkOn = ([r, g, b]) => (0.299 * r + 0.587 * g + 0.114 * b > 140 ? '#111' : '#fff');

  const framed = window.top !== window; // true on the private test page
  let levels = null; // the photo, plus smaller copies
  let crop = null; // { x, y, size } in photo pixels
  let sampled = null; // averaged squares; null when the crop or size changed
  let size = SIZES.find((s) => s.id === START_SIZE);
  let tab = 'frame'; // frame, pixels or shapes
  let style = 'pixels'; // the style last looked at
  let forGift = false; // the photo being framed goes into the gift maker
  let latest = null; // the puzzle now in the preview
  const chosenColors = Object.fromEntries(['pixels', 'shapes'].map((k) =>
    [k, Object.fromEntries(SIZES.map((s) => [s.id, s[k].colors]))]));

  // ---------- Loading a photo ----------
  let loadId = 0;
  $('file').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    e.target.value = ''; // so the same photo can be picked twice
    if (!file) return;
    const id = ++loadId;
    say('Opening your photo…');
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      if (id !== loadId) return;
      const k = Math.min(1, MAX_PHOTO / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(img.naturalWidth * k));
      c.height = Math.max(1, Math.round(img.naturalHeight * k));
      const g = c.getContext('2d');
      g.fillStyle = '#fff'; // see-through images get a white background
      g.fillRect(0, 0, c.width, c.height);
      g.imageSmoothingQuality = 'high';
      g.drawImage(img, 0, 0, c.width, c.height);
      openPhoto(c);
      say('');
    } catch {
      say("That file wouldn't open. Try a different photo, or a screenshot of it.");
    } finally {
      URL.revokeObjectURL(url);
    }
  });

  let photoId = 0;
  function openPhoto(canvas) {
    photoId++;
    stopShapes();
    levels = Converter.makeLevels(canvas);
    const s = Math.min(canvas.width, canvas.height);
    crop = { x: (canvas.width - s) / 2, y: (canvas.height - s) / 2, size: s };
    sampled = null;
    $('brightness').value = $('contrast').value = 0;
    forGift = !$('maker').hidden;
    $('start').textContent = forGift ? 'Add to gift' : 'Start painting';
    show('editor');
    showTab('frame');
  }

  // ---------- Drawing, at most once per screen refresh ----------
  let queued = false;
  function redraw() {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      if (levels) draw();
    });
  }

  function draw() {
    showNumbers();
    if (tab === 'shapes') { shapesSoon(); return; }
    if (tab === 'frame') {
      const c = $('crop');
      const side = Math.round(c.clientWidth * Math.min(3, devicePixelRatio || 1));
      if (side && c.width !== side) c.width = c.height = side;
      Converter.drawCrop(c.getContext('2d'), levels, crop, c.width);
    }
    sampled ||= Converter.sample(levels, crop, size.grid);
    const puzzle = Converter.pixelate(sampled, settings());
    latest = puzzle;
    Puzzle.thumbnail(tab === 'frame' ? $('mini') : $('pixels'), puzzle);
    if (tab === 'pixels') describe(puzzle);
  }

  const settings = () => ({
    colors: +$('colors').value,
    brightness: +$('brightness').value,
    contrast: +$('contrast').value,
  });

  // Making shapes takes a moment, so wait until the sliders rest.
  let shapesFor = ''; // the settings behind the shapes on screen
  let shapesTimer = 0;
  function shapesSoon() {
    const want = JSON.stringify([photoId, crop, size.id, settings()]);
    if (want === shapesFor) return;
    shapesFor = want;
    clearTimeout(shapesTimer);
    $('busy').hidden = false;
    $('start').disabled = true;
    shapesTimer = setTimeout(() => {
      latest = Shapes.make(levels, crop, { ...size.shapes, ...settings() });
      Puzzle.finished($('shapes'), latest, 1080);
      describe(latest);
      $('busy').hidden = true;
      $('start').disabled = false;
    }, 180);
  }
  function stopShapes() {
    clearTimeout(shapesTimer);
    shapesFor = '';
    $('busy').hidden = true;
    $('start').disabled = false;
  }

  function showNumbers() {
    const signed = (v) => (v > 0 ? `+${v}` : `${v}`.replace('-', '\u2212'));
    $('colorsOut').textContent = $('colors').value;
    $('brightnessOut').textContent = signed(+$('brightness').value);
    $('contrastOut').textContent = signed(+$('contrast').value);
  }

  function describe({ palette }) {
    const asked = +$('colors').value;
    const items = palette.reduce((t, p) => t + p.count, 0);
    const noun = tab === 'shapes' ? 'shapes' : 'squares';
    $('summary').textContent = `${items.toLocaleString()} ${noun}, ${palette.length} colors`;
    const gone = asked - palette.length;
    $('merged').textContent = gone > 0
      ? `You asked for ${asked}. ${gone} looked too much like the others, so ${gone === 1 ? 'it was' : 'they were'} merged.${gone > 5 ? ' More brightness or contrast can bring some back.' : ''}`
      : `Each color shows how many ${noun} it covers.`;
    $('palette').replaceChildren(...palette.map((p, i) => {
      const li = document.createElement('li');
      const b = document.createElement('b');
      b.textContent = i + 1;
      b.style.background = css(p.rgb);
      b.style.color = inkOn(p.rgb);
      li.append(b, p.count.toLocaleString());
      return li;
    }));
  }

  // ---------- Framing: drag, pinch, mouse wheel, keys ----------
  const photoShort = () => Math.min(levels[0].width, levels[0].height);

  function setCrop(x, y, s) {
    const { width, height } = levels[0];
    crop.size = s;
    crop.x = Math.min(width - s, Math.max(0, x));
    crop.y = Math.min(height - s, Math.max(0, y));
    sampled = null;
    redraw();
  }

  // Zoom while keeping the point (u, v), given as 0 to 1 across the square, still.
  function zoomAt(u, v, factor) {
    const max = photoShort();
    const min = Math.min(max, Math.max(120, max / 10));
    const s = Math.min(max, Math.max(min, crop.size / factor));
    setCrop(crop.x + u * (crop.size - s), crop.y + v * (crop.size - s), s);
  }

  const fingers = new Map();
  const view = $('crop');
  const middle = () => {
    const p = [...fingers.values()];
    const x = p.reduce((t, f) => t + f.x, 0) / p.length;
    const y = p.reduce((t, f) => t + f.y, 0) / p.length;
    return { x, y, spread: p.length > 1 ? Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y) : 0 };
  };
  view.addEventListener('pointerdown', (e) => {
    if (fingers.size >= 2) return;
    view.setPointerCapture(e.pointerId);
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  });
  view.addEventListener('pointermove', (e) => {
    if (!fingers.has(e.pointerId)) return;
    const was = middle();
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const now = middle();
    const box = view.getBoundingClientRect();
    const k = crop.size / box.width;
    setCrop(crop.x - (now.x - was.x) * k, crop.y - (now.y - was.y) * k, crop.size);
    if (was.spread > 0 && now.spread > 0) {
      zoomAt((now.x - box.left) / box.width, (now.y - box.top) / box.height, now.spread / was.spread);
    }
  });
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    view.addEventListener(type, (e) => fingers.delete(e.pointerId));
  }
  view.addEventListener('wheel', (e) => {
    e.preventDefault();
    const box = view.getBoundingClientRect();
    zoomAt((e.clientX - box.left) / box.width, (e.clientY - box.top) / box.height, 2 ** (-e.deltaY / 300));
  }, { passive: false });
  view.addEventListener('keydown', (e) => {
    const step = crop.size / 20;
    const move = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
    if (move) setCrop(crop.x + move[0], crop.y + move[1], crop.size);
    else if (e.key === '+' || e.key === '=') zoomAt(0.5, 0.5, 1.15);
    else if (e.key === '-') zoomAt(0.5, 0.5, 1 / 1.15);
    else return;
    e.preventDefault();
  });
  // Older Safari zooms the whole page on a pinch unless told not to.
  view.addEventListener('touchmove', (e) => e.preventDefault(), { passive: false });
  view.addEventListener('gesturestart', (e) => e.preventDefault());

  // ---------- Controls ----------
  function showTab(name) {
    tab = name;
    const framing = name === 'frame';
    $('tabFrame').setAttribute('aria-pressed', framing);
    $('tabPixels').setAttribute('aria-pressed', name === 'pixels');
    $('tabShapes').setAttribute('aria-pressed', name === 'shapes');
    $('crop').hidden = $('framePanel').hidden = !framing;
    $('pixelPanel').hidden = framing;
    $('pixels').hidden = name !== 'pixels';
    $('shapes').hidden = name !== 'shapes';
    stopShapes();
    if (!framing) {
      style = name;
      $('colors').value = chosenColors[style][size.id];
      for (const s of SIZES) $(`hint-${s.id}`).textContent = style === 'shapes' ? s.shapes.hint : `${s.grid} × ${s.grid}`;
    }
    redraw();
  }
  $('tabFrame').addEventListener('click', () => showTab('frame'));
  $('tabPixels').addEventListener('click', () => showTab('pixels'));
  $('tabShapes').addEventListener('click', () => showTab('shapes'));
  $('next').addEventListener('click', () => { showTab('pixels'); scrollTo(0, 0); });
  $('nextShapes').addEventListener('click', () => { showTab('shapes'); scrollTo(0, 0); });

  for (const s of SIZES) {
    const label = document.createElement('label');
    const input = document.createElement('input');
    Object.assign(input, { type: 'radio', name: 'size', id: `size-${s.id}`, checked: s === size });
    const face = document.createElement('span');
    const small = document.createElement('small');
    small.id = `hint-${s.id}`;
    face.append(s.name, small);
    label.append(input, face);
    $('sizes').append(label);
    input.addEventListener('change', () => {
      size = s;
      sampled = null;
      $('colors').value = chosenColors[style][s.id];
      redraw();
    });
  }
  $('colors').value = chosenColors[style][size.id];
  $('colors').addEventListener('input', () => {
    chosenColors[style][size.id] = +$('colors').value;
    redraw();
  });
  $('brightness').addEventListener('input', redraw);
  $('contrast').addEventListener('input', redraw);
  $('reset').addEventListener('click', () => {
    $('brightness').value = $('contrast').value = 0;
    $('colors').value = chosenColors[style][size.id] = size[style].colors;
    redraw();
  });
  addEventListener('resize', redraw);

  // ---------- Moving between screens ----------
  let installed = false;
  let screen = null; // which screen is showing
  let updateReady = false;
  const iPhone = /iPhone|iPad|iPod/.test(navigator.userAgent);
  function show(name) {
    $('install').hidden = framed || installed || !iPhone || !['welcome', 'gallery'].includes(name);
    screen = name;
    offerUpdate();
    for (const id of ['welcome', 'gallery', 'editor', 'finish', 'maker']) $(id).hidden = id !== name;
    scrollTo(0, 0);
  }

  let sayTimer = 0;
  function say(text) {
    clearTimeout(sayTimer);
    $('say').textContent = text;
    $('say').hidden = !text;
    if (text) sayTimer = setTimeout(() => { $('say').hidden = true; }, 6000);
  }
  const NOT_SAVING = "This isn't saving. Your phone's storage may be full. Free some space before you paint more.";

  // ---------- Starting and painting ----------
  function cropToJpeg() {
    const side = Math.round(Math.min(1200, crop.size));
    const c = document.createElement('canvas');
    c.width = c.height = side;
    Converter.drawCrop(c.getContext('2d'), levels, crop, side);
    return new Promise((done, fail) => c.toBlob(
      (b) => (b ? done(b.arrayBuffer().then((bytes) => ({ type: 'image/jpeg', bytes }))) : fail(new Error('No photo'))),
      'image/jpeg', 0.9));
  }

  $('start').addEventListener('click', async () => {
    if ($('start').disabled) return;
    $('start').disabled = true;
    if (tab === 'pixels') draw(); // make sure the puzzle matches the sliders exactly
    try {
      if (forGift) {
        await GiftMaker.add({ size: size.id, puzzle: latest, photo: await cropToJpeg() });
        levels = null;
        return;
      }
      const id = crypto.randomUUID();
      const picture = { id, created: Date.now(), size: size.id, puzzle: latest };
      const progress = { id, filled: new Uint8Array(Puzzle.itemColors(latest).length), color: 0, spot: null, updated: Date.now() };
      await Store.add(picture, await cropToJpeg(), progress);
      navigator.storage?.persist?.().catch(() => {}); // ask the phone to keep it for good
      levels = null; // free the memory held by the full photo
      paintPicture({ ...picture, progress });
    } catch {
      say("That didn't save, so I stopped. Your phone's storage may be full.");
    } finally {
      $('start').disabled = false;
    }
  });

  let saving = Promise.resolve();
  function paintPicture(picture) {
    if (isDone(picture)) { finishPicture(picture); return; }
    show(null);
    Painter.open(picture, {
      stroke: (progress) => {
        saving = Store.saveProgress({ ...progress, updated: Date.now() }).catch(() => say(NOT_SAVING));
      },
      leave: async () => { await saving; await openGallery(); },
      noHints: () => {
        if (Ads.offer()) return;
        say(`No hints left. Finish a picture to earn ${Store.HINTS.each} more, or tap the eye to make them easier to spot.`);
      },
      done: async () => {
        await saving;
        finishPicture((await Store.list().catch(() => [])).find((p) => p.id === picture.id)
          ?? { ...picture, progress: { ...picture.progress, filled: picture.progress.filled.slice().fill(1) } });
      },
    });
  }

  // ---------- The finish ----------
  const nameOf = (p) => p.title || SIZES.find((s) => s.id === p.size)?.name || 'Picture';
  let artFile = null;

  async function finishPicture(picture) {
    const canvas = document.createElement('canvas');
    Puzzle.finished(canvas, picture.puzzle, 1536);
    const shapes = Puzzle.isShapes(picture.puzzle);
    $('saveArt').textContent = shapes ? 'Save picture' : 'Save pixel art';
    let photo = null;
    try {
      const saved = await Store.photo(picture.id);
      if (saved) {
        const url = URL.createObjectURL(new Blob([saved.bytes], { type: saved.type }));
        const img = new Image();
        img.src = url;
        await img.decode().then(() => { photo = img; }).finally(() => URL.revokeObjectURL(url));
      }
    } catch { /* no photo: the pixel art shows on its own */ }
    show('finish');
    Finish.open({
      art: canvas, artName: shapes ? 'Shapes' : 'Pixels', crisp: !shapes, photo, title: picture.title || 'You finished it!', note: picture.note ?? '', fresh: !picture.progress.revealed,
    });
    const added = await Hints.earn(picture.id);
    $('earned').hidden = !added;
    $('earned').textContent = `You earned ${added} ${added === 1 ? 'hint' : 'hints'}. You have ${Hints.left()} now.`;
    if (!picture.progress.revealed) {
      Store.saveProgress({ ...picture.progress, revealed: true }).catch(() => {}); // worst case, it melts again
    }
    // Made ahead of the tap on Save, because Safari only shares straight after a tap.
    artFile = null;
    $('saveArt').disabled = true;
    canvas.toBlob((b) => {
      if (!b) return;
      artFile = new File([b], shapes ? 'picture.png' : 'pixel-art.png', { type: 'image/png' });
      $('saveArt').disabled = false;
    }, 'image/png');
  }
  $('saveArt').addEventListener('click', () => shareFile(artFile));
  $('leaveFinish').addEventListener('click', () => { Finish.close(); openGallery(); });

  // Opens the iPhone share sheet, or downloads where there isn't one.
  // Returns false if it was closed without saving.
  async function shareFile(file) {
    if (framed) {
      say("Saving files works in the Home Screen app. This test page isn't allowed to.");
      return false;
    }
    if (navigator.canShare?.({ files: [file] })) {
      try {
        await navigator.share({ files: [file] });
        return true;
      } catch (err) {
        if (err.name === 'AbortError') return false;
      }
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(file);
    a.download = file.name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    return true;
  }

  // The speaker button is on several screens. They share one drawing and one setting.
  const speakers = document.querySelectorAll('.music');
  function showMusic() { for (const b of speakers) b.setAttribute('aria-pressed', Music.isOn()); }
  for (const b of speakers) {
    b.innerHTML = $('music').innerHTML;
    b.addEventListener('click', () => { Music.setOn(!Music.isOn()); showMusic(); });
  }
  showMusic();

  // ---------- Gallery ----------
  const countOf = (p) => p.progress.filled.reduce((a, b) => a + b, 0);
  const isDone = (p) => countOf(p) === p.progress.filled.length;

  const thumbnail = (canvas, { puzzle, progress }) => Puzzle.thumbnail(canvas, puzzle, progress.filled);

  function card(picture) {
    const count = countOf(picture);
    const total = picture.progress.filled.length;
    const finished = count === total;
    const percent = Math.floor((100 * count) / total);
    const name = nameOf(picture);
    const li = document.createElement('li');
    const open = document.createElement('button');
    const canvas = document.createElement('canvas');
    const label = document.createElement('span');
    const more = document.createElement('button');
    thumbnail(canvas, picture);
    open.className = 'open';
    const status = percent ? `${percent}% painted` : count ? 'Just started' : 'Not started';
    label.textContent = finished || picture.title ? name : status;
    if (!finished && picture.title) {
      const small = document.createElement('small');
      small.textContent = status;
      label.append(small);
    }
    open.setAttribute('aria-label', `${name}, ${finished ? 'finished' : `${percent}% painted`}`);
    open.append(canvas, label);
    open.addEventListener('click', () => paintPicture(picture));
    more.className = 'more';
    more.textContent = '•••';
    more.setAttribute('aria-label', 'More options for this picture');
    more.addEventListener('click', () => askDelete(picture, percent, finished));
    li.append(open, more);
    return li;
  }

  async function openGallery() {
    let pictures = [];
    try {
      pictures = await Store.list();
    } catch {
      say("I can't reach the saved pictures. Close the app fully, then open it again.");
    }
    const groups = {
      gifts: pictures.filter((p) => p.gift && !isDone(p)),
      doing: pictures.filter((p) => !p.gift && !isDone(p)),
      finished: pictures.filter(isDone),
    };
    for (const [id, items] of Object.entries(groups)) {
      $(id).hidden = !items.length;
      $(id).querySelector('ul').replaceChildren(...items.map(card));
    }
    show(pictures.length ? 'gallery' : 'welcome');
  }

  let doom = null; // what the Delete button will do
  function confirmDelete({ title, text, draw: drawIt, go }) {
    doom = go;
    drawIt($('doomedPicture'));
    $('deleteTitle').textContent = title;
    $('doomedText').textContent = text;
    $('deleteBox').showModal();
  }
  function askDelete(picture, percent, finished) {
    const lost = picture.note && finished ? 'You finished this one. Deleting it and its note is for good.'
      : finished ? 'You finished this one. Deleting it is for good.'
        : `This one is ${percent}% painted. Deleting it is for good.`;
    confirmDelete({
      title: 'Delete this picture?',
      text: lost,
      draw: (c) => thumbnail(c, picture),
      go: async () => { await Store.remove(picture.id); await openGallery(); },
    });
  }
  $('delete').addEventListener('click', async () => {
    $('deleteBox').close();
    try { await doom(); } catch { say("That didn't delete. Try again."); }
  });
  $('cancelNew').addEventListener('click', () => {
    stopShapes();
    levels = null;
    if (forGift) GiftMaker.open(); else openGallery();
  });
  for (const b of document.querySelectorAll('dialog .close')) {
    b.addEventListener('click', () => b.closest('dialog').close());
  }

  // ---------- Backup and restore ----------
  let backupFile = null;

  async function openBackup() {
    backupFile = null;
    $('saveBackup').disabled = true;
    $('backupText').textContent = 'Getting your pictures together…';
    $('backupBox').showModal();
    try {
      // Built before the tap on Save, because Safari only shares straight after a tap.
      const { count, videos, parts } = await Store.backup();
      const d = new Date();
      const day = [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((v) => String(v).padStart(2, '0')).join('-');
      backupFile = new File(parts, `dabble-backup-${day}.json`, { type: 'application/json' });
      $('backupText').textContent = framed
        ? "Backups work in the Home Screen app. This test page isn't allowed to save files."
        : count
          ? `One file holds ${count === 1 ? 'your picture' : `all ${count} pictures`}, every painted square${videos ? ' and the ads' : ''}. Keep it somewhere safe, like iCloud Drive.`
          : 'Nothing to back up yet. If you have a backup file, restore it here.';
      $('saveBackup').disabled = framed || !count;
    } catch {
      $('backupText').textContent = "I couldn't read your pictures. Close the app fully, then try again.";
    }
  }
  $('openBackup').addEventListener('click', openBackup);
  $('openRestore').addEventListener('click', openBackup);

  $('saveBackup').addEventListener('click', async () => {
    if (await shareFile(backupFile)) $('backupBox').close();
  });

  // One picker opens both kinds of file, so choosing the wrong button is harmless.
  $('anyFile').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    $('backupBox').close();
    let text;
    try {
      const { gift, total, added, videos } = await Store.openFile(file);
      navigator.storage?.persist?.().catch(() => {});
      Hints.load();
      Ads.load();
      text = !added && videos
        ? `${videos === 1 ? 'Video added. It shows' : `${videos} videos added. They take turns`} when the hints run out.`
        : gift
        ? added ? `${added} ${added === 1 ? 'gift is' : 'gifts are'} waiting for you.` : 'You already have this gift. Your painting is safe.'
        : added
        ? `Restored ${added} ${added === 1 ? 'picture' : 'pictures'}.`
        : `You already had ${total === 1 ? 'that picture' : `all ${total}`}. Any extra painting was added.`;
    } catch (err) {
      text = err?.name === 'QuotaExceededError'
        ? 'Not enough space on this phone. Nothing was changed.'
        : "That isn't a gift or backup from this app, or it's damaged. Nothing was changed.";
    }
    await openGallery();
    say(text);
  });

  // ---------- Opening picture: a drawn sunset, run through the real converter ----------
  function drawHero() {
    const c = document.createElement('canvas');
    c.width = c.height = 512;
    const g = c.getContext('2d');
    const fill = (y0, y1, stops, path) => {
      const grad = g.createLinearGradient(0, y0, 0, y1);
      stops.forEach((s, i) => grad.addColorStop(i / (stops.length - 1), s));
      g.fillStyle = grad;
      g.beginPath();
      path();
      g.fill();
    };
    fill(0, 330, ['#3e4a9c', '#b45a9e', '#ff7f73', '#ffd08a'], () => g.rect(0, 0, 512, 330));
    fill(190, 330, ['#fff6c9', '#ffc04d'], () => g.arc(270, 262, 74, 0, 7));
    fill(320, 512, ['#ff9e7a', '#2f8f9d', '#0d4a5c'], () => g.rect(0, 320, 512, 192));
    g.fillStyle = '#ffe3a0';
    [[190, 334, 160], [215, 358, 116], [180, 384, 150], [236, 412, 74]].forEach(([x, y, w]) => g.fillRect(x, y, w, 10));
    fill(200, 330, ['#5b3b78', '#33305f'], () => { g.moveTo(0, 215); g.bezierCurveTo(70, 200, 120, 290, 200, 322); g.lineTo(0, 322); });
    fill(410, 512, ['#0b3742', '#062229'], () => { g.moveTo(512, 400); g.bezierCurveTo(420, 400, 380, 480, 260, 512); g.lineTo(512, 512); });
    const puzzle = Converter.pixelate(
      Converter.sample([c], { x: 0, y: 0, size: 512 }, 32), { colors: 16 });
    const h = $('hero').getContext('2d');
    const q = 40;
    h.textAlign = 'center';
    h.textBaseline = 'middle';
    h.font = '600 17px ui-rounded, system-ui, sans-serif';
    puzzle.cells.forEach((cell, i) => {
      const x = i % 32;
      const y = Math.floor(i / 32);
      const { rgb } = puzzle.palette[cell];
      const painted = x + y * 0.55 + Math.sin(y * 1.7) * 1.6 < 27;
      const grey = Math.round(150 + 0.4 * (0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2]));
      h.fillStyle = painted ? css(rgb) : `rgb(${grey},${grey},${grey})`;
      h.fillRect(x * q, y * q, q, q);
      if (painted) return;
      h.strokeStyle = '#0002';
      h.strokeRect(x * q + 0.5, y * q + 0.5, q, q);
      h.fillStyle = '#333';
      h.fillText(cell + 1, x * q + q / 2, y * q + q / 2 + 1);
    });
  }
  drawHero();

  // ---------- The way into the gift maker: five quick taps on the big heading ----------
  GiftMaker.start({ say, show, shareFile, confirmDelete, leave: () => openGallery() });
  let taps = [];
  for (const h of document.querySelectorAll('.secret')) {
    h.addEventListener('click', (e) => {
      taps = [...taps.filter((t) => e.timeStamp - t < 2500), e.timeStamp];
      if (taps.length >= 5) { taps = []; GiftMaker.open(); }
    });
  }

  // ---------- Updates ----------
  // A new version installs itself in the background. The button only reloads the
  // app sooner, and only shows where there is nothing to interrupt.
  function offerUpdate() {
    $('update').hidden = !updateReady || !['welcome', 'gallery'].includes(screen);
  }
  $('update').addEventListener('click', () => location.reload());

  function watchForUpdates() {
    const sw = navigator.serviceWorker;
    const first = !sw.controller; // the very first visit isn't an update
    sw.addEventListener('controllerchange', () => {
      if (first) return;
      updateReady = true;
      offerUpdate();
    });
    sw.register('sw.js').then((reg) => {
      // iPhones often bring the app back without reloading it, so look again then.
      let looked = Date.now();
      document.addEventListener('visibilitychange', () => {
        if (document.hidden || Date.now() - looked < 60000) return;
        looked = Date.now();
        reg.update().catch(() => {}); // offline is fine
      });
    }).catch(() => {});
  }

  // ---------- Opening the app ----------
  installed = navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
  for (const el of document.querySelectorAll('.version')) el.textContent = `Version ${VERSION}`;
  if (!framed && 'serviceWorker' in navigator) watchForUpdates();
  openGallery();
}
