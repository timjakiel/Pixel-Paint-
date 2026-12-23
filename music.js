// Smooth, quiet jazz, made up as it goes by the phone itself. There is no
// recording, so there is nothing to download or license, and it never runs out.
const Music = (() => {
  const KEY = 'dabble-music';
  const LEVEL = 0.7; // overall loudness
  const FADE = 2.5; // seconds
  const hz = (note) => 440 * 2 ** ((note - 69) / 12);
  const pick = (list) => list[Math.floor(Math.random() * list.length)];

  // Notes above the root for each kind of chord, chosen so that neighbors in a
  // song share few notes and each change is easy to hear.
  const KINDS = {
    maj9: [4, 7, 11, 14], m9: [3, 7, 10, 14], m7: [0, 3, 7, 10], m6: [0, 3, 7, 9],
    dom: [0, 4, 7, 10], alt: [1, 4, 7, 10], half: [0, 3, 6, 10],
  };
  // Every song has two halves, each a list of bars. A chord is its distance from
  // the home note and its kind, and a bar holds one chord or two.
  const SONGS = [
    {
      a: ['0 maj9', '9 alt', '2 m9', '7 dom'],
      b: ['5 maj9', '5 m6', '4 m7', '9 alt', '2 m9', '7 dom', '0 maj9', '2 m9,7 dom'],
    },
    {
      a: ['5 maj9', '7 dom', '4 m7', '9 m9'],
      b: ['2 m9', '4 alt', '9 m9', '2 dom', '5 maj9', '5 m6', '0 maj9', '4 alt'],
    },
    {
      minor: true,
      a: ['0 m9', '5 m9', '10 dom', '3 maj9'],
      b: ['8 maj9', '2 half,7 alt', '0 m9', '3 dom', '8 maj9', '10 dom', '0 m9', '7 alt'],
    },
    {
      a: ['0 maj9', '11 half,4 alt', '9 m9', '7 m9,0 dom'],
      b: ['5 maj9', '10 dom', '0 maj9', '9 alt', '2 m9', '5 m6,7 dom', '4 m7,9 alt', '2 m9,7 dom'],
    },
    {
      minor: true,
      a: ['0 m9', '8 maj9', '3 maj9', '10 dom'],
      b: ['5 m9', '10 dom', '3 maj9', '8 maj9', '2 half', '7 alt', '0 m9', '0 dom'],
    },
  ].map(({ a, b, minor = false }) => {
    const read = (bars) => bars.map((bar) => bar.split(',').map((c) => c.split(' ')).map(([root, kind]) => ({ root: +root, kind })));
    return { a: read(a), b: read(b), minor };
  });
  // When the keys play in a bar, in beats, and how hard.
  const COMPS = [
    [[0, 0.9]],
    [[0, 0.9], [2.5, 0.5]],
    [[0, 0.85], [1.5, 0.45]],
    [[0.5, 0.75], [2.5, 0.55]],
  ];
  // Rhythms for the tune: which of the 16 half-beats in two bars get a note.
  const RIFFS = [
    [1, 3, 4, 8], [0, 3, 6], [3, 4, 6, 10], [2, 3, 6, 11], [1, 2, 6, 8],
  ];
  const KICKS = [[0], [0, 2.5], [0, 2]];
  const PLAN = ['intro', 'intro', ...Array(8).fill('a'), ...Array(8).fill('b'), ...Array(8).fill('a'), 'out', 'out'];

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
    wet.gain.value = 0.35;
    room.connect(wet).connect(out);

    // Keys, tune and bass go through a dull filter, for a warm, rounded sound.
    const tape = ctx.createBiquadFilter();
    tape.type = 'lowpass';
    tape.frequency.value = 1900;
    tape.connect(out);
    tape.connect(room);
    // A slow, slight wobble in pitch.
    const wobble = ctx.createOscillator();
    const depth = ctx.createGain();
    wobble.frequency.value = 0.45;
    depth.gain.value = 4; // hundredths of a semitone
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

    // The electric piano's gentle pulse.
    const keys = ctx.createGain();
    const pulse = ctx.createOscillator();
    const swell = ctx.createGain();
    keys.connect(tape);
    pulse.frequency.value = 4.2;
    swell.gain.value = 0.13;
    pulse.connect(swell).connect(keys.gain);
    pulse.start();

    // An electric piano note: a round body and a small bell on top.
    function key(note, start, loud, length) {
      tone('triangle', note, start, 0.02, length, 0.068 * loud, keys);
      tone('sine', note + 12, start, 0.012, length * 0.5, 0.02 * loud, keys);
      tone('sine', note + 28, start, 0.006, 0.3, 0.004 * loud, keys);
    }

    // The tune: breathy and round, easing into each note like a soft horn.
    function lead(note, start, loud, length) {
      tone('sine', note, start, 0.07, length, 0.085 * loud, tape);
      tone('triangle', note, start, 0.09, length * 0.8, 0.028 * loud, tape);
    }

    function brush(start, type, freq, fall, peak, rise = 0.004) {
      const source = ctx.createBufferSource();
      source.buffer = noise;
      source.loop = true;
      source.loopStart = Math.random();
      const filter = ctx.createBiquadFilter();
      filter.type = type;
      filter.frequency.value = freq;
      filter.connect(out);
      strike(source, start, rise, fall, peak, filter);
      const free = source.onended;
      source.onended = () => { free(); filter.disconnect(); };
    }
    const kick = (start, loud) => tone('sine', 48, start, 0.008, 0.26, 0.11 * loud, out, 32);
    const tap = (start) => brush(start, 'bandpass', 2100, 0.26, 0.036, 0.012); // a brush on the snare
    const sweep = (start) => brush(start, 'bandpass', 3000, 0.4, 0.009, 0.16); // and dragged across it
    const ride = (start, loud) => brush(start, 'highpass', 7500, 0.16, 0.009 * loud);

    // The bass has a quieter copy an octave up, because phone speakers lose low notes.
    function bass(note, start, length, loud) {
      tone('sine', note, start, 0.03, length, 0.15 * loud, tape);
      tone('triangle', note + 12, start, 0.03, length, 0.035 * loud, tape);
    }

    const loose = () => Math.random() * 0.014; // nobody plays exactly on the beat

    let song = null;
    let home = 0; // the home note, 0 to 11 with 0 as C
    let beat = 0.7; // seconds
    let riffs = null;
    let comps = null;
    let kicks = null;
    let bar = PLAN.length;
    let top = 0; // the highest note of the last chord
    let time = ctx.currentTime + 0.1;

    const other = (list, last) => pick(list.filter((x) => x !== last));
    const riff = (last) => {
      const slots = other(RIFFS, last?.slots);
      let at = 0;
      return { slots, shape: slots.map(() => (at += pick([-2, -1, 1, 1, 2]))) };
    };

    function newSong() {
      song = other(SONGS, song);
      home = (home + pick([2, 3, 5, 7, 9])) % 12;
      beat = 60 / (70 + Math.random() * 6);
      const first = riff();
      riffs = { a: first, b: riff(first) };
      const comp = pick(COMPS);
      comps = { a: comp, b: other(COMPS, comp) };
      const boom = pick(KICKS);
      kicks = { a: boom, b: other(KICKS, boom) };
      bar = 0;
    }

    // The chord's notes in the middle of the keyboard. The hand shifts a little
    // every time instead of sitting in one place.
    function voicing({ root, kind }) {
      const from = (low) => KINDS[kind].map((n) => low + (((home + root + n - low) % 12) + 12) % 12).sort((a, b) => a - b);
      const ways = [52, 54, 56, 58].map(from).filter((notes) => Math.abs(notes[3] - top) >= 2);
      const notes = pick(ways.length ? ways : [from(56)]);
      top = notes[3];
      return notes;
    }

    // The nearest note to `want` that suits the chord. Strong beats get the
    // chord's own notes, and the rest can pass through the scale.
    function suits(want, { root, kind }, strong) {
      const chord = KINDS[kind].map((n) => (home + root + n) % 12);
      const scale = [0, 2, 4, 5, 7, 9, 11].map((n) => (home + (song.minor ? 3 : 0) + n) % 12)
        .filter((n) => !chord.includes((n + 11) % 12)); // a step above a chord note clashes
      const fine = strong ? chord : [...chord, ...scale];
      for (let d = 0; d < 7; d++) {
        for (const note of [want + d, want - d]) if (fine.includes(((note % 12) + 12) % 12)) return note;
      }
      return want;
    }

    function writeBar(start) {
      const part = PLAN[bar];
      const half = part === 'b' ? 'b' : 'a';
      const chords = song[half][(part === 'intro' ? bar : bar - 2) % song[half].length];
      const inPart = (bar - 2) % 8;
      const swing = (b) => start + (Math.floor(b) + (b % 1 === 0.5 ? 0.58 : b % 1)) * beat; // off-beats land a little late
      const chordAt = (b) => chords[Math.min(chords.length - 1, Math.floor((b * chords.length) / 4))];
      const drums = part === 'a' || part === 'b';

      const shapes = chords.map(voicing);
      const hits = drums ? comps[half].slice() : [[0, 0.9]];
      // Two chords in a bar: make sure the second one gets its own hit.
      if (chords.length > 1 && !hits.some(([b]) => b === 2 || b === 2.5)) hits.push([2, 0.8]);
      for (const [b, loud] of hits) {
        shapes[chords.indexOf(chordAt(b))].forEach((note, i) => key(note, swing(b) + i * 0.022 + loose(), loud * 0.85, drums ? 3 : 4));
      }

      const low = (c) => 36 + (home + c.root) % 12 + ((home + c.root) % 12 < 4 ? 12 : 0);
      if (chords.length > 1) {
        bass(low(chords[0]), swing(0), 1.6, 1);
        bass(low(chords[1]), swing(2), 1.6, 0.9);
      } else {
        bass(low(chords[0]), swing(0), drums ? 1.9 : 3, 1);
        if (drums) bass(low(chords[0]) + (KINDS[chords[0].kind].includes(6) ? 6 : 7), swing(bar % 2 ? 2 : 2.5), 1.3, 0.75);
      }

      if (drums) {
        kicks[half].forEach((b, i) => kick(swing(b), i ? 0.7 : 1));
        tap(swing(1) + loose());
        tap(swing(3) + loose());
        sweep(swing(0));
        sweep(swing(2));
        for (const [b, loud] of [[0, 0.8], [1, 1], [1.5, 0.5], [2, 0.8], [3, 1], [3.5, 0.5]]) ride(swing(b) + loose(), loud);
      }

      // The tune: a two-bar riff, two bars of rest, the riff again over new chords,
      // then one long note. It sits higher in the second half.
      if (drums && inPart % 4 < 2 || inPart === 7) {
        const { slots, shape } = riffs[half];
        const middle = half === 'b' ? 76 : 72;
        const second = inPart % 2;
        if (inPart === 7) lead(suits(middle, chordAt(0), true), swing(0) + loose(), 0.8, 3.2);
        else {
          slots.forEach((slot, i) => {
            if (slot >= 8 !== Boolean(second)) return;
            const b = (slot % 8) / 2;
            const want = Math.max(65, Math.min(81, middle + shape[i] * 2));
            lead(suits(want, chordAt(b), b % 1 === 0), swing(b) + loose(), 0.8, 2);
          });
        }
      }
      bar++;
    }

    return function writeUntil(end) {
      // Phones can hold the clock while asleep; never try to write into the past.
      if (time < ctx.currentTime) time = ctx.currentTime + 0.1;
      while (time < end) {
        if (bar === PLAN.length) newSong();
        writeBar(time);
        time += beat * 4;
      }
    };
  }

  let on = true;
  try { on = localStorage.getItem(KEY) !== 'off'; } catch { /* stays on */ }
  let ctx = null; // made only when music first plays, so a muted app stays out of the way
  let master = null;
  let write = null;
  let timer = 0;
  let resting = 0;

  const resume = () => { if (ctx && ctx.state !== 'running') ctx.resume().catch(() => {}); };

  function begin() {
    if (!on || document.hidden) return;
    if (!ctx) {
      const Context = window.AudioContext ?? window.webkitAudioContext;
      if (!Context) return;
      // Mix with whatever the phone is already playing instead of stopping it.
      try { if (navigator.audioSession) navigator.audioSession.type = 'ambient'; } catch { /* already the usual way */ }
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
    document.addEventListener(type, (e) => { if (on && !e.target.closest?.('.music')) resume(); }, { capture: true, passive: true });
  }

  begin(); // plays at once if the phone allows it, otherwise from the first touch

  return { setOn, isOn: () => on, compose, state: () => ctx?.state ?? 'none' };
})();
