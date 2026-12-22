// Quiet, sleepy lofi, made up as it goes by the phone itself. There is no
// recording, so there is nothing to download or license, and it never runs out.
const Music = (() => {
  const KEY = 'dabble-music';
  const LEVEL = 0.8; // overall loudness
  const FADE = 2.5; // seconds
  const hz = (note) => 440 * 2 ** ((note - 69) / 12);
  const pick = (list) => list[Math.floor(Math.random() * list.length)];

  const BEAT = 60 / 68; // slow and sleepy
  const BAR = BEAT * 4;
  const SWING = BEAT * 0.62; // the off-beat lands a little late
  // Each chord: the bass note, then the notes above it. Every tune is four bars.
  const TUNES = [
    [[41, 57, 60, 64, 67], [40, 55, 59, 62, 66], [38, 57, 60, 64, 65], [43, 53, 57, 59, 64]],
    [[38, 53, 57, 60, 64], [43, 53, 57, 59, 64], [36, 55, 59, 62, 64], [45, 55, 60, 64, 67]],
    [[45, 55, 59, 60, 64], [38, 53, 57, 60, 64], [41, 55, 57, 60, 64], [40, 55, 59, 62, 64]],
    [[41, 55, 57, 60, 64], [43, 57, 59, 62, 64], [40, 55, 59, 62, 67], [45, 55, 60, 64, 71]],
  ];
  const SCALE = [67, 69, 72, 74, 76, 79, 81, 84]; // C major pentatonic, fits every chord

  // Sets up the sound on any audio context and returns a function that writes
  // the music up to a given time.
  function compose(ctx, out) {
    const noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const hiss = noise.getChannelData(0);
    for (let i = 0; i < hiss.length; i++) hiss[i] = Math.random() * 2 - 1;

    // A soft room echo, built from fading noise.
    const room = ctx.createConvolver();
    const size = Math.floor(ctx.sampleRate * 1.6);
    const echo = ctx.createBuffer(2, size, ctx.sampleRate);
    for (let side = 0; side < 2; side++) {
      const data = echo.getChannelData(side);
      let soft = 0;
      for (let i = 0; i < size; i++) {
        soft += 0.3 * (Math.random() * 2 - 1 - soft); // takes the hiss off
        data[i] = soft * (1 - i / size) ** 3;
      }
    }
    room.buffer = echo;
    const wet = ctx.createGain();
    wet.gain.value = 0.4;
    room.connect(wet).connect(out);

    // Keys and tune go through a dull filter, like an old tape.
    const tape = ctx.createBiquadFilter();
    tape.type = 'lowpass';
    tape.frequency.value = 1700;
    tape.connect(out);
    tape.connect(room);
    // A slow wobble in pitch, also like an old tape.
    const wobble = ctx.createOscillator();
    const depth = ctx.createGain();
    wobble.frequency.value = 0.45;
    depth.gain.value = 5; // hundredths of a semitone
    wobble.connect(depth);
    wobble.start();

    // One sound that swells quickly and dies away. It unplugs itself when done.
    function strike(source, start, rise, fall, peak, to) {
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0, start);
      gain.gain.linearRampToValueAtTime(peak, start + rise);
      gain.gain.setTargetAtTime(0, start + rise, fall / 4);
      source.connect(gain).connect(to);
      source.start(start);
      source.stop(start + rise + fall * 1.6);
      source.onended = () => gain.disconnect();
    }

    function tone(type, note, start, rise, fall, peak, to, bend) {
      const osc = ctx.createOscillator();
      osc.type = type;
      osc.frequency.setValueAtTime(hz(note), start);
      if (bend) osc.frequency.exponentialRampToValueAtTime(hz(bend), start + 0.12);
      else depth.connect(osc.detune);
      strike(osc, start, rise, fall, peak, to);
      if (!bend) {
        const free = osc.onended;
        osc.onended = () => { free(); depth.disconnect(osc.detune); };
      }
    }

    // An electric piano note: a round body and a small bell on top.
    function key(note, start, loud, length) {
      tone('triangle', note, start, 0.012, length, 0.075 * loud, tape);
      tone('sine', note + 12, start, 0.008, length * 0.5, 0.028 * loud, tape);
      tone('sine', note + 28, start, 0.004, 0.35, 0.008 * loud, tape);
    }

    function brush(start, type, freq, fall, peak) {
      const source = ctx.createBufferSource();
      source.buffer = noise;
      source.loop = true;
      source.loopStart = Math.random();
      const filter = ctx.createBiquadFilter();
      filter.type = type;
      filter.frequency.value = freq;
      filter.connect(out);
      strike(source, start, 0.004, fall, peak, filter);
      const free = source.onended;
      source.onended = () => { free(); filter.disconnect(); };
    }
    const kick = (start, loud) => tone('sine', 50, start, 0.004, 0.3, 0.2 * loud, out, 31);
    const snare = (start) => { brush(start, 'bandpass', 1500, 0.22, 0.09); tone('triangle', 55, start, 0.003, 0.12, 0.04, out, 50); };
    const hat = (start, loud) => brush(start, 'highpass', 6500, 0.07, 0.022 * loud);

    const loose = () => Math.random() * 0.018; // nobody plays exactly on the beat

    let tune = pick(TUNES);
    let bar = 0;
    let step = 3;
    let drums = false;
    let phrase = [];
    let time = ctx.currentTime + 0.1;

    function writeBar(start) {
      const [bass, ...notes] = tune[bar % 4];

      notes.forEach((note, i) => key(note, start + i * 0.028 + loose(), 0.9, 4.2));
      if (Math.random() < 0.6) notes.slice(1).forEach((note) => key(note, start + BEAT * 2 + SWING + loose(), 0.5, 2));

      tone('triangle', bass, start, 0.02, 2.2, 0.15, tape);
      tone('triangle', bass, start + BEAT * 2 + SWING, 0.02, 1.2, 0.1, tape);

      if (drums) {
        kick(start, 1);
        kick(start + BEAT * 2 + (Math.random() < 0.5 ? SWING : 0), 0.8);
        snare(start + BEAT + loose());
        snare(start + BEAT * 3 + loose());
        for (let beat = 0; beat < 4; beat++) {
          hat(start + beat * BEAT + loose(), 1);
          if (Math.random() < 0.8) hat(start + beat * BEAT + SWING + loose(), 0.6);
        }
      }

      // The tune: a short phrase, answered by the same rhythm two bars later.
      if (bar % 4 === 0) {
        phrase = [];
        for (let slot = 1; slot < 8; slot++) if (Math.random() < 0.42) phrase.push(slot);
      }
      if (bar >= 4 && bar % 2 === 0) {
        for (const slot of phrase) {
          step = Math.min(SCALE.length - 1, Math.max(0, step + pick([-2, -1, -1, 0, 1, 1, 2])));
          key(SCALE[step], start + Math.floor(slot / 2) * BEAT + (slot % 2) * SWING + loose(), 0.75, 1.8);
        }
      }

      // Now and then a crackle, like dust on a record.
      for (let i = 0; i < 5; i++) brush(start + Math.random() * BAR, 'highpass', 2500, 0.012, 0.008 + Math.random() * 0.02);

      bar++;
      if (bar % 8 === 0) drums = !drums || Math.random() < 0.7; // the beat drops out sometimes
      if (bar === 16) { bar = 0; tune = pick(TUNES.filter((t) => t !== tune)); }
    }

    return function writeUntil(end) {
      // Phones can hold the clock while asleep; never try to write into the past.
      if (time < ctx.currentTime) time = ctx.currentTime + 0.1;
      while (time < end) { writeBar(time); time += BAR; }
    };
  }

  let on = true;
  try { on = localStorage.getItem(KEY) !== 'off'; } catch { /* stays on */ }
  let ctx = null; // made only when music first plays, so a muted app stays out of the way
  let master = null;
  let write = null;
  let timer = 0;
  let resting = 0;
  let held = false; // true while a video plays

  // Mix with whatever the phone is already playing instead of stopping it.
  try { if (navigator.audioSession) navigator.audioSession.type = 'ambient'; } catch { /* already the usual way */ }

  const resume = () => { if (ctx && ctx.state !== 'running') ctx.resume().catch(() => {}); };

  function begin() {
    if (!on || held || document.hidden) return;
    if (!ctx) {
      const Context = window.AudioContext ?? window.webkitAudioContext;
      if (!Context) return;
      ctx = new Context();
      master = ctx.createGain();
      master.gain.value = 0;
      master.connect(ctx.destination);
      write = compose(ctx, master);
    }
    clearTimeout(resting);
    resume();
    fade(LEVEL);
    clearInterval(timer);
    const ahead = () => write(ctx.currentTime + 6);
    ahead();
    timer = setInterval(ahead, 2000);
  }

  function fade(to) {
    const now = ctx.currentTime;
    master.gain.cancelScheduledValues(now);
    master.gain.setTargetAtTime(to, now, FADE / 4);
  }

  function rest() {
    if (!ctx) return;
    clearInterval(timer);
    clearTimeout(resting);
    fade(0);
    resting = setTimeout(() => ctx.suspend().catch(() => {}), FADE * 1000);
  }

  // Goes quiet at once for a video, and picks up again after it.
  function hold(yes) {
    held = yes;
    if (!yes) { begin(); return; }
    if (!ctx) return;
    clearInterval(timer);
    clearTimeout(resting);
    master.gain.cancelScheduledValues(ctx.currentTime);
    master.gain.setTargetAtTime(0, ctx.currentTime, 0.05);
    resting = setTimeout(() => ctx.suspend().catch(() => {}), 250);
  }

  function setOn(yes) {
    on = yes;
    try { localStorage.setItem(KEY, yes ? 'on' : 'off'); } catch { /* lasts until the app closes */ }
    if (yes) begin(); else rest();
  }

  document.addEventListener('visibilitychange', () => {
    if (!ctx) { begin(); return; }
    if (!document.hidden) { begin(); return; }
    clearInterval(timer);
    clearTimeout(resting);
    ctx.suspend().catch(() => {});
  });
  // Phones only allow sound after a touch, and a phone call can pause it, so any
  // touch gets it going. A touch on the speaker button is left to that button, so
  // muting before the first note stays silent.
  for (const type of ['touchend', 'click']) {
    document.addEventListener(type, (e) => { if (on && !held && !e.target.closest?.('.music')) resume(); }, { capture: true, passive: true });
  }

  begin(); // plays at once if the phone allows it, otherwise from the first touch

  return { setOn, hold, isOn: () => on, compose, state: () => ctx?.state ?? 'none' };
})();
