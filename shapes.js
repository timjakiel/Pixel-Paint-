// Turns a square piece of a photo into numbered shapes, like a coloring book.
// It borrows the color grouping from the pixel app's converter.js.
// Everything here runs on the phone. Nothing is sent anywhere.
const Shapes = (() => {
  const N = 480; // the photo is worked on at 480 x 480
  const K = N * N;

  // OKLab: numbers for color where "distance" matches what eyes see.
  const linear = new Float32Array(256);
  for (let i = 0; i < 256; i++) {
    const c = i / 255;
    linear[i] = c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }
  function toLab(R, G, B) {
    const r = linear[R], g = linear[G], b = linear[B];
    const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
    const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
    const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
    return [
      0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
      1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
      0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
    ];
  }

  const work = document.createElement('canvas');
  work.width = work.height = N;
  const workCtx = work.getContext('2d', { willReadFrequently: true });

  function read(levels, crop) {
    Converter.drawCrop(workCtx, levels, crop, N);
    const px = workCtx.getImageData(0, 0, N, N).data;
    const lab = new Float32Array(K * 3);
    for (let i = 0; i < K; i++) lab.set(toLab(px[i * 4], px[i * 4 + 1], px[i * 4 + 2]), i * 3);
    return lab;
  }

  // Blur the texture (skin, grass, fur) but not the edges: each spot is averaged
  // only with neighbors of a similar color.
  function smooth(lab, passes) {
    for (let pass = 0; pass < passes; pass++) {
      const step = pass < 2 ? 2 : 1;
      const out = new Float32Array(lab.length);
      for (let y = 0; y < N; y++) {
        for (let x = 0; x < N; x++) {
          const o = (y * N + x) * 3;
          const L = lab[o], A = lab[o + 1], B = lab[o + 2];
          let w = 0, l = 0, a = 0, b = 0;
          for (let dy = -2; dy <= 2; dy++) {
            const v = Math.min(N - 1, Math.max(0, y + dy * step)) * N;
            for (let dx = -2; dx <= 2; dx++) {
              const q = (v + Math.min(N - 1, Math.max(0, x + dx * step))) * 3;
              const d = (lab[q] - L) ** 2 + 2 * ((lab[q + 1] - A) ** 2 + (lab[q + 2] - B) ** 2);
              const k = 1 / (1 + (d * 700) ** 2);
              w += k; l += lab[q] * k; a += lab[q + 1] * k; b += lab[q + 2] * k;
            }
          }
          out[o] = l / w; out[o + 1] = a / w; out[o + 2] = b / w;
        }
      }
      lab = out;
    }
    return lab;
  }

  // Give every connected patch of one color its own id. Saved pictures store
  // their painted shapes in this order, so never change how it counts.
  function patches(cells) {
    const id = new Int32Array(K).fill(-1);
    const color = [];
    const area = [];
    const stack = new Int32Array(K);
    for (let s = 0; s < K; s++) {
      if (id[s] >= 0) continue;
      const c = cells[s];
      const me = color.length;
      let top = 0, n = 0;
      stack[top++] = s;
      id[s] = me;
      while (top) {
        const i = stack[--top];
        const x = i % N;
        n++;
        const go = (j) => { if (id[j] < 0 && cells[j] === c) { id[j] = me; stack[top++] = j; } };
        if (x > 0) go(i - 1);
        if (x < N - 1) go(i + 1);
        if (i >= N) go(i - N);
        if (i < K - N) go(i + N);
      }
      color.push(c);
      area.push(n);
    }
    return { id, color, area };
  }

  // Melt the smallest patches into the neighbor they look most like. A patch that
  // stands out strongly (an eye, a highlight) is allowed to stay smaller.
  function meltSmall(cells, labs, minArea) {
    const { id, color, area } = patches(cells);
    const count = color.length;
    const edges = Array.from({ length: count }, () => new Map());
    const touch = (a, b) => {
      if (a === b) return;
      edges[a].set(b, (edges[a].get(b) || 0) + 1);
      edges[b].set(a, (edges[b].get(a) || 0) + 1);
    };
    for (let i = 0; i < K; i++) {
      if (i % N < N - 1) touch(id[i], id[i + 1]);
      if (i < K - N) touch(id[i], id[i + N]);
    }
    const gap = (a, b) => {
      const p = labs[color[a]], q = labs[color[b]];
      return Math.hypot(p[0] - q[0], 1.4 * (p[1] - q[1]), 1.4 * (p[2] - q[2]));
    };
    const parent = Int32Array.from({ length: count }, (_, i) => i);
    const root = (i) => { while (parent[i] !== i) i = parent[i] = parent[parent[i]]; return i; };
    const closest = (r) => {
      let best = -1, least = Infinity, longest = 0;
      for (const [q, len] of edges[r]) longest = Math.max(longest, len);
      for (const [q, len] of edges[r]) {
        const d = gap(r, q) + 0.05 * (1 - len / longest);
        if (d < least) { least = d; best = q; }
      }
      return best;
    };
    const join = (r, into) => {
      parent[r] = into;
      area[into] += area[r];
      for (const [q, len] of edges[r]) {
        edges[q].delete(r);
        if (q === into) continue;
        edges[into].set(q, (edges[into].get(q) || 0) + len);
        edges[q].set(into, edges[into].get(q));
      }
      edges[r].clear();
    };
    // Work up from tiny to the limit, so specks go first and real shapes last.
    for (let limit = 4; ; limit = Math.min(minArea, limit * 1.7)) {
      for (let r = 0; r < count; r++) {
        if (parent[r] !== r || area[r] >= limit || !edges[r].size) continue;
        const into = closest(r);
        const stand = gap(r, into);
        const need = stand > 0.16 ? limit * 0.3 : stand > 0.1 ? limit * 0.55 : limit;
        if (area[r] >= need) continue;
        join(r, into);
        for (const q of [...edges[into].keys()]) if (color[q] === color[into]) join(q, into);
      }
      if (limit >= minArea) break;
    }
    const out = new Uint8Array(K);
    for (let i = 0; i < K; i++) out[i] = color[root(id[i])];
    return out;
  }

  // How far each spot is from the edge of its own shape.
  function depth(id) {
    const d = new Float32Array(K);
    const far = (i, j, w) => (id[i] === id[j] ? d[j] + w : 0.5);
    for (let i = 0; i < K; i++) {
      const x = i % N;
      if (!x || x === N - 1 || i < N || i >= K - N) { d[i] = 0.5; continue; }
      d[i] = Math.min(far(i, i - 1, 1), far(i, i - N, 1), far(i, i - N - 1, 1.4), far(i, i - N + 1, 1.4));
    }
    for (let i = K - N - 1; i > N; i--) {
      const x = i % N;
      if (!x || x === N - 1) continue;
      d[i] = Math.min(d[i], far(i, i + 1, 1), far(i, i + N, 1), far(i, i + N + 1, 1.4), far(i, i + N - 1, 1.4));
    }
    return d;
  }

  // Slivers too thin to hold a number are shared out between the shapes beside them.
  function dropThin(cells, thin) {
    const { id, color } = patches(cells);
    const d = depth(id);
    const wide = new Float32Array(color.length);
    for (let i = 0; i < K; i++) wide[id[i]] = Math.max(wide[id[i]], d[i]);
    const out = cells.slice();
    const kept = new Uint8Array(K);
    let edge = [];
    for (let i = 0; i < K; i++) if (wide[id[i]] >= thin) { kept[i] = 1; edge.push(i); }
    if (!edge.length || edge.length === K) return out;
    while (edge.length) {
      const next = [];
      for (const i of edge) {
        const x = i % N;
        for (const j of [x ? i - 1 : -1, x < N - 1 ? i + 1 : -1, i - N, i + N]) {
          if (j < 0 || j >= K || kept[j]) continue;
          kept[j] = 1;
          out[j] = out[i];
          next.push(j);
        }
      }
      edge = next;
    }
    return out;
  }

  // Follow the borders between shapes and round off the staircase. Both sides of
  // a border share the same points, so no gaps open up between shapes.
  function outline(id, count) {
    const M = N + 1;
    const X = new Float32Array(M * M);
    const Y = new Float32Array(M * M);
    const at = (x, y) => (x < 0 || y < 0 || x >= N || y >= N ? -1 : id[y * N + x]);
    const RIGHT = 1, DOWN = 2, LEFT = 4, UP = 8;
    const links = new Uint8Array(M * M);
    for (let y = 0, v = 0; y < M; y++) {
      for (let x = 0; x < M; x++, v++) {
        X[v] = x; Y[v] = y;
        const a = at(x - 1, y - 1), b = at(x, y - 1), c = at(x - 1, y), e = at(x, y);
        links[v] = (b !== e ? RIGHT : 0) | (c !== e ? DOWN : 0) | (a !== c ? LEFT : 0) | (a !== b ? UP : 0);
      }
    }
    const bend = [];
    for (let y = 1; y < N; y++) {
      for (let x = 1; x < N; x++) {
        const v = y * M + x;
        const l = links[v];
        const to = [];
        if (l & RIGHT) to.push(v + 1);
        if (l & DOWN) to.push(v + M);
        if (l & LEFT) to.push(v - 1);
        if (l & UP) to.push(v - M);
        if (to.length === 2) bend.push([v, to[0], to[1]]);
      }
    }
    const nx = new Float32Array(bend.length);
    const ny = new Float32Array(bend.length);
    for (let round = 0; round < 7; round++) {
      bend.forEach(([v, a, b], i) => {
        nx[i] = X[v] / 2 + (X[a] + X[b]) / 4;
        ny[i] = Y[v] / 2 + (Y[a] + Y[b]) / 4;
      });
      bend.forEach(([v], i) => { X[v] = nx[i]; Y[v] = ny[i]; });
    }
    const bends = new Uint8Array(M * M);
    for (const [v] of bend) bends[v] = 1;

    // Walk around each shape with the shape always on the right-hand side.
    const paths = Array.from({ length: count }, () => new Path2D());
    const walked = new Uint8Array(M * M); // which directions were already used
    const move = [1, M, -1, -M];
    const mine = (v, dir) => { // the shape on the right of a step from v
      const x = v % M, y = (v / M) | 0;
      return [at(x, y), at(x - 1, y), at(x - 1, y - 1), at(x, y - 1)][dir];
    };
    for (let s = 0; s < M * M; s++) {
      for (let first = 0; first < 4; first++) {
        if (!(links[s] & (1 << first)) || walked[s] & (1 << first)) continue;
        const me = mine(s, first);
        if (me < 0) continue;
        const path = paths[me];
        let v = s, dir = first, started = false;
        do {
          walked[v] |= 1 << dir;
          // Every other point is enough, but corners where shapes meet must stay.
          if (!bends[v] || ((v % M) + ((v / M) | 0)) % 2 === 0) {
            if (started) path.lineTo(X[v], Y[v]); else path.moveTo(X[v], Y[v]);
            started = true;
          }
          v += move[dir];
          for (const turn of [1, 0, 3]) {
            const next = (dir + turn) % 4;
            if (links[v] & (1 << next) && mine(v, next) === me) { dir = next; break; }
          }
        } while (v !== s || dir !== first);
        path.closePath();
      }
    }
    return paths;
  }

  function make(levels, crop, { colors, brightness, contrast, minArea, thin, passes }) {
    const lab = smooth(read(levels, crop), passes);
    const { cells: first, palette: all } = Converter.pixelate({ n: N, lab }, { colors, brightness, contrast });
    const labs = all.map((p) => toLab(...p.rgb));
    let cells = first;
    for (let i = 0; i < 3; i++) cells = dropThin(meltSmall(cells, labs, minArea), thin);
    cells = meltSmall(cells, labs, Math.min(minArea, 12));

    // Keep only the colors still in use, numbered light to dark.
    const { color } = patches(cells);
    const used = [...new Set(color)].sort((a, b) => a - b);
    const palette = used.map((c) => ({ rgb: all[c].rgb, count: 0 }));
    color.forEach((c) => palette[used.indexOf(c)].count++);
    return { type: 'shapes', n: N, palette, cells: cells.map((c) => used.indexOf(c)) };
  }

  // Work out the shapes themselves from a saved picture.
  function build({ cells }) {
    const { id, color, area } = patches(cells);
    const d = depth(id);
    const spot = new Int32Array(color.length).fill(-1); // the roomiest place for the number
    const box = color.map(() => [N, N, 0, 0]);
    for (let i = 0; i < K; i++) {
      const me = id[i];
      if (spot[me] < 0 || d[i] > d[spot[me]]) spot[me] = i;
      const b = box[me], x = i % N, y = (i / N) | 0;
      if (x < b[0]) b[0] = x;
      if (y < b[1]) b[1] = y;
      if (x + 1 > b[2]) b[2] = x + 1;
      if (y + 1 > b[3]) b[3] = y + 1;
    }
    const paths = outline(id, color.length);
    const shapes = color.map((c, i) => ({
      color: c, area: area[i], box: box[i], path: paths[i],
      x: (spot[i] % N) + 0.5, y: ((spot[i] / N) | 0) + 0.5, r: d[spot[i]],
    }));
    return { shapes, id };
  }

  // The finished picture, all colored in.
  function drawFinished(canvas, puzzle, side) {
    const { n, palette } = puzzle;
    const { shapes } = build(puzzle);
    canvas.width = canvas.height = side;
    const g = canvas.getContext('2d');
    g.scale(side / n, side / n);
    g.lineWidth = 0.7;
    for (const s of shapes) {
      g.fillStyle = g.strokeStyle = `rgb(${palette[s.color].rgb.join(',')})`;
      g.fill(s.path, 'evenodd');
      g.stroke(s.path);
    }
  }

  return { N, make, build, patches, drawFinished };
})();
