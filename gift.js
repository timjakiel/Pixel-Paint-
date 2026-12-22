// The hidden gift maker. Everything stays on this phone until the gift file is
// saved, and nothing here touches the internet.
const GiftMaker = (() => {
  const $ = (id) => document.getElementById(id);
  let drafts = [];
  let videos = []; // in this gift, and any already on this phone
  let urls = []; // their previews
  const BIGGEST = 100; // megabytes
  const LONGEST = 60; // seconds
  let app = null; // helpers from app.js
  const waiting = new Map(); // drafts typed in but not saved yet

  async function keep(draft) {
    clearTimeout(waiting.get(draft));
    waiting.delete(draft);
    try { await Store.saveDraft(draft); } catch { app.say("That change didn't save. Your phone's storage may be full."); }
  }
  function keepSoon(draft) {
    clearTimeout(waiting.get(draft));
    waiting.set(draft, setTimeout(() => keep(draft), 400));
  }
  const keepAll = () => Promise.all([...waiting.keys()].map(keep));
  document.addEventListener('visibilitychange', () => { if (document.hidden) keepAll(); });
  addEventListener('pagehide', keepAll);

  function count() {
    const blank = drafts.filter((d) => !d.note.trim()).length;
    const ads = videos.filter((v) => v.draft).length;
    const extra = ads ? ` ${ads} ${ads === 1 ? 'video' : 'videos'}.` : '';
    $('giftCount').textContent = !drafts.length
      ? extra ? `Only${extra.replace('.', '')}, no pictures. That's fine.` : 'Add a photo or a video to begin. Everything stays on this phone.'
      : `${drafts.length} ${drafts.length === 1 ? 'picture' : 'pictures'}. ${blank ? `${blank} without a note.` : 'Every one has a note.'}${extra}`;
    $('saveGift').disabled = !drafts.length && !ads;
  }

  function row(draft) {
    const li = document.createElement('li');
    const canvas = document.createElement('canvas');
    Puzzle.thumbnail(canvas, draft.puzzle);
    const field = (tag, key, label, hint) => {
      const wrap = document.createElement('label');
      const input = document.createElement(tag);
      input.id = `${key}-${draft.id}`;
      input.value = draft[key];
      input.placeholder = hint;
      input.maxLength = key === 'title' ? 60 : 4000;
      input.addEventListener('input', () => { draft[key] = input.value; keepSoon(draft); count(); });
      wrap.append(label, input);
      return wrap;
    };
    const note = field('textarea', 'note', 'Hidden note', 'Shown when she finishes it');
    note.querySelector('textarea').rows = 4;
    const remove = document.createElement('button');
    remove.textContent = 'Remove';
    remove.addEventListener('click', () => app.confirmDelete({
      title: 'Remove this from the gift?',
      text: 'Its title and note go too.',
      draw: (c) => Puzzle.thumbnail(c, draft.puzzle),
      go: async () => {
        clearTimeout(waiting.get(draft));
        waiting.delete(draft);
        await Store.removeDraft(draft.id);
        await open();
      },
    }));
    const fields = document.createElement('div');
    fields.append(field('input', 'title', 'Title', 'She sees this first'), note, remove);
    li.append(canvas, fields);
    return li;
  }

  function videoRow({ id, type, bytes, draft }) {
    const li = document.createElement('li');
    const view = document.createElement('video');
    urls.push(view.src = URL.createObjectURL(new Blob([bytes], { type })));
    view.controls = view.playsInline = true;
    view.preload = 'metadata';
    const where = document.createElement('strong');
    where.textContent = draft ? 'In this gift' : 'Already in this app';
    const size = document.createElement('span');
    size.className = 'soft';
    size.textContent = `${Math.max(1, Math.round(bytes.byteLength / 1e6))} MB`;
    const remove = document.createElement('button');
    remove.textContent = 'Remove';
    remove.addEventListener('click', () => app.confirmDelete({
      title: 'Remove this video?',
      text: draft ? "It won't be in the gift file." : "It won't play on this phone any more.",
      draw: (c) => {
        c.width = c.height = 240;
        const k = Math.min(240 / (view.videoWidth || 1), 240 / (view.videoHeight || 1));
        const [w, h] = [view.videoWidth * k, view.videoHeight * k];
        c.getContext('2d').drawImage(view, (240 - w) / 2, (240 - h) / 2, w, h);
      },
      go: async () => { await Store.removeVideo(id); await Ads.load(); await open(); },
    }));
    const side = document.createElement('div');
    side.append(where, size, remove);
    li.append(view, side);
    return li;
  }

  // Makes sure this phone can really play it before it goes in a gift.
  function check(url) {
    return new Promise((done, fail) => {
      const v = document.createElement('video');
      v.preload = 'metadata';
      v.muted = v.playsInline = true;
      v.onloadedmetadata = () => done(v.duration);
      v.onerror = () => fail(new Error('Unplayable'));
      setTimeout(() => fail(new Error('Too slow')), 20000);
      v.src = url;
      v.load();
    });
  }

  async function addVideo(file) {
    if (file.size > BIGGEST * 1e6) {
      app.say(`That video is ${Math.round(file.size / 1e6)} MB, and the most is ${BIGGEST}. Trim it in Photos, or film it in 1080p.`);
      return;
    }
    app.say('Adding your video…');
    const type = /^video\//.test(file.type) ? file.type : /\.mov$/i.test(file.name) ? 'video/quicktime' : 'video/mp4';
    let url = null;
    try {
      const bytes = await file.arrayBuffer();
      url = URL.createObjectURL(new Blob([bytes], { type }));
      const seconds = await check(url);
      if (seconds > LONGEST) {
        app.say(`That video is ${Math.round(seconds)} seconds. Trim it to ${LONGEST} or less in Photos.`);
        return;
      }
      await Store.saveVideoDraft({ type, bytes });
      await open();
      app.say('Video added.');
      $('adList').lastElementChild.scrollIntoView({ block: 'center' });
    } catch (err) {
      app.say(err?.name === 'QuotaExceededError' ? 'Not enough space on this phone for that video.' : "That video won't play here. Try another one.");
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  async function open() {
    await keepAll(); // so notes typed a moment ago are in what we read back
    try { [drafts, videos] = await Promise.all([Store.drafts(), Store.videos()]); } catch { app.say("I can't reach the saved gift. Close the app fully, then open it again."); }
    $('drafts').replaceChildren(...drafts.map(row));
    urls.forEach((u) => URL.revokeObjectURL(u));
    urls = [];
    $('adList').replaceChildren(...videos.map(videoRow));
    count();
    app.show('maker');
  }

  async function add({ size, puzzle, photo }) {
    await Store.saveDraft({ id: crypto.randomUUID(), created: Date.now(), size, puzzle, photo, title: '', note: '' });
    await open();
    $('drafts').lastElementChild.scrollIntoView({ block: 'center' });
  }

  function start(helpers) {
    app = helpers;
    // Built right in the tap, because Safari only shares straight after a tap.
    $('saveGift').addEventListener('click', () => {
      keepAll();
      app.shareFile(new File(Store.wrapGift(drafts, videos.filter((v) => v.draft)), 'dabble-gift.json', { type: 'application/json' }));
    });
    $('leaveMaker').addEventListener('click', () => {
      keepAll();
      for (const v of $('adList').querySelectorAll('video')) v.pause();
      app.leave();
    });
    $('videoFile').addEventListener('change', (e) => {
      const file = e.target.files[0];
      e.target.value = ''; // so the same video can be picked twice
      if (file) addVideo(file);
    });
  }

  return { start, open, add };
})();
