// Turns a square piece of a photo into a numbered pixel grid.
// Everything here runs on the phone. Nothing is sent anywhere.
const Converter = (() => {
  // OKLab is a way to describe color so that "distance" matches what eyes see.
  // Color (a, b) differences are stretched a little so small accents survive.
  const CHROMA = 1.5;
  const TOO_CLOSE = 0.032; // palette colors nearer than this get merged

  const toLinear = new Float32Array(256);
  for (let i = 0; i < 256; i++) {
    const c = i / 255;
    toLinear[i] = c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }

  function linearToLab(r, g, b) {
    const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
    const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
    const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
    return [
      0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
      1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
      0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
    ];
  }

  function labToRgb(L, a, b) {
    const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
    const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
    const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
    const out = [
      4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
      -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
      -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
    ];
    return out.map((c) => {
      c = Math.min(1, Math.max(0, c));
      c = c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055;
      return Math.round(c * 255);
    });
  }

  // Shrinking by more than half in one go can skip pixels, so keep a set of
  // copies, each half the size of the last, and start from the nearest one.
  function makeLevels(canvas) {
    const levels = [canvas];
    let c = canvas;
    while (Math.min(c.width, c.height) > 400) {
      const half = document.createElement('canvas');
      half.width = Math.round(c.width / 2);
      half.height = Math.round(c.height / 2);
      const g = half.getContext('2d');
      g.imageSmoothingQuality = 'high';
      g.drawImage(c, 0, 0, half.width, half.height);
      levels.push(half);
      c = half;
    }
    return levels;
  }

  // Draw the crop (in full-photo pixels) into a square of the given size.
  function drawCrop(ctx, levels, crop, size) {
    let i = 0;
    while (i < levels.length - 1 && crop.size / 2 ** (i + 1) >= size) i++;
    const img = levels[i];
    const kx = img.width / levels[0].width;
    const ky = img.height / levels[0].height;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, crop.x * kx, crop.y * ky, crop.size * kx, crop.size * ky, 0, 0, size, size);
  }

  const work = document.createElement('canvas');
  const workCtx = work.getContext('2d', { willReadFrequently: true });

  // Step 1: average each area of the photo into one square.
  function sample(levels, crop, n) {
    const block = Math.max(4, Math.floor(576 / n));
    const size = n * block;
    if (work.width !== size) work.width = work.height = size;
    drawCrop(workCtx, levels, crop, size);
    const px = workCtx.getImageData(0, 0, size, size).data;
    const sums = new Float32Array(n * n * 3);
    for (let y = 0, p = 0; y < size; y++) {
      const row = Math.floor(y / block) * n;
      for (let x = 0; x < size; x++, p += 4) {
        const o = (row + Math.floor(x / block)) * 3;
        sums[o] += toLinear[px[p]];
        sums[o + 1] += toLinear[px[p + 1]];
        sums[o + 2] += toLinear[px[p + 2]];
      }
    }
    const lab = new Float32Array(n * n * 3);
    const k = 1 / (block * block);
    for (let o = 0; o < lab.length; o += 3) {
      lab.set(linearToLab(sums[o] * k, sums[o + 1] * k, sums[o + 2] * k), o);
    }
    return { n, lab };
  }

  // Step 2: brightness and contrast, each from -100 to 100.
  function adjust(lab, brightness, contrast) {
    const gamma = 2 ** (-brightness / 100);
    const slope = 2 ** (contrast / 100);
    const out = new Float32Array(lab.length);
    for (let o = 0; o < lab.length; o += 3) {
      const L = lab[o];
      let to = Math.min(1, Math.max(0, L)) ** gamma;
      to = to < 0.5 ? 0.5 * (2 * to) ** slope : 1 - 0.5 * (2 - 2 * to) ** slope;
      // Move color strength along with lightness so nothing looks washed out.
      const c = Math.min(1.6, to / Math.max(L, 0.05)) * CHROMA;
      out[o] = to;
      out[o + 1] = lab[o + 1] * c;
      out[o + 2] = lab[o + 2] * c;
    }
    return out;
  }

  // Very dark colors look alike on a screen, so they merge more readily.
  const mergeGap = (p, q) =>
    TOO_CLOSE * (1 + 1.8 * Math.max(0, 1 - (p[0] + q[0]) / 0.7));

  const dist = (p, i, q, j) =>
    (p[i] - q[j]) ** 2 + (p[i + 1] - q[j + 1]) ** 2 + (p[i + 2] - q[j + 2]) ** 2;

  function nearest(p, i, centers) {
    let best = 0;
    let bestD = Infinity;
    for (let c = 0; c < centers.length; c++) {
      const d = dist(p, i, centers[c], 0);
      if (d < bestD) { bestD = d; best = c; }
    }
    return best;
  }

  // Group near-identical squares, so a huge plain sky counts for less than its
  // area and small things like eyes still earn a color of their own.
  function histogram(lab) {
    const bins = new Map();
    for (let o = 0; o < lab.length; o += 3) {
      const key = Math.round(lab[o] * 50) * 40000 +
        Math.round(lab[o + 1] * 50 + 100) * 200 + Math.round(lab[o + 2] * 50 + 100);
      let b = bins.get(key);
      if (!b) bins.set(key, (b = [0, 0, 0, 0]));
      b[0] += lab[o]; b[1] += lab[o + 1]; b[2] += lab[o + 2]; b[3]++;
    }
    return [...bins.values()].map((b) => [b[0] / b[3], b[1] / b[3], b[2] / b[3], b[3] ** 0.6]);
  }

  // Step 3: choose the palette. Same photo and settings always give the same one.
  function choosePalette(lab, want) {
    const pts = histogram(lab);
    const mean = [0, 0, 0];
    let total = 0;
    for (const p of pts) {
      total += p[3];
      for (let d = 0; d < 3; d++) mean[d] += p[d] * p[3];
    }
    let centers = [mean.map((v) => v / total)];
    const gap = pts.map((p) => dist(p, 0, centers[0], 0));
    while (centers.length < Math.min(want, pts.length)) {
      let pick = 0;
      let top = -1;
      pts.forEach((p, i) => {
        const score = gap[i] * p[3];
        if (score > top) { top = score; pick = i; }
      });
      if (top <= 0) break;
      const c = pts[pick].slice(0, 3);
      centers.push(c);
      pts.forEach((p, i) => { gap[i] = Math.min(gap[i], dist(p, 0, c, 0)); });
    }
    for (let round = 0; round < 14; round++) {
      const sum = centers.map(() => [0, 0, 0, 0]);
      for (const p of pts) {
        const s = sum[nearest(p, 0, centers)];
        for (let d = 0; d < 3; d++) s[d] += p[d] * p[3];
        s[3] += p[3];
      }
      let moved = 0;
      centers = centers.map((c, i) => {
        if (!sum[i][3]) return c;
        const next = [0, 1, 2].map((d) => sum[i][d] / sum[i][3]);
        moved = Math.max(moved, dist(c, 0, next, 0));
        return next;
      });
      if (moved < 1e-6) break;
    }
    return centers;
  }

  function countUse(lab, centers) {
    const count = centers.map(() => 0);
    for (let o = 0; o < lab.length; o += 3) count[nearest(lab, o, centers)]++;
    return count;
  }

  // Step 4: merge colors too alike to tell apart.
  function mergeClose(lab, centers) {
    let count = countUse(lab, centers);
    centers = centers.filter((_, i) => count[i]);
    count = count.filter(Boolean);
    for (;;) {
      let a = -1;
      let b = -1;
      let min = 1;
      for (let i = 0; i < centers.length; i++) {
        for (let j = i + 1; j < centers.length; j++) {
          const d = dist(centers[i], 0, centers[j], 0) / mergeGap(centers[i], centers[j]) ** 2;
          if (d < min) { min = d; a = i; b = j; }
        }
      }
      if (a < 0) return centers;
      const t = count[a] + count[b];
      centers[a] = centers[a].map((v, d) => (v * count[a] + centers[b][d] * count[b]) / t);
      count[a] = t;
      centers.splice(b, 1);
      count.splice(b, 1);
    }
  }

  // Steps 2 to 5 together. cells holds a palette position for every square.
  function pixelate({ n, lab }, { colors, brightness = 0, contrast = 0 }) {
    const tuned = adjust(lab, brightness, contrast);
    let centers = mergeClose(tuned, choosePalette(tuned, colors));
    const used = countUse(tuned, centers);
    centers = centers.filter((_, i) => used[i]).sort((p, q) => q[0] - p[0]);
    const palette = centers.map((c) => ({
      rgb: labToRgb(c[0], c[1] / CHROMA, c[2] / CHROMA),
      count: 0,
    }));
    const cells = new Uint8Array(n * n);
    for (let i = 0; i < cells.length; i++) {
      cells[i] = nearest(tuned, i * 3, centers);
      palette[cells[i]].count++;
    }
    return { n, palette, cells };
  }

  // The unpainted look: light enough that dark numbers stay readable.
  const grey = ([r, g, b]) => Math.round(130 + 0.45 * (0.299 * r + 0.587 * g + 0.114 * b));

  return { makeLevels, drawCrop, sample, pixelate, grey };
})();
