// A few seconds of fireworks over the whole screen. Every spark's place is
// worked out from the time alone, so a slow phone drops frames, not sparks.
const Fireworks = (() => {
  const COLORS = ['#ff4d6d', '#ff9f1c', '#ffd23f', '#2ec4b6', '#3a86ff', '#b45cff'];
  const RISE = 450; // milliseconds from launch to burst
  const GLOW = 1150; // how long the sparks last
  const between = (a, b) => a + Math.random() * (b - a);

  // squares: pixel sparks instead of round ones. length: when all of it is over.
  function start({ squares, length }) {
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    const W = innerWidth;
    const H = innerHeight;
    const dpr = Math.min(2, devicePixelRatio || 1);
    canvas.className = 'fireworks';
    canvas.setAttribute('aria-hidden', 'true');
    canvas.width = W * dpr;
    canvas.height = H * dpr;
    ctx.scale(dpr, dpr);
    document.body.append(canvas);

    const count = 9;
    const last = length - RISE - GLOW;
    const reach = Math.min(W, H) * 0.42;
    const rockets = Array.from({ length: count }, (_, i) => {
      const color = COLORS[i % COLORS.length];
      return {
        at: (last * i) / (count - 1),
        // Take turns left, right and middle so they spread out.
        x: W * ([0.25, 0.75, 0.5][i % 3] + between(-0.1, 0.1)),
        y: H * between(0.14, 0.5),
        color,
        sparks: Array.from({ length: 46 }, (__, k) => {
          const angle = (k / 46) * Math.PI * 2 + between(-0.08, 0.08);
          const far = reach * (k % 3 ? between(0.75, 1) : between(0.3, 0.55));
          return { dx: Math.cos(angle) * far, dy: Math.sin(angle) * far, size: between(4, 7), color: k % 4 ? color : '#fff3c4' };
        }),
      };
    });

    function dot(x, y, size) {
      if (squares) { ctx.fillRect(x - size / 2, y - size / 2, size, size); return; }
      ctx.beginPath();
      ctx.arc(x, y, size / 2, 0, 7);
      ctx.fill();
    }

    function draw(time) {
      ctx.clearRect(0, 0, W, H);
      for (const { at, x, y, color, sparks } of rockets) {
        const t = time - at;
        if (t < 0 || t > RISE + GLOW) continue;
        if (t < RISE) {
          ctx.fillStyle = color;
          for (let k = 0; k < 5; k++) { // the rocket and its tail
            const up = Math.max(0, t / RISE - k * 0.035);
            ctx.globalAlpha = 1 - k * 0.2;
            dot(x, H + (y - H) * (1 - (1 - up) ** 2), 6 - k);
          }
          continue;
        }
        const life = (t - RISE) / GLOW;
        const fade = Math.min(1, (1 - life) * 2);
        const spot = (s, u) => {
          const out = 1 - (1 - u) ** 3;
          return [x + s.dx * out, y + s.dy * out + H * 0.09 * u * u];
        };
        if (life < 0.15) { // the flash of the burst
          ctx.fillStyle = '#fff3c4';
          ctx.globalAlpha = 1 - life / 0.15;
          dot(x, y, 26 + life * 300);
        }
        ctx.lineCap = squares ? 'butt' : 'round';
        for (const s of sparks) { // a bright head pulling a streak of light
          const [hx, hy] = spot(s, life);
          ctx.fillStyle = ctx.strokeStyle = s.color;
          ctx.globalAlpha = fade * 0.65;
          ctx.lineWidth = s.size * 0.55;
          ctx.beginPath();
          ctx.moveTo(...spot(s, Math.max(0, life - 0.17)));
          ctx.lineTo(hx, hy);
          ctx.stroke();
          ctx.globalAlpha = fade;
          dot(hx, hy, s.size);
        }
      }
      ctx.globalAlpha = 1;
    }

    return { draw, end: () => canvas.remove() };
  }

  return { start };
})();
