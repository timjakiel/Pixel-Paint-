// The two kinds of picture the painting screen can hold. Each board draws itself
// and answers questions about its items (squares or shapes). Moving, zooming, the
// color bar and saving live in painter.js and are the same for both.
//
// Matching squares and shapes are easy or hard to spot, whichever she chose.
//
// `see` is what the screen currently shows: { cam, W, H, dpr, color, moving }.
const Boards = (() => {
  const css = (rgb) => `rgb(${rgb.join(',')})`;

  // ---------- Squares: tap or drag ----------
  function pixels(puzzle, filled) {
    const READABLE = 16; // squares smaller than this (in screen points) hide numbers and can't be painted
    const COMFY = 32; // square size used when jumping in close
    const { n, palette, cells } = puzzle;
    const base = document.createElement('canvas'); // the picture, one pixel per square
    base.width = base.height = n;
    const baseCtx = base.getContext('2d');
    const tiles = document.createElement('canvas'); // every number, drawn once and reused
    let TILE = 0; // size of one number tile, in real pixels

    // The faint check over matching squares when they are hard to spot. It only
    // shows once she has zoomed in, so finding them takes some hunting.
    const CHECKS = 48;
    const check = document.createElement('canvas');
    check.width = check.height = CHECKS;
    const checkCtx = check.getContext('2d');
    for (let k = 0; k < 16; k++) {
      const row = k >> 2;
      checkCtx.fillStyle = (row + k) % 2 ? 'rgba(255,255,255,.2)' : 'rgba(0,0,0,.07)';
      checkCtx.fillRect((k % 4) * 12, row * 12, 12, 12);
    }
    let hunting = -1; // the color to draw checks on, or -1

    // Unfilled squares are grey. When easy to spot, the chosen color's squares
    // are yellow, or blue if the paint itself is yellowish.
    function refresh(color, easy) {
      hunting = easy ? -1 : color;
      const [r, g, b] = palette[color].rgb;
      const glow = r > 170 && g > 130 && b < 150 ? [98, 214, 255] : [255, 214, 64];
      const img = baseCtx.createImageData(n, n);
      cells.forEach((c, i) => {
        const v = Converter.grey(palette[c].rgb);
        img.data.set(filled[i] ? palette[c].rgb : easy && c === color ? glow : [v, v, v], i * 4);
        img.data[i * 4 + 3] = 255;
      });
      baseCtx.putImageData(img, 0, 0);
    }

    // Keep the tiles close to their size on screen; shrinking big ones is slow.
    function makeTiles(want) {
      const step = [32, 48, 64, 96, 144, 192].find((t) => t >= want * 0.95) ?? 192;
      if (step === TILE) return;
      TILE = step;
      const count = palette.length;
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
        t.fillStyle = '#111';
        t.fillText(c + 1, x + TILE / 2, y + TILE * 0.53);
      }
    }

    function draw(ctx, { cam: { x, y, z }, W, H, dpr }) {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(base, x, y, n * z, n * z);
      if (z < READABLE) return false;
      makeTiles(z * dpr);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'low';
      const x1 = Math.min(n, Math.ceil((W - x) / z));
      const y1 = Math.min(n, Math.ceil((H - y) / z));
      for (let r = Math.max(0, Math.floor(-y / z)); r < y1; r++) {
        for (let c = Math.max(0, Math.floor(-x / z)); c < x1; c++) {
          const i = r * n + c;
          if (filled[i]) continue;
          const p = cells[i];
          if (p === hunting) ctx.drawImage(check, x + c * z, y + r * z, z, z);
          ctx.drawImage(tiles, (p % 8) * TILE, (p >> 3) * TILE, TILE, TILE, x + c * z, y + r * z, z, z);
        }
      }
      return false;
    }

    // The square at a point given in grid units, or -1.
    const at = (gx, gy) => (gx < 0 || gy < 0 || gx >= n || gy >= n ? -1 : Math.floor(gy) * n + Math.floor(gx));

    // A tap that lands just beside a matching square still counts.
    function near(gx, gy, z, wanted) {
      let best = -1;
      let least = 12 / z;
      const c0 = Math.floor(gx);
      const r0 = Math.floor(gy);
      for (let r = r0 - 1; r <= r0 + 1; r++) {
        for (let c = c0 - 1; c <= c0 + 1; c++) {
          if (c < 0 || r < 0 || c >= n || r >= n || !wanted(r * n + c)) continue;
          const d = Math.hypot(Math.max(c - gx, 0, gx - c - 1), Math.max(r - gy, 0, gy - r - 1));
          if (d < least) { least = d; best = r * n + c; }
        }
      }
      return best;
    }

    return {
      noun: 'squares',
      drags: true,
      closest: 64,
      colorOf: cells,
      tooFar: (z) => z < READABLE,
      comfy: COMFY,
      refresh, draw, at, near,
      place: (i) => ({ x: (i % n) + 0.5, y: Math.floor(i / n) + 0.5, r: 0.6 }),
      findZoom: () => COMFY,
      // A hint treats close neighbors as visited too, so it moves on.
      group(i) {
        const out = [];
        for (let r = Math.max(0, Math.floor(i / n) - 4); r <= Math.min(n - 1, Math.floor(i / n) + 4); r++) {
          for (let c = Math.max(0, (i % n) - 4); c <= Math.min(n - 1, (i % n) + 4); c++) out.push(r * n + c);
        }
        return out;
      },
      filled(i) {
        baseCtx.fillStyle = css(palette[cells[i]].rgb);
        baseCtx.fillRect(i % n, Math.floor(i / n), 1, 1);
      },
    };
  }

  // ---------- Shapes: tap to fill, like a coloring book ----------
  function shapes(puzzle, filled) {
    const SHEET = 1920;
    const MANY = 300; // with more shapes than this in view, animate a ready-made sheet instead
    const { n, palette } = puzzle;
    const { shapes, id } = Shapes.build(puzzle);
    const calm = matchMedia('(prefers-reduced-motion: reduce)');
    let color = 0;
    let blooms = []; // shapes whose color is still spreading from the tap
    let sheet = null; // the whole picture, kept ready for fast moving
    let sheetOld = true;

    // Shapes waiting for the chosen color get a grey check pattern.
    function checks(light, dark) {
      const c = document.createElement('canvas');
      c.width = c.height = 16;
      const g = c.getContext('2d');
      g.fillStyle = light;
      g.fillRect(0, 0, 16, 16);
      g.fillStyle = dark;
      g.fillRect(0, 0, 8, 8);
      g.fillRect(8, 8, 8, 8);
      return c;
    }
    const bold = checks('#dfe3e6', '#b3bbc1');
    const faint = checks('#fafbfb', '#e6e9eb');
    let easy = false;

    // Draw a set of shapes. `z` is how many screen points one picture unit takes.
    function paintShapes(g, list, z) {
      const pattern = g.createPattern(easy ? bold : faint, 'repeat');
      pattern.setTransform(new DOMMatrix().scale(5 / 8 / z)); // checks stay the same size on screen
      const open = [];
      for (const i of list) {
        const s = shapes[i];
        if (filled[i] && !blooms.some((b) => b.i === i)) {
          g.fillStyle = g.strokeStyle = css(palette[s.color].rgb);
          g.lineWidth = 0.8 / z;
          g.fill(s.path, 'evenodd');
          g.stroke(s.path); // hides hairline gaps between neighbors
        } else open.push(i);
      }
      g.strokeStyle = '#6f7d84';
      g.lineWidth = Math.min(1, 0.45 + z * 0.12) / z;
      for (const i of open) {
        const s = shapes[i];
        g.fillStyle = s.color === color && !filled[i] ? pattern : '#fff';
        g.fill(s.path, 'evenodd');
        g.stroke(s.path);
      }
      // Numbers grow with their shape, and hide while too small to read.
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      for (const i of open) {
        if (filled[i]) continue;
        const s = shapes[i];
        const label = String(s.color + 1);
        const px = Math.min(22, s.r * z * (label.length > 1 ? 1.05 : 1.35));
        if (px < 7) continue;
        g.font = `600 ${px / z}px ui-rounded, "SF Pro Rounded", system-ui, sans-serif`;
        const stands = easy && s.color === color;
        if (stands) {
          g.lineWidth = 3 / z;
          g.lineJoin = 'round';
          g.strokeStyle = '#fff';
          g.strokeText(label, s.x, s.y);
        }
        g.fillStyle = stands ? '#111' : '#56636a';
        g.fillText(label, s.x, s.y);
      }
    }

    function onSheet(list) {
      const g = sheet.getContext('2d');
      const k = SHEET / n;
      g.setTransform(k, 0, 0, k, 0, 0);
      paintShapes(g, list, k / 2);
    }

    // Returns true while something is still animating.
    function draw(ctx, { cam: { x, y, z }, W, H, dpr, moving, now }) {
      ctx.setTransform(dpr * z, 0, 0, dpr * z, dpr * x, dpr * y);
      const x0 = -x / z, y0 = -y / z, x1 = (W - x) / z, y1 = (H - y) / z;
      const inView = [];
      shapes.forEach(({ box }, i) => {
        if (box[0] < x1 && box[2] > x0 && box[1] < y1 && box[3] > y0) inView.push(i);
      });
      if ((moving || blooms.length) && inView.length > MANY) {
        if (!sheet) {
          sheet = document.createElement('canvas');
          sheet.width = sheet.height = SHEET;
        }
        if (sheetOld) { sheetOld = false; onSheet(shapes.keys()); }
        ctx.imageSmoothingEnabled = true;
        ctx.drawImage(sheet, 0, 0, n, n);
      } else paintShapes(ctx, inView, z);

      // Color spreads out from where she tapped.
      const over = [];
      for (const b of blooms) {
        const s = shapes[b.i];
        const t = Math.min(1, (now - (b.start ??= now)) / 260);
        ctx.save();
        ctx.clip(s.path, 'evenodd');
        ctx.fillStyle = css(palette[s.color].rgb);
        ctx.beginPath();
        ctx.arc(b.x, b.y, b.reach * (1 - (1 - t) ** 2), 0, 7);
        ctx.fill();
        ctx.restore();
        if (t >= 1) over.push(b.i);
      }
      if (over.length) {
        blooms = blooms.filter((b) => !over.includes(b.i));
        if (sheet && !sheetOld) onSheet(over);
        return true; // one more frame, to draw them properly
      }
      return blooms.length > 0;
    }

    const at = (gx, gy) => (gx < 0 || gy < 0 || gx >= n || gy >= n ? -1 : id[(gy | 0) * n + (gx | 0)]);

    // The nearest matching shape within a fingertip.
    function near(gx, gy, z, wanted) {
      for (let r = 2; r <= 14; r += 2) {
        for (let a = 0; a < 16; a++) {
          const i = at(gx + (r / z) * Math.cos(a * Math.PI / 8), gy + (r / z) * Math.sin(a * Math.PI / 8));
          if (wanted(i)) return i;
        }
      }
      return -1;
    }

    return {
      noun: 'shapes',
      drags: false,
      closest: 14,
      colorOf: shapes.map((s) => s.color),
      tooFar: () => false,
      refresh(c, isEasy) { color = c; easy = isEasy; sheetOld = true; },
      draw, at, near,
      place: (i) => shapes[i],
      findZoom: (i) => 12 / shapes[i].r,
      group: (i) => [i],
      filled(i, p) {
        if (calm.matches || !p) { sheetOld = true; return; }
        const [a, b, c, d] = shapes[i].box;
        blooms.push({ i, x: p.x, y: p.y, reach: Math.hypot(Math.max(p.x - a, c - p.x), Math.max(p.y - b, d - p.y)) });
      },
    };
  }

  return { make: (puzzle, filled) => (Puzzle.isShapes(puzzle) ? shapes : pixels)(puzzle, filled) };
})();
