// The painting screen: fingers, zoom, the color bar, hints and saving.
// boards.js draws the picture and knows where its squares or shapes are.
const Painter = (() => {
  const $ = (id) => document.getElementById(id);
  const view = $('board');
  const ctx = view.getContext('2d');
  const calm = matchMedia('(prefers-reduced-motion: reduce)');

  let job = null; // { id, puzzle, board, filled, left } for the picture being painted
  let preview = null; // TEMPORARY: see Autofill below
  let color = 0;
  const SPOT = 'pixel-painter-spot';
  let easy = false; // hunting for the squares is half the fun, so hard is normal
  try { easy = localStorage.getItem(SPOT) === 'easy'; } catch { /* stays hard */ }
  let onLeave = () => {};
  let onStroke = () => {};
  let onDone = () => {};
  let unsaved = false;
  const cam = { x: 0, y: 0, z: 1 }; // top-left corner and square size, in screen points
  let moving = false; // lets a busy picture draw the quick way
  let settle = 0;
  let W = 0;
  let H = 0;
  let glide = null; // running camera movement
  let ping = null; // square or shape circled by a hint
  let seen = new Set(); // what hints already visited

  // ---------- Drawing ----------
  let queued = false;
  function redraw() {
    if (queued) return;
    queued = true;
    requestAnimationFrame((now) => {
      queued = false;
      if (job && !$('painter').hidden) draw(now);
    });
  }

  function moved() {
    moving = true;
    clearTimeout(settle);
    settle = setTimeout(() => { moving = false; redraw(); }, 120);
    redraw();
  }

  function draw(now) {
    if (glide) {
      const t = Math.min(1, (now - (glide.start ??= now)) / glide.time);
      glide.step(t);
      if (t >= 1) glide = null;
      clampCam();
      moved();
    }
    const dpr = view.width / W;
    const { x, y, z } = cam;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, view.width, view.height);
    if ((preview ?? job.board).draw(ctx, { cam, W, H, dpr, moving: moving || Boolean(ping), now })) redraw();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (ping) {
      const t = (now - (ping.start ??= now)) / 1400;
      if (t >= 1) ping = null;
      else {
        const spot = job.board.place(ping.i);
        const px = x + spot.x * z;
        const py = y + spot.y * z;
        const r = Math.max(18, spot.r * z * 1.3) * (1 + (calm.matches ? 0 : 0.35 * Math.abs(Math.sin(t * 9))));
        for (const [w, s] of [[7, '#fff'], [4, '#d43d4c']]) {
          ctx.lineWidth = w;
          ctx.strokeStyle = s;
          ctx.beginPath();
          ctx.arc(px, py, r, 0, 7);
          ctx.stroke();
        }
      }
      redraw(); // once more after it ends, to clear it
    }
  }

  // ---------- Camera ----------
  const fitSize = () => Math.min((W - 16) / job.puzzle.n, (H - 16) / job.puzzle.n);

  function clampCam() {
    cam.z = Math.min(job.board.closest, Math.max(fitSize(), cam.z));
    const side = job.puzzle.n * cam.z;
    const hold = (v, room) => {
      if (side <= room) return (room - side) / 2;
      const spare = Math.min(80, (side - room) / 2 + 8); // lets edge squares come away from the edge
      return Math.min(spare, Math.max(room - side - spare, v));
    };
    cam.x = hold(cam.x, W);
    cam.y = hold(cam.y, H);
  }

  function zoomAt(px, py, z) {
    z = Math.min(job.board.closest, Math.max(fitSize(), z));
    cam.x = px - ((px - cam.x) * z) / cam.z;
    cam.y = py - ((py - cam.y) * z) / cam.z;
    cam.z = z;
    clampCam();
    moved();
  }

  // Move so that grid point (gx, gy) sits in the middle at the given zoom.
  function flyTo(gx, gy, z) {
    const from = { z: cam.z, gx: (W / 2 - cam.x) / cam.z, gy: (H / 2 - cam.y) / cam.z };
    glide = {
      time: calm.matches ? 1 : 380,
      step(t) {
        const e = 1 - (1 - t) ** 3;
        cam.z = from.z * (z / from.z) ** e;
        cam.x = W / 2 - (from.gx + (gx - from.gx) * e) * cam.z;
        cam.y = H / 2 - (from.gy + (gy - from.gy) * e) * cam.z;
      },
    };
    redraw();
  }

  function showAll() {
    flyTo(job.puzzle.n / 2, job.puzzle.n / 2, fitSize());
  }

  function resize() {
    if (!job || $('painter').hidden) return;
    const mid = W ? { x: (W / 2 - cam.x) / cam.z, y: (H / 2 - cam.y) / cam.z } : null;
    W = view.clientWidth;
    H = view.clientHeight;
    const dpr = Math.min(3, devicePixelRatio || 1);
    view.width = Math.round(W * dpr);
    view.height = Math.round(H * dpr);
    if (mid) {
      cam.x = W / 2 - mid.x * cam.z;
      cam.y = H / 2 - mid.y * cam.z;
    }
    clampCam();
    redraw();
  }

  // ---------- Filling ----------
  const toGrid = (p) => ({ x: (p.x - cam.x) / cam.z, y: (p.y - cam.y) / cam.z });
  const itemAt = (p) => { const g = toGrid(p); return job.board.at(g.x, g.y); };
  const wanted = (i) => !preview && i >= 0 && !job.filled[i] && job.board.colorOf[i] === color;

  // Returns false once the color runs out, which ends the stroke.
  function fill(i, p) {
    if (!wanted(i)) return true;
    job.filled[i] = 1;
    job.left[color]--;
    unsaved = true;
    job.board.filled(i, p && toGrid(p));
    if (ping?.i === i) ping = null;
    updateCounts();
    redraw();
    if (job.left[color]) return true;
    nextColor();
    return false;
  }

  // Check every spot along the line, so a fast swipe can't jump over squares.
  function fillLine(a, b) {
    const steps = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / (cam.z / 8)));
    for (let s = 1; s <= steps; s++) {
      const t = s / steps;
      if (!fill(itemAt({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }))) return false;
    }
    return true;
  }

  // ---------- Fingers ----------
  // On squares, one finger on a matching square paints straight away and one
  // finger anywhere else moves the picture. On shapes, a tap fills and a drag
  // moves. Two fingers always move and zoom.
  const fingers = new Map();
  let mode = 'none'; // none, paint, maybe (could be a tap), move, pinch
  let start = null;
  let speed = null;

  const at = (e) => {
    const box = view.getBoundingClientRect();
    return { x: e.clientX - box.left, y: e.clientY - box.top };
  };
  const spread = () => {
    const [a, b] = [...fingers.values()];
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.hypot(a.x - b.x, a.y - b.y) };
  };

  view.addEventListener('pointerdown', (e) => {
    if (!job || fingers.size >= 2 || (e.pointerType === 'mouse' && e.button)) return;
    glide = null;
    view.setPointerCapture(e.pointerId);
    const p = at(e);
    fingers.set(e.pointerId, p);
    if (fingers.size === 2) { mode = 'pinch'; return; }
    start = p;
    speed = { x: 0, y: 0, t: e.timeStamp };
    const i = itemAt(p);
    if (job.board.drags && !job.board.tooFar(cam.z) && wanted(i)) mode = fill(i) ? 'paint' : 'done';
    else mode = 'maybe';
  });

  view.addEventListener('pointermove', (e) => {
    const was = fingers.get(e.pointerId);
    if (!was) return;
    const p = at(e);
    if (mode === 'pinch' && fingers.size === 2) {
      const a = spread();
      fingers.set(e.pointerId, p);
      const b = spread();
      cam.x += b.x - a.x;
      cam.y += b.y - a.y;
      zoomAt(b.x, b.y, a.d > 0 ? (cam.z * b.d) / a.d : cam.z);
      return;
    }
    fingers.set(e.pointerId, p);
    if (mode === 'paint') {
      let from = was;
      const path = e.getCoalescedEvents?.() ?? [];
      for (const q of [...path.map(at), p]) {
        if (!fillLine(from, q)) { mode = 'done'; break; }
        from = q;
      }
      return;
    }
    if (mode === 'maybe' && Math.hypot(p.x - start.x, p.y - start.y) > 7) mode = 'move';
    if (mode === 'move') {
      const dt = Math.max(1, e.timeStamp - speed.t);
      const mix = (old, now) => old * 0.6 + now * 0.4;
      speed = { x: mix(speed.x, (p.x - was.x) / dt), y: mix(speed.y, (p.y - was.y) / dt), t: e.timeStamp };
      cam.x += p.x - was.x;
      cam.y += p.y - was.y;
      clampCam();
      moved();
    }
  });

  function lift(e, cancelled) {
    if (!fingers.delete(e.pointerId)) return;
    if (fingers.size) { mode = 'done'; save(); return; } // one finger left after a pinch does nothing
    if (!cancelled && mode === 'maybe') tap(start);
    if (!cancelled && mode === 'move' && e.timeStamp - speed.t < 60) coast();
    mode = 'none';
    save();
  }
  view.addEventListener('pointerup', (e) => lift(e, false));
  view.addEventListener('pointercancel', (e) => lift(e, true));

  function tap(p) {
    const { board, puzzle: { n } } = job;
    const g = toGrid(p);
    if (board.tooFar(cam.z)) {
      const keep = (v) => Math.min(n, Math.max(0, v));
      flyTo(keep(g.x), keep(g.y), board.comfy);
      return;
    }
    const i = itemAt(p);
    fill(wanted(i) ? i : board.near(g.x, g.y, cam.z, wanted), p);
  }

  // Let a flicked picture slide to a stop.
  function coast() {
    const { x: vx, y: vy } = speed;
    if (calm.matches || Math.hypot(vx, vy) < 0.15) return;
    let last = 0;
    glide = {
      time: 700,
      step(t) {
        const e = (1 - (1 - t) ** 3) * 230;
        cam.x += vx * (e - last);
        cam.y += vy * (e - last);
        last = e;
      },
    };
    redraw();
  }

  view.addEventListener('wheel', (e) => {
    e.preventDefault();
    const p = at(e);
    glide = null;
    zoomAt(p.x, p.y, cam.z * 2 ** (-e.deltaY / 300));
  }, { passive: false });
  view.addEventListener('touchmove', (e) => e.preventDefault(), { passive: false });
  // Older Safari zooms the whole page on a pinch unless told not to.
  $('painter').addEventListener('gesturestart', (e) => e.preventDefault());

  // ---------- Color bar ----------
  let chips = [];

  function buildBar() {
    chips = job.puzzle.palette.map((p, c) => {
      const b = document.createElement('button');
      const swatch = document.createElement('b');
      const count = document.createElement('span');
      swatch.style.background = `rgb(${p.rgb.join(',')})`;
      swatch.style.color = 0.299 * p.rgb[0] + 0.587 * p.rgb[1] + 0.114 * p.rgb[2] > 140 ? '#111' : '#fff';
      b.append(swatch, count);
      b.addEventListener('click', () => pick(c));
      return { b, swatch, count };
    });
    $('bar').replaceChildren(...chips.map((c) => c.b));
    chips.forEach((_, c) => updateChip(c));
  }

  function updateChip(c) {
    const { b, swatch, count } = chips[c];
    const left = job.left[c];
    swatch.textContent = left ? c + 1 : '✓';
    count.textContent = left ? left.toLocaleString() : 'Done';
    b.classList.toggle('done', !left);
    b.setAttribute('aria-pressed', c === color);
    b.setAttribute('aria-label', `Color ${c + 1}, ${left ? `${left} ${job.board.noun} left` : 'done'}`);
  }

  function updateCounts() {
    updateChip(color);
    const total = job.filled.length;
    const left = job.left.reduce((a, b) => a + b, 0);
    $('progress').textContent = left
      ? `${(total - left).toLocaleString()} of ${total.toLocaleString()}` : 'All done!';
    $('meter').style.width = `${(100 * (total - left)) / total}%`;
    $('find').disabled = !left;
  }

  function pick(c, instant) {
    const old = color;
    color = c;
    seen = new Set();
    ping = null;
    updateChip(old);
    updateCounts();
    job.board.refresh(color, easy);
    redraw();
    const bar = $('bar');
    const chip = chips[c].b;
    bar.scrollTo({
      left: chip.offsetLeft - (bar.clientWidth - chip.offsetWidth) / 2,
      behavior: instant || calm.matches ? 'auto' : 'smooth',
    });
  }

  function nextColor() {
    const n = job.left.length;
    for (let k = 1; k <= n; k++) {
      const c = (color + k) % n;
      if (job.left[c]) { pick(c); return; }
    }
    ping = null;
    showAll();
  }

  // Nearest unfilled square or shape of this color that hasn't been visited yet.
  function hint() {
    if (!job.left[color]) { nextColor(); return; }
    const { board } = job;
    const mid = toGrid({ x: W / 2, y: H / 2 });
    const search = () => {
      let best = -1;
      let least = Infinity;
      for (let i = 0; i < job.filled.length; i++) {
        if (!wanted(i) || seen.has(i)) continue;
        const spot = board.place(i);
        const d = Math.hypot(spot.x - mid.x, spot.y - mid.y);
        if (d < least) { least = d; best = i; }
      }
      return best;
    };
    let i = search();
    if (i < 0) { seen.clear(); i = search(); }
    board.group(i).forEach((k) => seen.add(k));
    ping = { i };
    const spot = board.place(i);
    flyTo(spot.x, spot.y, Math.max(cam.z, Math.min(board.closest, board.findZoom(i))));
  }

  $('find').addEventListener('click', hint);

  // ---------- TEMPORARY: Autofill, for testing only ----------
  // Shows the picture as if it were finished. It draws a separate board and never
  // touches job.filled, so real painting can't change and nothing gets saved.
  // To remove: delete this block, every line that mentions `preview`, and the
  // autofill button in index.html, then take `hidden` off the Hint button.
  function setPreview(on) {
    preview = on ? Boards.make(job.puzzle, new Uint8Array(job.filled.length).fill(1)) : null;
    preview?.refresh(color, easy);
    ping = null;
    $('autofill').textContent = on ? 'Undo' : 'Autofill';
    redraw();
  }
  $('autofill').addEventListener('click', () => setPreview(!preview));

  // ---------- Easy or hard to spot ----------
  function setEasy(on) {
    easy = on;
    try { localStorage.setItem(SPOT, on ? 'easy' : 'hard'); } catch { /* it still works until she closes the app */ }
    job.board.refresh(color, easy);
    redraw();
    $('spotBox').close();
  }
  $('spot').addEventListener('click', () => {
    $('spotHard').setAttribute('aria-pressed', !easy);
    $('spotEasy').setAttribute('aria-pressed', easy);
    $('spotBox').showModal();
  });
  $('spotHard').addEventListener('click', () => setEasy(false));
  $('spotEasy').addEventListener('click', () => setEasy(true));

  $('whole').addEventListener('click', showAll);
  $('leave').addEventListener('click', () => { save(true); $('painter').hidden = true; fingers.clear(); mode = 'none'; onLeave(); });
  new ResizeObserver(resize).observe(view);

  // ---------- Used by the rest of the app ----------
  // What to remember: the painted squares, the color, and where she was looking.
  function save(always) {
    if (!job || !(unsaved || always)) return;
    const justDone = unsaved && !job.left.some(Boolean);
    unsaved = false;
    onStroke({
      id: job.id,
      filled: job.filled.slice(),
      color,
      spot: { x: (W / 2 - cam.x) / cam.z, y: (H / 2 - cam.y) / cam.z, z: cam.z },
    });
    // Give the whole picture a moment on screen before the finish starts.
    const mine = job;
    if (justDone) setTimeout(() => { if (job === mine && !$('painter').hidden) { $('painter').hidden = true; onDone(); } }, 900);
  }
  const leaving = () => { if (!$('painter').hidden) save(true); };
  document.addEventListener('visibilitychange', () => { if (document.hidden) leaving(); });
  addEventListener('pagehide', leaving);

  function open({ id, puzzle, progress }, { stroke, leave, done }) {
    onDone = done;
    onStroke = stroke;
    onLeave = leave;
    const filled = progress.filled.slice();
    const board = Boards.make(puzzle, filled);
    const left = puzzle.palette.map((p) => p.count);
    filled.forEach((v, i) => { if (v) left[board.colorOf[i]]--; });
    job = { id, puzzle, board, filled, left };
    unsaved = false;
    glide = null;
    color = left[progress.color] ? progress.color : Math.max(0, left.findIndex(Boolean));
    ping = null;
    setPreview(false);
    buildBar();
    $('painter').hidden = false;
    W = 0;
    cam.z = 0;
    resize();
    const spot = progress.spot;
    if (spot && left.some(Boolean)) {
      cam.z = spot.z;
      cam.x = W / 2 - spot.x * spot.z;
      cam.y = H / 2 - spot.y * spot.z;
      clampCam();
    }
    pick(color, true);
  }

  return { open, state: () => ({ ...job, color, cam: { ...cam }, W, H }) };
})();
