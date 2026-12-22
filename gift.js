// The hidden gift maker. Everything stays on this phone until the gift file is
// saved, and nothing here touches the internet.
const GiftMaker = (() => {
  const $ = (id) => document.getElementById(id);
  let drafts = [];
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
    $('giftCount').textContent = !drafts.length
      ? 'Add a photo to begin. Everything stays on this phone.'
      : `${drafts.length} ${drafts.length === 1 ? 'picture' : 'pictures'}. ${blank ? `${blank} without a note.` : 'Every one has a note.'}`;
    $('saveGift').disabled = !drafts.length;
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

  async function open() {
    await keepAll(); // so notes typed a moment ago are in what we read back
    try { drafts = await Store.drafts(); } catch { app.say("I can't reach the saved gift. Close the app fully, then open it again."); }
    $('drafts').replaceChildren(...drafts.map(row));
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
      app.shareFile(new File([Store.wrapGift(drafts)], 'pixel-paint-gift.json', { type: 'application/json' }));
    });
    $('leaveMaker').addEventListener('click', () => { keepAll(); app.leave(); });
  }

  return { start, open, add };
})();
