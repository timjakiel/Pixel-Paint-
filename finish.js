// The finish: a painted picture melts into the real photo, then the note shows.
// It works from any two pictures, so it doesn't care how the art was made.
const Finish = (() => {
  const $ = (id) => document.getElementById(id);
  const SIDE = 1080;
  const TILES = 54; // how many little squares across the melt uses
  const view = $('reveal');
  const ctx = view.getContext('2d');
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  let now = null; // { art, photo, crisp } on screen
  let run = 0; // goes up to cancel an older melt

  function put(picture, target = ctx) {
    target.imageSmoothingEnabled = picture !== now.art || !now.crisp;
    target.imageSmoothingQuality = 'high';
    target.drawImage(picture, 0, 0, SIDE, SIDE);
  }

  function look(which) {
    run++;
    put(now[which]);
    $('seePhoto').setAttribute('aria-pressed', which === 'photo');
    $('seeArt').setAttribute('aria-pressed', which === 'art');
  }

  // Each little square of the art fades at its own moment. With fireworks, they go
  // off over the finished art first and are gone before the melt begins.
  function melt(fireworks) {
    const mine = ++run;
    const top = document.createElement('canvas');
    top.width = top.height = SIDE;
    const t = top.getContext('2d');
    const mask = document.createElement('canvas');
    mask.width = mask.height = TILES;
    const m = mask.getContext('2d');
    const img = m.createImageData(TILES, TILES);
    const start = Float32Array.from({ length: TILES * TILES }, (_, i) =>
      0.45 * Math.random() + 0.3 * (1 - Math.floor(i / TILES) / TILES));
    const party = fireworks && !calm.matches;
    const hold = calm.matches ? 200 : party ? 2200 : 900;
    const length = calm.matches ? 600 : 3200;
    put(now.art);
    const sky = party ? Fireworks.start({ squares: now.crisp, length: hold }) : null;
    return new Promise((done) => {
      let began = null;
      function frame(time) {
        if (mine !== run) { sky?.end(); done(false); return; }
        began ??= time;
        const k = (time - began - hold) / length;
        if (k >= 1) { sky?.end(); look('photo'); done(true); return; }
        if (k <= 0) sky?.draw(time - began);
        else {
          sky?.end();
          start.forEach((s, i) => {
            const f = calm.matches ? k : Math.min(1, Math.max(0, (k - s) / 0.25));
            img.data[i * 4 + 3] = 255 * (1 - f * f * (3 - 2 * f));
          });
          m.putImageData(img, 0, 0);
          t.globalCompositeOperation = 'copy';
          put(now.art, t);
          t.globalCompositeOperation = 'destination-in';
          t.imageSmoothingEnabled = false;
          t.drawImage(mask, 0, 0, SIDE, SIDE);
          put(now.photo);
          ctx.drawImage(top, 0, 0);
        }
        requestAnimationFrame(frame);
      }
      requestAnimationFrame(frame);
    });
  }

  async function play(fireworks) {
    $('finish').classList.add('waiting'); // hides the note and buttons
    scrollTo(0, 0);
    // If a tap cut the melt short, the note should still appear.
    await melt(fireworks);
    $('finish').classList.remove('waiting');
  }

  // art: a canvas. photo: an image, or null. crisp: keep the art's square edges
  // sharp. artName: what its button says. fresh: play fireworks and the melt first.
  function open({ art, artName, crisp, photo, title, note, fresh }) {
    view.width = view.height = SIDE;
    now = { art, photo, crisp };
    $('seeArt').textContent = artName;
    $('finishTitle').textContent = title;
    $('finishNote').textContent = note;
    $('finishNote').hidden = !note;
    $('looks').hidden = $('replay').hidden = !photo;
    $('finish').classList.remove('waiting');
    if (!photo) look('art');
    else if (fresh) play(true);
    else look('photo');
  }

  const close = () => { run++; now = null; };

  $('seePhoto').addEventListener('click', () => look('photo'));
  $('seeArt').addEventListener('click', () => look('art'));
  $('replay').addEventListener('click', () => play(false));
  return { open, close };
})();
