// The painting screen: a numbered grey picture that gets filled in by touch.
const Painter = (() => {
  const $ = (id) => document.getElementById(id);
  const READABLE = 16; // squares smaller than this (in screen points) hide numbers and can't be painted
  const COMFY = 32; // square size used when jumping in close
  const BIGGEST = 64;
  const INK = '#111';

  const view = $('board');
  const ctx = view.getContext('2d');
  const base = document.createElement('canvas'); // the picture, one pixel per square
  const baseCtx = base.getContext('2d');
  const tiles = document.createElement('canvas'); // every number, drawn once and reused
  let TILE = 0; // size of one number tile, in real pixels
  const calm = matchMedia('(prefers-reduced-motion: reduce)');

  let job = null; // { puzzle, filled, left } for the picture being painted
  let color = 0;
  let onLeave = () => {};
  let onStroke = () => {};
  let onDone = () => {};
  let unsaved = false;
  const cam = { x: 0, y: 0, z: 1 }; // top-left corner and square size, in screen points
  let W = 0;
  let H = 0;
  let glide = null; // running camera movement
  let ping = null; // square circled by "Find one"
  let seen = new Set(); // squares "Find one" already visited

  // ---------- Picture ----------
  // Yellow stands out from grey, unless the paint itself is yellowish.
  function highlight() {
    const [r, g, b] = job.puzzle.palette[color].rgb;
    return r > 170 && g > 130 && b < 150 ? [98, 214, 255] : [255, 214, 64];
  }

  function shade(i, glow) {
    const c = job.puzzle.cells[i];
    const { rgb } = job.puzzle.palette[c];
    if (job.filled[i]) return rgb;
    if (c === color) return glow;
    const v = Converter.grey(rgb);
    return [v, v, v];
  }

  function repaintBase() {
    const { n } = job.puzzle;
    const img = baseCtx.createImageData(n, n);
    const glow = highlight();
    for (let i = 0; i < n * n; i++) {
      img.data.set(shade(i, glow), i * 4);
      img.data[i * 4 + 3] = 255;
    }
    baseCtx.putImageData(img, 0, 0);
  }

  // Keep the tiles close to their size on screen; shrinking big ones is slow.
  function makeTiles(want) {
    const step = [32, 48, 64, 96, 144, 192].find((t) => t >= want * 0.95) ?? 192;
    if (step === TILE) return;
    TILE = step;
    const count = job.puzzle.palette.length;
    const line = Math.max(1, Math.round(TILE / 32));
    tiles.width = TILE * 8;
    tiles.height = TILE * Math.ceil(count / 8);
    const t = tiles.getContext('2d');
    t.textAlign = 'center';
    t.textBaseline = 'middle';
    t.font = `600 ${TILE * 0.5}px ui-rounded, "SF Pro Rounded", system-ui, sans-serif`;
    for (let c = 0; c < count; c++) {
      const x = (c % 8) * TILE;
      const y = Math.floor(c / 8) * TILE;
      t.fillStyle = 'rgba(0,0,0,.22)';
      t.fillRect(x + TILE - line, y, line, TILE);
      t.fillRect(x, y + TILE - line, TILE, line);
      t.fillStyle = INK;
      t.fillText(c + 1, x + TILE / 2, y + TILE * 0.53);
    }
  }

  let queued = false;
  function redraw() {
    if (queued) return;
    queued = true;
    requestAnimationFrame((now) => {
      queued = false;
      if (job && !$('painter').hidden) draw(now);
    });
  }

  function draw(now) {
    if (glide) {
      const t = Math.min(1, (now - (glide.start ??= now)) / glide.time);
      glide.step(t);
      if (t >= 1) glide = null;
      clampCam();
      redraw();
    }
    const dpr = view.width / W;
    const { n, cells } = job.puzzle;
    const { x, y, z } = cam;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, view.width, view.height);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(base, x, y, n * z, n * z);
    if (z >= READABLE) {
      makeTiles(z * dpr);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'low';
      const x1 = Math.min(n, Math.ceil((W - x) / z));
      const y1 = Math.min(n, Math.ceil((H - y) / z));
      for (let r = Math.max(0, Math.floor(-y / z)); r < y1; r++) {
        for (let c = Math.max(0, Math.floor(-x / z)); c < x1; c++) {
          const i = r * n + c;
          if (job.filled[i]) continue;
          const p = cells[i];
          ctx.drawImage(tiles, (p % 8) * TILE, (p >> 3) * TILE, TILE, TILE, x + c * z, y + r * z, z, z);
        }
      }
    }
    if (ping) {
      const t = (now - (ping.start ??= now)) / 1400;
      if (t >= 1) ping = null;
      else {
        const px = x + ((ping.i % n) + 0.5) * z;
        const py = y + (Math.floor(ping.i / n) + 0.5) * z;
        const r = z * (0.8 + (calm.matches ? 0 : 0.35 * Math.abs(Math.sin(t * 9))));
        for (const [w, s] of [[7, '#fff'], [4, '#d43d4c']]) {
          ctx.lineWidth = w;
          ctx.strokeStyle = s;
          ctx.beginPath();
          ctx.arc(px, py, r, 0, 7);
          ctx.stroke();
        }
        redraw();
      }
    }
  }

  // ---------- Camera ----------
  const fitSize = () => Math.min((W - 16) / job.puzzle.n, (H - 16) / job.puzzle.n);

  function clampCam() {
    cam.z = Math.min(BIGGEST, Math.max(fitSize(), cam.z));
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
    z = Math.min(BIGGEST, Math.max(fitSize(), z));
    cam.x = px - ((px - cam.x) * z) / cam.z;
    cam.y = py - ((py - cam.y) * z) / cam.z;
    cam.z = z;
    clampCam();
    redraw();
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

  // ---------- Filling squares ----------
  function cellAt(px, py) {
    const { n } = job.puzzle;
    const c = Math.floor((px - cam.x) / cam.z);
    const r = Math.floor((py - cam.y) / cam.z);
    return c < 0 || r < 0 || c >= n || r >= n ? -1 : r * n + c;
  }
  const wanted = (i) => i >= 0 && !job.filled[i] && job.puzzle.cells[i] === color;

  // Returns false once the color runs out, which ends the stroke.
  function fill(i) {
    if (!wanted(i)) return true;
    job.filled[i] = 1;
    job.left[color]--;
    unsaved = true;
    const { n, palette } = job.puzzle;
    baseCtx.fillStyle = `rgb(${palette[color].rgb.join(',')})`;
    baseCtx.fillRect(i % n, Math.floor(i / n), 1, 1);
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
      if (!fill(cellAt(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t))) return false;
    }
    return true;
  }

  // A tap that lands just beside a matching square still counts.
  function nearMiss(p) {
    let best = -1;
    let bestD = 12;
    const { n } = job.puzzle;
    const c0 = Math.floor((p.x - cam.x) / cam.z);
    const r0 = Math.floor((p.y - cam.y) / cam.z);
    for (let r = r0 - 1; r <= r0 + 1; r++) {
      for (let c = c0 - 1; c <= c0 + 1; c++) {
        if (c < 0 || r < 0 || c >= n || r >= n || !wanted(r * n + c)) continue;
        const left = cam.x + c * cam.z;
        const top = cam.y + r * cam.z;
        const d = Math.hypot(
          Math.max(left - p.x, 0, p.x - left - cam.z), Math.max(top - p.y, 0, p.y - top - cam.z));
        if (d < bestD) { bestD = d; best = r * n + c; }
      }
    }
    return best;
  }

  // ---------- Fingers ----------
  // One finger on a matching square paints straight away. One finger anywhere
  // else moves the picture. Two fingers always move and zoom.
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
    const i = cellAt(p.x, p.y);
    if (cam.z >= READABLE && wanted(i)) mode = fill(i) ? 'paint' : 'done';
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
      redraw();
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
    if (cam.z < READABLE) {
      const { n } = job.puzzle;
      const g = (v) => Math.min(n, Math.max(0, v));
      flyTo(g((p.x - cam.x) / cam.z), g((p.y - cam.y) / cam.z), COMFY);
    } else fill(nearMiss(p));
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
    b.setAttribute('aria-label', `Color ${c + 1}, ${left ? `${left} squares left` : 'done'}`);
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
    repaintBase();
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

  // Nearest unfilled square of this color that hasn't been visited yet.
  function findOne() {
    if (!job.left[color]) { nextColor(); return; }
    const { n } = job.puzzle;
    const gx = (W / 2 - cam.x) / cam.z - 0.5;
    const gy = (H / 2 - cam.y) / cam.z - 0.5;
    const search = () => {
      let best = -1;
      let bestD = Infinity;
      for (let i = 0; i < n * n; i++) {
        if (!wanted(i) || seen.has(i)) continue;
        const d = Math.hypot((i % n) - gx, Math.floor(i / n) - gy);
        if (d < bestD) { bestD = d; best = i; }
      }
      return best;
    };
    let i = search();
    if (i < 0) { seen.clear(); i = search(); }
    // Count its close neighbors as visited too, so the next press goes somewhere new.
    const cx = i % n;
    const cy = Math.floor(i / n);
    for (let r = Math.max(0, cy - 4); r <= Math.min(n - 1, cy + 4); r++) {
      for (let c = Math.max(0, cx - 4); c <= Math.min(n - 1, cx + 4); c++) seen.add(r * n + c);
    }
    ping = { i };
    flyTo(cx + 0.5, cy + 0.5, Math.max(cam.z, COMFY));
  }

  $('find').addEventListener('click', findOne);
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
    const left = puzzle.palette.map((p) => p.count);
    filled.forEach((v, i) => { if (v) left[puzzle.cells[i]]--; });
    job = { id, puzzle, filled, left };
    unsaved = false;
    glide = null;
    color = left[progress.color] ? progress.color : Math.max(0, left.findIndex(Boolean));
    base.width = base.height = puzzle.n;
    TILE = 0; // redraw the numbers for this palette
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
