/* ChordPath — audio.js
 * The writing screens' player, on Tone.js.
 *   - playProgression: chords on their own (block, arpeggio, strum)
 *   - playBacking:     a section with its rhythm, bass and drums
 *   - playSong:        the whole song, section after section
 *   - playWithMelody:  chords under a melody line
 *   - playDrums:       a groove on its own
 *   - playKey:         what a key sounds like: its scale, then its chords
 *   - previewChord / previewNote: one chord or note, for clicks and hovers
 *
 * Sound:
 *   - The piano, the acoustic guitar and the bass are recordings (daw/samples.js);
 *     until those have loaded, and where they cannot be, synthesised voices stand in.
 *   - The guitar plays the chord shape a guitarist would hold (theory/shapes.js),
 *     strummed string by string, low to high on a down-stroke. The keyboards play
 *     the root in the left hand and the chord close together in the right.
 *   - Every note is put on the audio clock a little ahead of time, so a strum's
 *     strings land where they should however busy the page is. The screen's
 *     beat lights and highlights follow on ordinary timers.
 *   - Stop mutes the output at once and lets nothing already queued through.
 *     A loop goes round without a gap and counts in only once.
 */
(function (global) {
  'use strict';

  const V = global.Voicings;
  const LEAD_MS = 40;            // the first sound comes this long after Play
  const AHEAD_MS = 70;           // notes are handed to the audio clock this far ahead

  let started = false, starting = null;
  let gate = null, master = null, reverb = null, chordFilter = null, chordDrive = null, chordOut = null;
  let chordInst = null, bassInst = null, leadInst = null, underInst = null, clickInst = null;
  let kickDrum = null, snareDrum = null, snareBody = null, hatClosed = null, hatOpen = null;
  const chordVoices = {};        // instrument name → its voice, made once
  let bassIsSampled = false;
  let stopFlag = true;
  let timers = [];
  let previewTimers = [];
  let previewToken = 0;
  let currentInstrument = 'piano';
  let built = { melody: null, texture: null };
  const bandOptions = {
    texture: 'wash',
    drums: 'hazy',
    melody: 'soft',
    levels: { chords: 100, bass: 100, drums: 100, melody: 100 },
  };

  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
  function seededUnit(seed) {
    const x = Math.sin(seed * 999.73) * 43758.5453;
    return x - Math.floor(x);
  }
  function humanOffset(amountMs, seed) { return (seededUnit(seed) - 0.5) * amountMs; }
  function humanVelocity(base, seed, depth) { return clamp(base + (seededUnit(seed) - 0.5) * depth, 0.15, 1); }
  function levelToDb(value) {
    const n = clamp(Number(value == null ? 100 : value), 0, 100);
    return n <= 0 ? -80 : 20 * Math.log10(n / 100);
  }

  function setBaseVolume(inst, db, group) {
    if (!inst) return;
    inst._baseVolumeDb = db;
    inst._mixGroup = group;
    applyInstVolume(inst);
  }
  function applyInstVolume(inst) {
    if (!inst || !inst.volume) return;
    const group = inst._mixGroup || 'chords';
    const level = bandOptions.levels[group] == null ? 100 : bandOptions.levels[group];
    try { inst.volume.value = (inst._baseVolumeDb || 0) + levelToDb(level); } catch (e) {}
  }
  function applyMix() {
    [chordInst, bassInst, leadInst, underInst, kickDrum, snareDrum, snareBody, hatClosed, hatOpen].forEach(applyInstVolume);
  }

  // ── Clocks ───────────────────────────────────────────────────────────────
  // A clock pairs the audio time and the page time at which a playback's
  // "0 ms" falls. soundAt hands a note to the audio clock AHEAD_MS early with
  // its exact time; uiAt runs a screen update when the moment comes.
  function perfNow() { return global.performance && global.performance.now ? global.performance.now() : Date.now(); }
  function nowS() {
    try { return typeof Tone.immediate === 'function' ? Tone.immediate() : Tone.now(); } catch (e) { return perfNow() / 1000; }
  }
  function newClock(leadMs) {
    const lead = leadMs == null ? LEAD_MS : leadMs;
    return { t0: nowS() + lead / 1000, wall0: perfNow() + lead };
  }
  let clock = { t0: 0, wall0: 0 };
  const playing = () => !stopFlag;
  function soundAt(ms, fn) {
    const c = clock;
    timers.push(setTimeout(() => { if (!stopFlag) fn(c.t0 + ms / 1000); }, Math.max(0, c.wall0 + ms - AHEAD_MS - perfNow())));
  }
  function uiAt(ms, fn) {
    const c = clock;
    timers.push(setTimeout(() => { if (playing()) fn(); }, Math.max(0, c.wall0 + ms - perfNow())));
  }
  // A screen update at the audio time a sound was given.
  function uiAtTime(time, fn) {
    timers.push(setTimeout(() => { if (playing()) fn(); }, Math.max(0, (time - nowS()) * 1000)));
  }

  // ── Building the sound ───────────────────────────────────────────────────
  // Everything meets at the gate (which Stop closes), then a gentle bus
  // compressor and a limiter.
  async function start() {
    if (started) return;
    if (starting) return starting;
    starting = (async () => {
      await Tone.start();
      const limiter = new Tone.Limiter(-1).toDestination();
      const comp = Tone.Compressor ? new Tone.Compressor({ threshold: -16, ratio: 2.5, attack: 0.02, release: 0.25 }) : null;
      master = comp ? comp.connect(limiter) : limiter;
      gate = new Tone.Gain(1).connect(master);
      reverb = new Tone.Reverb({ decay: 2.4, preDelay: 0.02, wet: 0.2 }).connect(gate);
      chordOut = new Tone.Gain(1).connect(reverb);
      chordDrive = Tone.Distortion ? new Tone.Distortion({ distortion: 0.35, wet: 0 }).connect(chordOut) : chordOut;
      chordFilter = new Tone.Filter({ type: 'lowpass', frequency: 18000, rolloff: -12 }).connect(chordDrive);
      // The recordings, if they can be had within a moment; otherwise the
      // synthesised voices start, and the recordings take over once loaded.
      if (global.Samples) {
        await Promise.race([global.Samples.load(), new Promise(r => setTimeout(r, 2500))]).catch(() => {});
      }
      buildBass();
      buildDrums();
      buildClick();
      started = true;
      buildLead();
      buildUnder();
      setInstrument(currentInstrument);
      applySpaceTone();
      applyMix();
    })();
    try { await starting; } finally { starting = null; }
  }

  // How much room the sound has, and the chords' colour, by texture.
  function applySpaceTone() {
    if (!reverb) return;
    const t = bandOptions.texture;
    const wet = { clean: 0.14, wash: 0.3, fuzz: 0.22, dark: 0.34 }[t] ?? 0.22;
    try { reverb.wet.value = wet; } catch (e) {}
    try { chordFilter.frequency.value = t === 'dark' ? 2600 : t === 'fuzz' ? 6000 : 18000; } catch (e) {}
    try { if (chordDrive && chordDrive.wet) chordDrive.wet.value = t === 'fuzz' ? 0.35 : 0; } catch (e) {}
  }

  function sampled(set) { return !!(global.Samples && global.Samples.ready(set) && Tone.Sampler); }

  function buildBass() {
    if (bassInst && bassInst.dispose) { try { bassInst.dispose(); } catch (e) {} }
    bassIsSampled = sampled('bass');
    if (bassIsSampled) {
      bassInst = new Tone.Sampler({ urls: global.Samples.urls('bass'), release: 0.18, curve: 'exponential' }).connect(master);
      setBaseVolume(bassInst, -4, 'bass');
    } else {
      bassInst = new Tone.MonoSynth({
        oscillator: { type: 'fmtriangle', modulationType: 'sine', harmonicity: 0.5 },
        envelope: { attack: 0.012, decay: 0.25, sustain: 0.45, release: 0.6 },
        filter: { Q: 1.2, type: 'lowpass', rolloff: -24 },
        filterEnvelope: { attack: 0.01, decay: 0.4, sustain: 0.4, release: 0.5, baseFrequency: 90, octaves: 2.4 },
      }).connect(master);
      setBaseVolume(bassInst, -6, 'bass');
    }
  }

  // The melody voices: soft (a rounded flute-like tone), bell, airy, grit.
  function buildLead() {
    if (!started || built.melody === bandOptions.melody && leadInst) return;
    if (leadInst && leadInst.dispose) { try { leadInst.dispose(); } catch (e) {} }
    switch (bandOptions.melody) {
      case 'bell':
        leadInst = new Tone.FMSynth({
          harmonicity: 3, modulationIndex: 6, oscillator: { type: 'sine' },
          envelope: { attack: 0.004, decay: 0.6, sustain: 0.12, release: 1.2 },
          modulationEnvelope: { attack: 0.004, decay: 0.3, sustain: 0.05, release: 0.8 },
        }).connect(reverb);
        setBaseVolume(leadInst, -13, 'melody');
        break;
      case 'airy':
        leadInst = new Tone.Synth({
          oscillator: { type: 'fatsine', count: 3, spread: 14 },
          envelope: { attack: 0.09, decay: 0.4, sustain: 0.55, release: 1.4 },
        }).connect(reverb);
        setBaseVolume(leadInst, -13, 'melody');
        break;
      case 'grit':
        leadInst = new Tone.MonoSynth({
          oscillator: { type: 'sawtooth' },
          envelope: { attack: 0.01, decay: 0.25, sustain: 0.5, release: 0.4 },
          filter: { Q: 1, type: 'lowpass', rolloff: -24 },
          filterEnvelope: { attack: 0.01, decay: 0.3, sustain: 0.4, release: 0.4, baseFrequency: 600, octaves: 2.5 },
        }).connect(reverb);
        setBaseVolume(leadInst, -14, 'melody');
        break;
      case 'soft':
      default:
        leadInst = new Tone.Synth({
          oscillator: { type: 'custom', partials: [1, 0.25, 0.08, 0.03] },
          envelope: { attack: 0.035, decay: 0.3, sustain: 0.6, release: 0.6 },
        }).connect(reverb);
        setBaseVolume(leadInst, -11, 'melody');
        break;
    }
    built.melody = bandOptions.melody;
  }

  function buildUnder() {
    if (!started) return;
    if (underInst && underInst.dispose) { try { underInst.dispose(); } catch (e) {} }
    const airy = bandOptions.melody === 'airy' || bandOptions.texture === 'wash';
    underInst = new Tone.Synth({
      oscillator: { type: airy ? 'fatsine' : 'triangle', count: airy ? 3 : undefined, spread: airy ? 16 : undefined },
      envelope: { attack: airy ? 0.08 : 0.03, decay: 0.4, sustain: 0.35, release: airy ? 1.8 : 1.2 },
    }).connect(reverb);
    setBaseVolume(underInst, airy ? -18 : -16, 'melody');
    built.texture = bandOptions.texture;
  }

  // The kit: a kick with a short pitch drop, a snare of filtered noise over a
  // short tone, hi-hats of bright filtered noise.
  function buildDrums() {
    kickDrum = new Tone.MembraneSynth({
      pitchDecay: 0.045, octaves: 5.5, oscillator: { type: 'sine' },
      envelope: { attack: 0.001, decay: 0.36, sustain: 0, release: 0.1 },
    }).connect(master);
    const snareTone = Tone.Filter ? new Tone.Filter({ type: 'highpass', frequency: 700 }) : null;
    snareDrum = new Tone.NoiseSynth({ noise: { type: 'white' }, envelope: { attack: 0.001, decay: 0.17, sustain: 0 } });
    if (snareTone) { snareDrum.connect(snareTone); snareDrum._out = snareTone; } else snareDrum._out = snareDrum;
    snareBody = new Tone.MembraneSynth({ pitchDecay: 0.02, octaves: 1.5, envelope: { attack: 0.001, decay: 0.11, sustain: 0, release: 0.05 } });
    const hatTone = () => (Tone.Filter ? new Tone.Filter({ type: 'highpass', frequency: 7200 }) : null);
    hatClosed = new Tone.NoiseSynth({ noise: { type: 'white' }, envelope: { attack: 0.001, decay: 0.045, sustain: 0 } });
    hatOpen = new Tone.NoiseSynth({ noise: { type: 'white' }, envelope: { attack: 0.002, decay: 0.3, sustain: 0 } });
    [hatClosed, hatOpen].forEach(h => { const f = hatTone(); if (f) { h.connect(f); h._out = f; } else h._out = h; });
    applyDrumTone();
  }

  function route(inst, dest) {
    if (!inst || !dest) return;
    const out = inst._out || inst;
    try { out.disconnect(); } catch (e) {}
    try { out.connect(dest); } catch (e) {}
  }

  function applyDrumTone() {
    if (!kickDrum || !snareDrum || !master) return;
    const tone = bandOptions.drums;
    const room = tone === 'dry' ? master : reverb;
    route(kickDrum, master);
    route(snareDrum, room);
    route(snareBody, room);
    route(hatClosed, room);
    route(hatOpen, room);
    const set = {
      dry:     [-1, -9, -13, -22, -20, 0.15],
      soft:    [-6, -16, -20, -28, -26, 0.22],
      distant: [-6, -18, -22, -29, -27, 0.3],
    }[tone] || [-3, -13, -17, -26, -24, 0.24];
    setBaseVolume(kickDrum, set[0], 'drums');
    setBaseVolume(snareDrum, set[1], 'drums');
    setBaseVolume(snareBody, set[2], 'drums');
    setBaseVolume(hatClosed, set[3], 'drums');
    setBaseVolume(hatOpen, set[4], 'drums');
    try { snareDrum.envelope.decay = set[5]; } catch (e) {}
  }

  function buildClick() {
    clickInst = new Tone.MembraneSynth({
      pitchDecay: 0.01, octaves: 2,
      envelope: { attack: 0.001, decay: 0.06, sustain: 0, release: 0.05 },
    }).connect(master);
    try { clickInst.volume.value = -14; } catch (e) {}
  }

  // ── The chord instruments ────────────────────────────────────────────────
  // Each is made once and kept; switching between them never cuts a note.
  // A synthesised stand-in is replaced by the recording once that has loaded.
  function chordVoice(name) {
    const want = name === 'piano' || name === 'guitar' ? (sampled(name) ? 'sampled' : 'synth') : 'synth';
    const have = chordVoices[name];
    if (have && have._kind === want) return have;
    if (have && have.dispose) { try { have.dispose(); } catch (e) {} }
    const v = makeChordVoice(name, want === 'sampled');
    v._kind = want;
    chordVoices[name] = v;
    return v;
  }

  function makeChordVoice(name, useSamples) {
    let inst, db = -10;
    const into = node => { inst.connect(node); return inst; };
    switch (name) {
      case 'guitar':
        if (useSamples) {
          inst = new Tone.Sampler({ urls: global.Samples.urls('guitar'), release: 0.45, curve: 'exponential' });
          db = -8;
        } else {
          inst = new Tone.PolySynth(Tone.Synth, {
            oscillator: { type: 'fmtriangle', modulationType: 'sine', harmonicity: 1 },
            envelope: { attack: 0.004, decay: 0.7, sustain: 0.05, release: 0.8 },
          });
          db = -14;
        }
        return finish(into(chordFilter), db);
      case 'epiano':
        inst = new Tone.PolySynth(Tone.FMSynth, {
          harmonicity: 1, modulationIndex: 3.2, oscillator: { type: 'sine' },
          envelope: { attack: 0.002, decay: 1.6, sustain: 0.25, release: 1.0 },
          modulation: { type: 'sine' },
          modulationEnvelope: { attack: 0.002, decay: 0.5, sustain: 0.12, release: 0.6 },
        });
        return finish(into(chordFilter), -4);
      case 'strings': {
        inst = new Tone.PolySynth(Tone.Synth, {
          oscillator: { type: 'fatsawtooth', count: 3, spread: 22 },
          envelope: { attack: 0.35, decay: 0.3, sustain: 0.85, release: 1.4 },
        });
        const soft = new Tone.Filter({ type: 'lowpass', frequency: 2400, rolloff: -24 }).connect(chordFilter);
        return finish(into(soft), -12);
      }
      case 'pad': {
        inst = new Tone.PolySynth(Tone.Synth, {
          oscillator: { type: 'fattriangle', count: 3, spread: 30 },
          envelope: { attack: 0.7, decay: 0.6, sustain: 0.9, release: 2.2 },
        });
        const soft = new Tone.Filter({ type: 'lowpass', frequency: 1800, rolloff: -12 }).connect(chordFilter);
        return finish(into(soft), -11);
      }
      case 'organ':
        inst = new Tone.PolySynth(Tone.Synth, {
          oscillator: { type: 'custom', partials: [1, 0.7, 0.35, 0.18, 0, 0.08] },
          envelope: { attack: 0.012, decay: 0.1, sustain: 0.95, release: 0.12 },
        });
        return finish(into(chordFilter), -18);
      case 'harp':
        inst = new Tone.PolySynth(Tone.Synth, {
          oscillator: { type: 'custom', partials: [1, 0.35, 0.12, 0.05] },
          envelope: { attack: 0.002, decay: 1.4, sustain: 0, release: 1.2 },
        });
        return finish(into(chordFilter), -8);
      case 'piano':
      default:
        if (useSamples) {
          inst = new Tone.Sampler({ urls: global.Samples.urls('piano'), release: 1.1, curve: 'exponential' });
          db = -1;
        } else {
          inst = new Tone.PolySynth(Tone.Synth, {
            oscillator: { type: 'custom', partials: [1, 0.42, 0.18, 0.08, 0.04] },
            envelope: { attack: 0.003, decay: 1.2, sustain: 0.12, release: 1.2 },
          });
          db = -13;
        }
        return finish(into(chordFilter), db);
    }
    function finish(i, base) { i._defaultDb = base; return i; }
  }

  function setInstrument(name) {
    currentInstrument = name || 'piano';
    if (!started) return;
    chordInst = chordVoice(currentInstrument);
    setBaseVolume(chordInst, chordInst._defaultDb, 'chords');
    // A recording that has finished loading since the start takes over.
    if (!bassIsSampled && sampled('bass')) buildBass();
  }

  function setBandOptions(opts) {
    opts = opts || {};
    if (opts.texture) bandOptions.texture = opts.texture;
    if (opts.drums) bandOptions.drums = opts.drums;
    if (opts.melody) bandOptions.melody = opts.melody;
    if (opts.levels) {
      ['chords', 'bass', 'drums', 'melody'].forEach(k => {
        if (opts.levels[k] != null) bandOptions.levels[k] = clamp(Number(opts.levels[k]), 0, 100);
      });
    }
    if (!started) return;
    applySpaceTone();
    applyDrumTone();
    if (built.melody !== bandOptions.melody) { buildLead(); buildUnder(); }
    else if (built.texture !== bandOptions.texture) buildUnder();
    setInstrument(currentInstrument);
    applyMix();
  }

  // ── Stopping ─────────────────────────────────────────────────────────────
  function allVoices() {
    return Object.values(chordVoices).concat([bassInst, leadInst, underInst, kickDrum, snareDrum, snareBody, hatClosed, hatOpen]).filter(Boolean);
  }
  function releaseAll(time) {
    allVoices().forEach(v => {
      try {
        if (v.releaseAll) v.releaseAll(time);
        else if (v.triggerRelease) v.triggerRelease(time);
      } catch (e) {}
    });
  }
  function clearTimers() { timers.forEach(t => clearTimeout(t)); timers = []; }
  function clearPreviewTimers() { previewTimers.forEach(t => clearTimeout(t)); previewTimers = []; }

  function stopPreview() {
    previewToken += 1;
    clearPreviewTimers();
  }

  // Close the gate at once; whatever was queued ahead dies behind it.
  function stopPlayback() {
    const was = !stopFlag;
    stopFlag = true;
    clearTimers();
    if (!started) return;
    const now = nowS();
    if (was && gate && gate.gain) {
      try { gate.gain.cancelScheduledValues(now); gate.gain.setTargetAtTime(0, now, 0.012); } catch (e) {}
    }
    releaseAll(now);
  }

  function stop() {
    stopPlayback();
    stopPreview();
  }

  // A new playback: anything still queued from the last one is released just
  // before the first new note, and the gate opens for it.
  function beginPlayback() {
    stopPlayback();
    stopPreview();
    stopFlag = false;
    clock = newClock();
    openGate(clock.t0);
  }
  function openGate(at) {
    if (!gate || !gate.gain) return;
    try {
      const now = nowS();
      releaseAll(Math.max(now, at - 0.006));
      gate.gain.cancelScheduledValues(now);
      gate.gain.setValueAtTime(gate.gain.value, now);
      gate.gain.linearRampToValueAtTime(1, Math.max(now + 0.004, at - 0.002));
    } catch (e) {}
  }

  // ── Voicing ──────────────────────────────────────────────────────────────
  const SHARP_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
  function midiName(midi) { return SHARP_NAMES[((midi % 12) + 12) % 12] + (Math.floor(midi / 12) - 1); }
  function nameMidi(name) {
    const m = /^([A-G])([#b]?)(-?\d+)$/.exec(name);
    if (!m) return 60;
    const pc = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }[m[1]] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0);
    return pc + (parseInt(m[3], 10) + 1) * 12;
  }
  function rootName(chord, oct) { return midiName(chord.rootPc + ((oct == null ? 2 : oct) + 1) * 12); }
  function bassRootMidi(chord) { return 40 + ((chord.rootPc - 4 + 12) % 12); }   // E2–D♯3, as the bass tab has it

  // The notes of a chord as the instrument plays it, low to high. `prev` is
  // the raw voicing of the chord before, for smooth voice leading.
  function voiceChord(chord, mode, prev) {
    if (currentInstrument === 'guitar' && global.Shapes) {
      const shape = global.Shapes.best(chord.rootPc, chord.intervals);
      if (shape) return global.Shapes.midi(shape).map(midiName);
    }
    const raw = V ? V.voice(chord, mode || 'smart', { previous: prev || null }) : fallbackVoicing(chord);
    return keyboardVoicing(chord, raw);
  }
  function rawVoicing(chord, mode, prev) {
    return V ? V.voice(chord, mode || 'smart', { previous: prev || null }) : fallbackVoicing(chord);
  }
  function fallbackVoicing(chord) {
    let last = -1;
    return chord.intervals.map(iv => {
      let m = chord.rootPc + iv + 60;
      while (m <= last) m += 12;
      last = m;
      return midiName(m);
    });
  }
  // Root low in the left hand (C3–B3); the chord in the right hand between
  // G3 and A5, each note once, with the bare root left out of a big chord.
  function keyboardVoicing(chord, raw) {
    const left = 48 + chord.rootPc;
    const rightSet = new Set();
    const distinct = new Set(chord.intervals.map(iv => iv % 12)).size;
    raw.map(nameMidi).forEach(m => {
      if (distinct >= 4 && ((m - chord.rootPc) % 12 + 12) % 12 === 0) return;
      while (m < 55) m += 12;
      while (m > 81) m -= 12;
      if (m <= left) m += 12;
      rightSet.add(m);
    });
    const right = [...rightSet].sort((a, b) => a - b);
    return [left, ...right].map(midiName);
  }

  function shouldLoop(opts) {
    if (!opts) return false;
    return typeof opts.loop === 'function' ? !!opts.loop() : !!opts.loop;
  }

  function trigger(inst, notes, dur, time, vel) {
    if (!inst) return;
    try { inst.triggerAttackRelease(notes, dur, time, vel == null ? 0.75 : vel); } catch (e) {}
  }

  function notifyNote(opts, chordIdx, chord, noteName, time) {
    if (!opts || !opts.onNote) return;
    const fire = () => { try { opts.onNote(chordIdx, chord, noteName); } catch (e) {} };
    if (time == null) fire(); else uiAtTime(time, fire);
  }

  // ── Beats and the click ──────────────────────────────────────────────────
  // The felt beats of one bar of `meter`: the strong ones (where each group
  // starts) click higher. onBeat hears the beat's place in the bar (0 to 5
  // in 6/8). None from untilMs on.
  function scheduleMeterBeats(barStartMs, stepMs, meter, opts, untilMs) {
    const M = global.Meters;
    if (!M || !opts) return;
    M.pulses(meter).forEach((p, i) => {
      const t = barStartMs + p.step * stepMs;
      if (untilMs != null && t >= untilMs - 1) return;
      if (opts.metronome) soundAt(t, time => trigger(clickInst, p.strong ? 'C6' : 'C5', '32n', time, 0.9));
      if (opts.onBeat) uiAt(t, () => opts.onBeat(i));
    });
  }

  // One click per beat; every fourth is the accented one.
  function scheduleClick(startMs, beatMs, beats, opts) {
    if (!opts || !opts.metronome) return;
    for (let i = 0; i < beats; i++) {
      const t = startMs + i * beatMs;
      soundAt(t, time => trigger(clickInst, i % 4 === 0 ? 'C6' : 'C5', '32n', time, 0.9));
      if (opts.onBeat) uiAt(t, () => opts.onBeat(i % 4));
    }
  }

  // A count-in: one bar of the time being played (four beats when no time is given).
  function countIn(opts) {
    const tempo = clamp(opts.tempo || 90, 40, 240);
    const beatMs = 60000 / tempo;
    const M = global.Meters;
    const meter = opts.meter || (opts.pattern && opts.pattern.steps ? opts.pattern.steps.meter : null);
    if (meter && M && M.id(meter) !== '4/4') {
      scheduleMeterBeats(0, beatMs / 4, meter, Object.assign({}, opts, { metronome: true }));
      return M.stepsPerBar(meter) * beatMs / 4;
    }
    scheduleClick(0, beatMs, 4, Object.assign({}, opts, { metronome: true }));
    return 4 * beatMs;
  }

  // Note lengths as Tone writes them, in beats.
  const NOTE_BEATS = { '1n': 4, '2n': 2, '4n': 1, '8n': 0.5, '16n': 0.25, '32n': 0.125 };
  function seconds(dur, beatMs) { return typeof dur === 'number' ? dur : (NOTE_BEATS[dur] || 1) * beatMs / 1000; }
  // A note's length, cut so that it stops where its chord does.
  function fitLength(dur, atMs, untilMs, beatMs) {
    const s = seconds(dur, beatMs);
    if (!(untilMs < Infinity)) return s;
    return Math.max(0.05, Math.min(s, (untilMs - atMs) / 1000 - 0.02));
  }

  // ── Passes and loops ─────────────────────────────────────────────────────
  // schedulePass(startMs, first) puts one pass on the clock and returns where
  // it ends. Shortly before the end the next pass is queued if looping, so
  // the loop has no gap; otherwise onDone comes when the last note has.
  function runPasses(schedulePass, opts) {
    let start = 0, first = true;
    const pass = () => {
      const end = schedulePass(start, first);
      first = false;
      uiAt(Math.max(start, end - 300), () => {
        if (shouldLoop(opts)) { start = end; pass(); }
        else uiAt(end + 50, () => { stopFlag = true; if (opts.onDone) opts.onDone(); });
      });
    };
    pass();
  }

  // ── Chords on their own ──────────────────────────────────────────────────
  async function playProgression(chords, opts) {
    opts = opts || {};
    // In another time than 4/4 the plain styles are played as charts made for that time.
    const M = global.Meters;
    if (opts.meter && M && M.id(opts.meter) !== '4/4') {
      const chart = M.styleChart(opts.meter, opts.style || 'block');
      return playBacking(chords, Object.assign({}, opts, {
        pattern: { steps: { meter: M.id(opts.meter), length: M.stepsPerBar(opts.meter), chords: chart.chords, bass: chart.bass, accents: [] },
          drums: { kick: [], snare: [], hhClosed: [], hhOpen: [] }, swing: 0, human: 6 },
        stepsPerChord: opts.beatsPerChord ? Math.round(opts.beatsPerChord * 4) : M.stepsPerBar(opts.meter),
      }));
    }
    await start();
    beginPlayback();
    runPasses((from, first) => {
      let t = from;
      if (first && opts.metronome && opts.countIn) t += countIn(opts);
      return scheduleProgressionPass(chords, opts, t);
    }, opts);
  }

  function scheduleProgressionPass(chords, opts, startMs) {
    const tempo = clamp(opts.tempo || 90, 40, 240);
    const style = opts.style || 'block';
    const withBass = opts.withBass !== false;
    const voicingMode = opts.voicing || 'smart';
    const beatMs = 60000 / tempo;
    const beatsPerChord = opts.beatsPerChord || 4;
    const chordDur = beatMs * beatsPerChord;
    if (opts.metronome) scheduleClick(startMs, beatMs, Math.round(chords.length * beatsPerChord), opts);

    let prevRaw = null;
    let t = startMs;
    const hit = (idx, ch, notes, atMs, dur, vel) => soundAt(atMs, time => {
      [].concat(notes).forEach(n => notifyNote(opts, idx, ch, n, time));
      trigger(chordInst, notes, dur, time, vel);
    });
    const strum = (idx, ch, notes, atMs, spreadMs, dur, vel, up) => {
      (up ? notes.slice().reverse() : notes).forEach((n, j) => {
        hit(idx, ch, n, atMs + j * spreadMs + humanOffset(5, idx * 101 + j), dur, humanVelocity(vel, idx * 131 + j, 0.1));
      });
    };
    for (let i = 0; i < chords.length; i++) {
      const idx = i, ch = chords[i];
      const raw = rawVoicing(ch, voicingMode, prevRaw);
      const voicing = voiceChord(ch, voicingMode, prevRaw);
      prevRaw = raw;
      const top = voicing.slice(-Math.min(4, voicing.length));
      const chordStart = t;
      uiAt(chordStart, () => { if (opts.onChordStart) opts.onChordStart(idx, ch); });
      // A bar of the style at a time: again in each bar a long chord lasts,
      // and only the strokes that fall inside a short one.
      for (let from = 0; from < beatsPerChord; from += 4) {
        const b0 = t + from * beatMs;
        const span = Math.min(4, beatsPerChord - from);
        const barDur = beatMs * span;
        const barNote = Math.max(0.1, barDur / 1000 - 0.06);
        if (withBass) {
          soundAt(b0, time => trigger(bassInst, rootName(ch, 2), Math.max(0.2, barNote * 0.55), time, 0.8));
          if (span >= 4) soundAt(b0 + beatMs * 2, time => trigger(bassInst, rootName(ch, 2), Math.max(0.2, barNote * 0.42), time, 0.7));
        }
        if (style === 'arpeggio') {
          const seqs = [[0, 2, 4, 1, 3, 5, 4, 2], [0, 1, 3, 5, 2, 4, 5, 3], [0, 3, 2, 4, 1, 5, 3, 2], [0, 4, 2, 5, 3, 1, 4, 5]];
          const seq = seqs[idx % seqs.length];
          seq.forEach((noteIdx, j) => {
            const n = voicing[noteIdx % voicing.length];
            hit(idx, ch, n, b0 + j * (barDur / seq.length) + humanOffset(8, idx * 37 + j), (barDur / seq.length) / 1000 + 0.3, humanVelocity(0.72, idx * 41 + j, 0.12));
          });
        } else if (style === 'strum') {
          const ring = Math.max(0.3, barNote);
          strum(idx, ch, voicing, b0, 16, Math.min(ring, beatMs * 2 / 1000), 0.8, false);
          if (span > 1.5) strum(idx, ch, top, b0 + beatMs * 1.5, 10, beatMs / 1000, 0.45, true);
          if (span > 2) strum(idx, ch, voicing, b0 + beatMs * 2, 14, Math.max(0.2, (span - 2) * beatMs / 1000), 0.66, false);
          if (span > 3.5) strum(idx, ch, top, b0 + beatMs * 3.5, 10, beatMs * 0.5 / 1000, 0.42, true);
        } else {
          hit(idx, ch, voicing, b0, Math.max(0.5, barNote * (span >= 4 ? 0.5 : 0.95)), 0.72);
          if (span >= 4) hit(idx, ch, top, b0 + beatMs * 2, Math.max(0.35, barNote * 0.48), 0.5);
        }
      }
      t += chordDur;
    }
    return t;
  }

  // ── Sections with their patterns ─────────────────────────────────────────
  // Puts one pass of `chords` on the clock from startOffset ms, and returns
  // where it ends.
  function scheduleBacking(chords, opts, startOffset) {
    opts = opts || {};
    const tempo = clamp(opts.tempo || 90, 40, 240);
    const pattern = opts.pattern || { drums: { kick: [0, 8], snare: [4, 12], hhClosed: [0, 2, 4, 6, 8, 10, 12, 14], hhOpen: [] }, bass: 'root', chords: 'block' };
    const sixteenthMs = (60000 / tempo) / 4;
    const beatMs = sixteenthMs * 4;
    const chart = pattern.steps && global.Meters ? pattern.steps : null;
    if (chart) return scheduleChartSection(chords, opts, startOffset, pattern, chart, sixteenthMs, beatMs);
    // A chord lasts a bar unless the section says otherwise: half a bar, two bars...
    const stepsPerChord = Math.max(1, Math.round(opts.stepsPerChord || 16));
    const totalSteps = chords.length * stepsPerChord;
    const bars = Math.ceil(totalSteps / 16);
    // pattern.swing may be a tuned number (0-0.3) or legacy boolean true (=0.18)
    const swingAmt = (opts.swing != null ? opts.swing : (typeof pattern.swing === 'number' ? pattern.swing : (pattern.swing ? 0.18 : 0)));
    const voicingMode = opts.voicing || 'smart';
    const withBass = opts.withBass !== false;
    const drumHuman = pattern.drum && pattern.drum.human != null
      ? pattern.drum.human
      : (bandOptions.drums === 'hazy' || bandOptions.drums === 'distant' ? 14 : 6);

    // Bar by bar: the beat lights, the drums and the click, up to where the last chord ends.
    for (let bar = 0; bar < bars; bar++) {
      const barStartMs = startOffset + bar * 16 * sixteenthMs;
      const steps = Math.min(16, totalSteps - bar * 16);
      if (opts.onBeat) {
        for (let b = 0; b < 4 && b * 4 < steps; b++) uiAt(barStartMs + b * beatMs, () => opts.onBeat(b));
      }
      scheduleDrumGroove(pattern.drums, bar, bars, barStartMs, sixteenthMs, swingAmt, drumHuman, pattern.drum, undefined, steps);
      if (opts.metronome) scheduleClick(barStartMs, beatMs, Math.ceil(steps / 4), Object.assign({}, opts, { onBeat: null }));
    }

    let prevRaw = null;
    for (let ci = 0; ci < chords.length; ci++) {
      const ch = chords[ci];
      const next = chords[ci + 1];
      const chordStartMs = startOffset + ci * stepsPerChord * sixteenthMs;
      const chordEndMs = chordStartMs + stepsPerChord * sixteenthMs;
      const raw = rawVoicing(ch, voicingMode, prevRaw);
      const voicing = voiceChord(ch, voicingMode, prevRaw);
      prevRaw = raw;
      // The style's bar once for every bar the chord lasts, cut off where the
      // chord ends. Only the last bar leads into the next chord.
      for (let from = 0; from < stepsPerChord; from += 16) {
        const at = chordStartMs + from * sixteenthMs;
        const last = from + 16 >= stepsPerChord;
        const until = from + 16 > stepsPerChord ? chordEndMs : Infinity;
        if (withBass) schedulesBass(pattern.bass, ch, last ? next : null, at, sixteenthMs, until);
        schedulesChords(pattern.chords, voicing, at, sixteenthMs, swingAmt, opts, ci, ch, until);
      }
      uiAt(chordStartMs, () => { if (opts.onChordStart) opts.onChordStart(ci, ch); });
    }

    scheduleMelodyEvents(opts.melody, leadInst, startOffset, beatMs, 0.8, opts);
    scheduleMelodyEvents(opts.underMelody, underInst, startOffset, beatMs, 0.5, opts);
    return startOffset + totalSteps * sixteenthMs;
  }

  // A section played from a chart, bar after bar, in any time. A chord lasts
  // opts.stepsPerChord sixteenths (a bar unless the section says otherwise).
  function scheduleChartSection(chords, opts, startOffset, pattern, chart, sixteenthMs, beatMs) {
    const L = chart.length;
    const stepsPerChord = Math.max(1, Math.round(opts.stepsPerChord || L));
    const totalSteps = chords.length * stepsPerChord;
    const bars = Math.ceil(totalSteps / L);
    const voicingMode = opts.voicing || 'smart';
    const withBass = opts.withBass !== false;
    const drumHuman = pattern.human != null ? pattern.human : 6;
    let prevRaw = null;
    const voicings = chords.map(ch => {
      const raw = rawVoicing(ch, voicingMode, prevRaw);
      const v = voiceChord(ch, voicingMode, prevRaw);
      prevRaw = raw;
      return v;
    });
    for (let bar = 0; bar < bars; bar++) {
      const barStartMs = startOffset + bar * L * sixteenthMs;
      scheduleMeterBeats(barStartMs, sixteenthMs, chart.meter, opts);
      scheduleDrumGroove(pattern.drums, bar, bars, barStartMs, sixteenthMs, 0, drumHuman, pattern.drum, L);
      scheduleChartBar(chart, bar, chords, voicings, stepsPerChord, totalSteps, startOffset, sixteenthMs, opts, withBass);
    }
    chords.forEach((ch, ci) => uiAt(startOffset + ci * stepsPerChord * sixteenthMs, () => { if (opts.onChordStart) opts.onChordStart(ci, ch); }));
    scheduleMelodyEvents(opts.melody, leadInst, startOffset, beatMs, 0.8, opts);
    scheduleMelodyEvents(opts.underMelody, underInst, startOffset, beatMs, 0.5, opts);
    return startOffset + totalSteps * sixteenthMs;
  }

  // One bar of a section played from a chart (theory/meters.js): strokes,
  // picked notes, chucks and bass, each on the chord sounding at that point
  // and none ringing on into the next chord.
  function scheduleChartBar(chart, bar, chords, voicings, stepsPerChord, totalSteps, startOffset, stepMs, opts, withBass) {
    const M = global.Meters;
    const L = chart.length;
    M.chordHits(chart.chords).forEach((h, k) => {
      const abs = bar * L + h.step;
      if (abs >= totalSteps) return;
      const ci = Math.min(chords.length - 1, Math.floor(abs / stepsPerChord));
      const ch = chords[ci];
      const voicing = voicings[ci];
      const ringSteps = Math.min(h.length, (ci + 1) * stepsPerChord - abs, totalSteps - abs);
      const dur = Math.max(0.06, ringSteps * stepMs / 1000 - 0.03);
      const at = startOffset + abs * stepMs;
      const seed = (bar + 1) * 97 + k * 31;
      if (h.kind === 'pick') {
        const n = voicing[(h.tone - 1) % voicing.length];
        soundAt(at + humanOffset(5, seed), time => { notifyNote(opts, ci, ch, n, time); trigger(chordInst, n, dur, time, humanVelocity(0.62, seed, 0.1)); });
        return;
      }
      const top = voicing.slice(-Math.min(4, voicing.length));
      const notes = h.kind === 'up' ? top.slice().reverse() : h.kind === 'chuck' ? top : voicing;
      const spread = h.kind === 'down' ? 14 : h.kind === 'up' ? 10 : 4;
      const vel = h.kind === 'chuck' ? 0.28 : h.kind === 'up' ? (h.accent ? 0.6 : 0.42) : (h.accent ? 0.8 : 0.55);
      notes.forEach((n, j) => {
        soundAt(at + j * spread + humanOffset(4, seed + j), time => {
          notifyNote(opts, ci, ch, n, time);
          trigger(chordInst, n, h.kind === 'chuck' ? 0.05 : dur, time, humanVelocity(vel, seed + j, 0.12));
        });
      });
    });
    if (!withBass) return;
    M.bassHits(chart.bass).forEach(h => {
      const abs = bar * L + h.step;
      if (abs >= totalSteps) return;
      const ci = Math.min(chords.length - 1, Math.floor(abs / stepsPerChord));
      const ch = chords[ci];
      const next = chords[(ci + 1) % chords.length];
      const root = bassRootMidi(ch);
      const midi = h.degree === 'fifth' ? root + 7 - (root + 7 > 51 ? 12 : 0)
        : h.degree === 'octave' ? root + 12
        : h.degree === 'third' ? root + (ch.intervals.includes(3) && !ch.intervals.includes(4) ? 3 : 4)
        : h.degree === 'approach' ? bassRootMidi(next) - 1
        : root;
      const ringSteps = Math.min(h.length, (ci + 1) * stepsPerChord - abs, totalSteps - abs);
      soundAt(startOffset + abs * stepMs, time => trigger(bassInst, midiName(midi), Math.max(0.08, ringSteps * stepMs / 1000 - 0.06), time, 0.8));
    });
  }

  async function playBacking(chords, opts) {
    opts = opts || {};
    await start();
    beginPlayback();
    runPasses((from, first) => {
      let t = from;
      if (first && opts.metronome && opts.countIn) t += countIn(opts);
      return scheduleBacking(chords, opts, t);
    }, opts);
  }

  // ── The whole song ───────────────────────────────────────────────────────
  // items: Song.buildPlayback(song) → [{ sectionId, name, chords, melody,
  //   under, pattern, tempo, stepsPerChord, repeat, levels, tones }]
  // Sections follow one another on one clock; each is queued a moment before
  // the one before it ends, with its own tempo, time and sound.
  async function playSong(items, opts) {
    opts = opts || {};
    await start();
    beginPlayback();
    if (!items || !items.length) { stopFlag = true; if (opts.onDone) opts.onDone(); return; }
    const queue = [];
    items.forEach((item, idx) => {
      const reps = Math.max(1, item.repeat || 1);
      for (let r = 0; r < reps; r++) queue.push({ item, idx });
    });
    let cursor = 0, qi = 0;
    const next = () => {
      if (stopFlag) return;
      if (qi >= queue.length) {
        if (shouldLoop(opts)) qi = 0;
        else { uiAt(cursor + 50, () => { stopFlag = true; if (opts.onDone) opts.onDone(); }); return; }
      }
      const { item, idx } = queue[qi++];
      if (item.tones || item.levels) {
        setBandOptions({
          texture: item.tones && item.tones.texture,
          drums: item.tones && item.tones.drums,
          melody: item.tones && item.tones.melody,
          levels: item.levels,
        });
      }
      const begin = cursor;
      uiAt(begin, () => { if (opts.onSectionStart) opts.onSectionStart(idx, item); });
      cursor = scheduleBacking(item.chords, {
        tempo: item.tempo,
        pattern: item.pattern,
        stepsPerChord: item.stepsPerChord,
        voicing: opts.voicing || 'smart',
        withBass: opts.withBass !== false,
        melody: item.melody,
        underMelody: item.under,
        metronome: false,
        onBeat: opts.onBeat,
        onChordStart: opts.onChordStart ? (ci, ch) => opts.onChordStart(idx, ci, ch) : null,
        onNote: opts.onNote,
      }, begin);
      uiAt(Math.max(begin, cursor - 300), next);
    };
    next();
  }

  async function playDrums(opts) {
    opts = opts || {};
    await start();
    beginPlayback();
    const tempo = clamp(opts.tempo || 90, 40, 240);
    const pattern = opts.pattern || { drums: { kick: [0, 8], snare: [4, 12], hhClosed: [0, 2, 4, 6, 8, 10, 12, 14], hhOpen: [] }, swing: 0 };
    const sixteenthMs = (60000 / tempo) / 4;
    const beatMs = sixteenthMs * 4;
    const bars = clamp(parseInt(opts.bars || 4, 10) || 4, 1, 32);
    const swingAmt = opts.swing != null ? opts.swing : (pattern.swing || 0);
    const drumHuman = pattern.drum && pattern.drum.human != null
      ? pattern.drum.human
      : (bandOptions.drums === 'hazy' || bandOptions.drums === 'distant' ? 14 : 6);
    const chart = pattern.steps && global.Meters ? pattern.steps : null;
    const barSteps = chart ? chart.length : 16;
    runPasses((from, first) => {
      let t = from;
      if (first && opts.metronome && opts.countIn) t += countIn(Object.assign({}, opts, { tempo }));
      for (let bar = 0; bar < bars; bar++) {
        const barStartMs = t + bar * barSteps * sixteenthMs;
        if (chart) scheduleMeterBeats(barStartMs, sixteenthMs, chart.meter, opts);
        else {
          if (opts.onBeat) for (let b = 0; b < 4; b++) uiAt(barStartMs + b * beatMs, () => opts.onBeat(b));
          if (opts.metronome) scheduleClick(barStartMs, beatMs, 4, Object.assign({}, opts, { onBeat: null }));
        }
        scheduleDrumGroove(pattern.drums, bar, bars, barStartMs, sixteenthMs, chart ? 0 : swingAmt, drumHuman, pattern.drum, barSteps);
      }
      return t + bars * barSteps * sixteenthMs;
    }, opts);
  }

  function scheduleMelodyEvents(events, inst, startOffset, beatMs, velocity, opts) {
    if (!events || !events.length || !inst) return;
    events.forEach(ev => {
      const at = startOffset + ev.beatStart * beatMs;
      const dur = Math.max(0.05, ev.beats * beatMs / 1000 - 0.02);
      soundAt(at, time => { notifyNote(opts, -1, null, ev.name, time); trigger(inst, ev.name, dur, time, velocity == null ? 0.8 : velocity); });
    });
  }

  // barSteps: sixteenths in the bar. Only 4/4 bars get the style fills; a
  // groove written for another time plays as written. stepsLimit: where a
  // bar cut short by the end of the section stops.
  function scheduleDrumGroove(drums, barIdx, totalBars, startMs, stepMs, swingAmt, drumHuman, meta, barSteps, stepsLimit) {
    const plain = barSteps && barSteps !== 16;
    const d = plain ? {
      kick: (drums && drums.kick || []).slice(), snare: (drums && drums.snare || []).slice(),
      hhClosed: (drums && drums.hhClosed || []).slice(), hhOpen: (drums && drums.hhOpen || []).slice(),
    } : varyDrumPattern(drums || {}, barIdx, totalBars, meta);
    const swungOffset = step => (swingAmt > 0 && (step % 2 === 1) ? stepMs * swingAmt : 0);
    ['kick', 'snare', 'hhClosed', 'hhOpen'].forEach(layer => {
      (d[layer] || []).forEach(step => {
        if (stepsLimit != null && step >= stepsLimit) return;
        const seed = (barIdx + 1) * 101 + step * 7 + layer.length * 13;
        const at = startMs + step * stepMs + swungOffset(step) + humanOffset(drumHuman, seed);
        const ghostSnare = !plain && layer === 'snare' && step !== 4 && step !== 12;
        const baseVel = layer === 'kick' ? 0.85 : ghostSnare ? 0.3 : layer === 'snare' ? 0.72 : layer === 'hhOpen' ? 0.4 : (step % 4 === 0 ? 0.36 : 0.26);
        const vel = humanVelocity(baseVel, seed + 5, layer === 'kick' ? 0.14 : 0.12);
        soundAt(at, time => {
          try {
            if (layer === 'kick') kickDrum.triggerAttackRelease('C1', '8n', time, vel);
            else if (layer === 'snare') {
              snareDrum.triggerAttackRelease('16n', time, vel);
              if (snareBody) snareBody.triggerAttackRelease('G2', '32n', time, vel * 0.8);
            }
            else if (layer === 'hhClosed') hatClosed.triggerAttackRelease('32n', time, vel);
            else if (layer === 'hhOpen') hatOpen.triggerAttackRelease('8n', time, vel);
          } catch (e) {}
        });
      });
    });
  }

  function uniqueSteps(steps) {
    return Array.from(new Set((steps || []).filter(s => Number.isFinite(s) && s >= 0 && s < 16))).sort((a, b) => a - b);
  }

  function varyDrumPattern(drums, chordIdx, totalChords, meta) {
    const out = {
      kick: uniqueSteps(drums.kick),
      snare: uniqueSteps(drums.snare),
      hhClosed: uniqueSteps(drums.hhClosed),
      hhOpen: uniqueSteps(drums.hhOpen),
    };
    if (!out.kick.length && !out.snare.length && !out.hhClosed.length && !out.hhOpen.length) return out;
    const family = meta && meta.family || '';
    const last = chordIdx === totalChords - 1;
    if (family === 'Shoegaze') {
      if (chordIdx % 2 === 1) out.kick.push(15);
      if (chordIdx % 3 === 2) out.snare.push(11);
      if (last) out.hhOpen.push(15);
    } else if (family === 'Post-Punk') {
      if (chordIdx % 2 === 0) out.kick.push(10);
      if (chordIdx % 2 === 1) out.hhClosed.push(3, 7, 11, 15);
      if (last) out.snare.push(14);
    } else if (family === 'Jangle') {
      if (chordIdx % 2 === 1) out.kick.push(6);
      out.hhClosed.push(chordIdx % 2 ? 2 : 10);
      if (last) out.hhOpen.push(14);
    } else if (family === 'Dream Pop') {
      if (chordIdx % 2 === 1) out.kick.push(10);
      out.hhClosed.push(3, 11);
      if (last) out.hhOpen.push(15);
    } else if (family === 'Slowcore') {
      if (last) out.kick.push(10);
      if (last && out.snare.length) out.snare.push(14);
    } else if (family === 'Folk') {
      if (chordIdx % 2 === 1) out.kick.push(10);
      if (last) out.snare.push(14);
    } else if (family === 'Indie Rock') {
      if (chordIdx % 2 === 0) out.kick.push(6);
      if (chordIdx % 2 === 1) out.hhOpen.push(15);
      if (last) out.snare.push(14, 15);
    } else if (family === 'Electronic') {
      if (chordIdx % 2 === 1) out.hhClosed.push(1, 9);
      if (last) out.hhOpen.push(14);
      if (last) out.kick.push(15);
    }
    out.kick = uniqueSteps(out.kick);
    out.snare = uniqueSteps(out.snare);
    out.hhClosed = uniqueSteps(out.hhClosed);
    out.hhOpen = uniqueSteps(out.hhOpen);
    return out;
  }

  // untilMs: where the chord ends, when that is before the end of the bar.
  function schedulesBass(bassType, ch, next, startMs, stepMs, untilMs) {
    const beat = stepMs * 4;
    const until = untilMs == null ? Infinity : untilMs;
    const root = rootName(ch, 2);
    const fifth = midiName(((ch.rootPc + 7) % 12) + 36);
    const oct = rootName(ch, 3);
    const third = midiName(((ch.rootPc + (ch.intervals[1] || 4)) % 12) + 36);
    function bassHit(note, atMs, dur, vel) {
      const at = startMs + atMs;
      if (at >= until - 1) return;
      const length = fitLength(dur || '8n', at, until, beat);
      soundAt(at, time => trigger(bassInst, note, length, time, vel == null ? 0.8 : vel));
    }
    switch (bassType) {
      case 'root':
        bassHit(root, 0, '2n');
        bassHit(root, beat * 2, '2n', 0.72);
        break;
      case 'root-fifth':
        bassHit(root, 0, '4n'); bassHit(fifth, beat, '4n', 0.7);
        bassHit(root, beat * 2, '4n', 0.76); bassHit(fifth, beat * 3, '4n', 0.68);
        break;
      case 'walking': {
        const tones = [root, third, fifth, oct];
        bassHit(tones[0], 0, '4n');
        bassHit(tones[1], beat, '4n', 0.7);
        bassHit(tones[2], beat * 2, '4n', 0.74);
        if (next) bassHit(midiName(((next.rootPc + 11) % 12) + 36), beat * 3, '4n', 0.7);
        else bassHit(tones[3], beat * 3, '4n', 0.7);
        break;
      }
      case 'tumbao':
        bassHit(root, 0, '4n');
        bassHit(fifth, beat * 1 + stepMs * 2, '8n', 0.7);
        bassHit(root, beat * 2 + stepMs * 2, '8n', 0.74);
        bassHit(fifth, beat * 3, '4n', 0.7);
        break;
      case 'reggae':
        bassHit(root, beat * 2, '2n');
        break;
      case 'funk-16th':
        bassHit(root, 0, '16n');
        bassHit(oct, beat + stepMs * 1, '16n', 0.7);
        bassHit(root, beat * 1 + stepMs * 3, '16n', 0.66);
        bassHit(root, beat * 2, '16n', 0.78);
        bassHit(oct, beat * 2 + stepMs * 3, '16n', 0.7);
        bassHit(root, beat * 3 + stepMs * 1, '16n', 0.68);
        break;
      case 'pumping':
        for (let i = 0; i < 8; i++) bassHit(root, i * stepMs * 2, '8n', i % 2 ? 0.66 : 0.78);
        break;
      case 'sustained':
        bassHit(root, 0, '1n');
        break;
      default:
        bassHit(root, 0, '2n');
    }
  }

  // untilMs: where the chord ends, when that is before the end of the bar.
  function schedulesChords(chordType, voicing, startMs, stepMs, swing, opts, chordIdx, chord, untilMs) {
    const beat = stepMs * 4;
    const until = untilMs == null ? Infinity : untilMs;
    const top = n => voicing.slice(-Math.min(n, voicing.length));
    const low = n => voicing.slice(0, Math.min(n, voicing.length));
    const noteFrom = idx => voicing[((idx % voicing.length) + voicing.length) % voicing.length];
    function hit(notes, atMs, dur, velocity) {
      const at = startMs + atMs;
      if (at >= until - 1) return;
      const length = fitLength(dur || '4n', at, until, beat);
      soundAt(at, time => {
        [].concat(notes).forEach(n => notifyNote(opts, chordIdx, chord, n, time));
        trigger(chordInst, notes, length, time, velocity == null ? 0.7 : velocity);
      });
    }
    function strum(atMs, notes, spreadMs, dur, velocity, reverse) {
      (reverse ? notes.slice().reverse() : notes).forEach((n, j) => {
        const at = startMs + atMs + j * spreadMs + humanOffset(5, chordIdx * 41 + j);
        if (at >= until - 1) return;
        const length = fitLength(dur || '8n', at, until, beat);
        soundAt(at, time => {
          notifyNote(opts, chordIdx, chord, n, time);
          trigger(chordInst, n, length, time, humanVelocity(velocity || 0.7, chordIdx * 31 + j, 0.12));
        });
      });
    }

    switch (chordType) {
      case 'block':
        hit(voicing, 0, '2n');
        hit(top(4), beat * 2, '2n', 0.52);
        break;
      case 'strum':
        strum(0, voicing, 16, '2n', 0.78, false);
        strum(beat + stepMs * 2, top(4), 10, '8n', 0.42, true);
        strum(beat * 2, voicing, 14, '2n', 0.66, false);
        strum(beat * 3 + stepMs * 2, top(4), 10, '8n', 0.44, true);
        break;
      case 'comp':
        hit(voicing, beat * 1 + stepMs * 2 + (swing ? stepMs * 0.4 : 0), '4n');
        hit(voicing, beat * 3 + stepMs * 2 + (swing ? stepMs * 0.4 : 0), '4n');
        break;
      case 'four-floor':
        for (let i = 0; i < 4; i++) hit(voicing, i * beat + stepMs * 2, '8n');
        break;
      case 'skank':
        for (let i = 0; i < 4; i++) hit(top(3), i * beat + stepMs * 2, '8n', 0.6);
        break;
      case 'arp':
        [
          [0, 2, 4, 1, 3, 5, 4, 2],
          [0, 1, 3, 5, 2, 4, 5, 3],
          [0, 3, 2, 4, 1, 5, 3, 2],
          [0, 4, 2, 5, 3, 1, 4, 5],
        ][chordIdx % 4].forEach((noteIdx, i) => hit([noteFrom(noteIdx)], i * stepMs * 2, '8n', i % 2 ? 0.58 : 0.72));
        break;
      case 'sustained':
        hit(voicing, 0, '1n');
        break;
      case 'travis':
        hit([voicing[0]], 0, '4n');
        hit(voicing.slice(1), beat * 1, '4n', 0.58);
        hit([voicing[0]], beat * 2, '4n');
        hit(voicing.slice(1), beat * 3, '4n', 0.58);
        break;
      case 'shoegaze-wash':
        strum(0, voicing, 30, '1n', 0.7, false);
        hit(chordIdx % 2 ? top(4) : [...low(1), ...top(3)], beat * 2 + stepMs * 2, '4n', 0.42);
        hit(top(2), beat * 3 + stepMs, '8n', 0.3);
        break;
      case 'tremolo-wash':
        strum(0, voicing, 26, '2n', 0.64, false);
        for (let i = 2; i < 16; i += 2) {
          const notes = i % 4 === 0 ? top(3) : [noteFrom(chordIdx + i)];
          hit(notes, i * stepMs, '16n', i % 4 === 0 ? 0.42 : 0.32);
        }
        break;
      case 'half-wash':
        strum(0, voicing, 34, '1n', 0.7, false);
        hit(chordIdx % 2 ? top(4) : voicing, beat * 3, '4n', 0.45);
        break;
      case 'reverse-swell':
        hit(top(3), beat + stepMs * 2, '8n', 0.28);
        strum(beat * 2 + stepMs * 2, voicing, 30, '2n', 0.66, true);
        break;
      case 'noise-pop-drive':
        for (let i = 0; i < 8; i++) strum(i * stepMs * 2, voicing, 9, '8n', i % 2 ? 0.46 : 0.62, i % 2 === 1);
        break;
      case 'glide-strum':
        strum(0, voicing, 18, '4n', 0.72, false);
        strum(beat + stepMs * 2, chordIdx % 2 ? top(4) : voicing.slice(1), 10, '8n', 0.46, true);
        strum(beat * 2, voicing, 16, '4n', 0.66, false);
        strum(beat * 3 + stepMs * 2, top(4), 10, '8n', 0.42, true);
        break;
      case 'postpunk-chime':
        hit(voicing.slice(-2), beat * 1, '8n');
        hit(voicing, beat * 1 + stepMs * 2, '8n');
        hit(voicing.slice(-2), beat * 3, '8n');
        hit(voicing, beat * 3 + stepMs * 2, '8n');
        break;
      case 'cold-pulse':
        hit(top(3), 0, '8n', 0.55);
        hit([noteFrom(chordIdx + 2), noteFrom(chordIdx + 4)], beat, '8n', 0.42);
        hit(voicing, beat * 2, '8n', 0.58);
        hit(top(3), beat * 3, '8n', 0.42);
        break;
      case 'chorus-chop':
        [0, 3, 6, 8, 11, 14].forEach((s, i) => hit(i % 2 ? voicing.slice(-2) : voicing, s * stepMs, '16n', i % 2 ? 0.42 : 0.58));
        break;
      case 'jangle-arp':
        [
          [0, 2, 4, 5, 3, 1, 4, 2, 0, 3, 5, 4, 2, 1, 3, 5],
          [0, 1, 3, 5, 4, 2, 5, 3, 0, 2, 4, 1, 3, 5, 2, 4],
          [0, 3, 1, 4, 2, 5, 4, 1, 0, 2, 5, 3, 1, 4, 2, 5],
        ][chordIdx % 3].forEach((noteIdx, i) => hit([noteFrom(noteIdx)], i * stepMs, '16n', i % 4 === 0 ? 0.64 : 0.48));
        break;
      case 'dream-pulse':
        hit(voicing, 0, '4n');
        hit(chordIdx % 2 ? top(4) : [...low(1), ...top(2)], beat * 1 + stepMs * 2, '8n');
        hit(voicing, beat * 2, '4n');
        hit(top(3), beat * 3 + stepMs * 2, '8n', 0.44);
        break;
      case 'slowcore-swell':
        hit(voicing, 0, '1n');
        break;
      case 'slow-pick':
        hit([voicing[0]], 0, '4n', 0.5);
        hit(chordIdx % 2 ? top(3) : [noteFrom(2), noteFrom(4)], beat + stepMs * 2, '4n', 0.42);
        hit([noteFrom(chordIdx + 1)], beat * 3, '4n', 0.36);
        break;
      case 'folk-pick':
        hit([voicing[0]], 0, '8n');
        hit(voicing.slice(1), stepMs * 2, '8n', 0.56);
        hit([voicing[0]], beat, '8n');
        hit(voicing.slice(-2), beat + stepMs * 2, '8n', 0.56);
        hit([voicing[0]], beat * 2, '8n');
        hit(voicing.slice(1), beat * 2 + stepMs * 2, '8n', 0.56);
        hit([voicing[0]], beat * 3, '8n');
        hit(voicing.slice(-2), beat * 3 + stepMs * 2, '8n', 0.56);
        break;
      case 'drone-strum':
        strum(0, voicing, 18, '2n', 0.62, false);
        hit(top(2), beat + stepMs * 2, '8n', 0.35);
        hit([noteFrom(chordIdx + voicing.length - 1)], beat * 3 + stepMs * 2, '8n', 0.35);
        break;
      default:
        hit(voicing, 0, '2n');
    }
  }

  // ── Chords under a melody ────────────────────────────────────────────────
  async function playWithMelody(chords, melody, opts) {
    opts = opts || {};
    await start();
    beginPlayback();
    const tempo = clamp(opts.tempo || 90, 40, 240);
    const beatMs = 60000 / tempo;
    const beatsPerChord = opts.beatsPerChord || 2;
    const chordDur = beatMs * beatsPerChord;
    const voicingMode = opts.voicing || 'smart';
    const M = global.Meters;
    runPasses((from, first) => {
      let startOffset = from;
      if (first && opts.metronome && opts.countIn) startOffset += countIn(Object.assign({}, opts, { tempo }));
      const endMs = startOffset + chords.length * chordDur;
      // The beat lights, and the click when it is on, bar after bar of the time.
      if (M) {
        const barMs = M.barQuarters(opts.meter || '4/4') * beatMs;
        for (let barStart = startOffset; barStart < endMs - 1; barStart += barMs) scheduleMeterBeats(barStart, beatMs / 4, opts.meter || '4/4', opts, endMs);
      }
      let prevRaw = null;
      chords.forEach((ch, i) => {
        const raw = rawVoicing(ch, voicingMode, prevRaw);
        const voicing = voiceChord(ch, voicingMode, prevRaw);
        prevRaw = raw;
        const at = startOffset + i * chordDur;
        uiAt(at, () => { if (opts.onChordStart) opts.onChordStart(i, ch); });
        soundAt(at, time => {
          voicing.forEach(n => notifyNote(opts, i, ch, n, time));
          trigger(chordInst, voicing, chordDur / 1000 - 0.05, time, 0.6);
          if (opts.withBass !== false) trigger(bassInst, rootName(ch, 2), chordDur / 1000 - 0.05, time, 0.75);
        });
      });
      melody.forEach(ev => {
        const at = startOffset + ev.beatStart * beatMs;
        const dur = Math.max(0.05, ev.beats * beatMs / 1000 - 0.02);
        soundAt(at, time => { notifyNote(opts, -1, null, ev.name, time); trigger(leadInst, ev.name, dur, time, 0.8); });
      });
      return endMs + 50;
    }, opts);
  }

  // ── What a key sounds like ───────────────────────────────────────────────
  // Its scale up an octave over the home chord, then a short run of its
  // chords that shows what makes it what it is. opts: { tonicPc, scale:
  // semitones from the tonic, chords: [chord objects], tempo, onNote,
  // onChordStart, onDone }.
  async function playKey(opts) {
    opts = opts || {};
    await start();
    beginPlayback();
    const tempo = clamp(opts.tempo || 96, 50, 160);
    const beatMs = 60000 / tempo;
    const scale = (opts.scale || [0, 2, 4, 5, 7, 9, 11]).slice();
    const tonic = 60 + (((opts.tonicPc || 0) % 12) + 12) % 12 - ((opts.tonicPc || 0) % 12 > 7 ? 12 : 0);
    const chords = opts.chords || [];
    const notes = scale.map(iv => tonic + iv).concat([tonic + 12]);
    const noteMs = beatMs / 2;
    // The home chord quietly under the scale.
    if (chords[0]) {
      const home = voiceChord(chords[0], 'smart', null);
      soundAt(0, time => trigger(chordInst, home, notes.length * noteMs / 1000 + 0.4, time, 0.28));
      soundAt(0, time => trigger(bassInst, rootName(chords[0], 2), notes.length * noteMs / 1000 + 0.2, time, 0.55));
    }
    notes.forEach((m, i) => {
      soundAt(i * noteMs, time => {
        notifyNote(opts, -1, null, midiName(m), time);
        trigger(chordInst, midiName(m), i === notes.length - 1 ? 1.2 : noteMs / 1000 + 0.15, time, i === 0 || i === notes.length - 1 ? 0.7 : 0.58);
      });
    });
    let t = notes.length * noteMs + beatMs * 1.5;
    let prevRaw = null;
    const chordMs = beatMs * 2;
    chords.forEach((ch, i) => {
      const raw = rawVoicing(ch, 'smart', prevRaw);
      const voicing = voiceChord(ch, 'smart', prevRaw);
      prevRaw = raw;
      const at = t;
      const last = i === chords.length - 1;
      uiAt(at, () => { if (opts.onChordStart) opts.onChordStart(i, ch); });
      const ring = last ? 2.4 : chordMs / 1000 + 0.1;
      const spread = currentInstrument === 'guitar' ? 18 : 6;
      voicing.forEach((n, j) => soundAt(at + j * spread, time => {
        notifyNote(opts, i, ch, n, time);
        trigger(chordInst, n, ring, time, humanVelocity(last ? 0.7 : 0.62, i * 17 + j, 0.08));
      }));
      soundAt(at, time => trigger(bassInst, rootName(ch, 2), ring, time, 0.7));
      t += last ? chordMs * 1.5 : chordMs;
    });
    uiAt(t + 400, () => { stopFlag = true; if (opts.onDone) opts.onDone(); });
  }

  // ── One chord or note, for clicks and hovers ─────────────────────────────
  async function previewChord(chord, voicingMode, opts) {
    await start();
    if (!chordInst) return;
    opts = opts || {};
    stopPreview();
    const token = previewToken;
    const pc = newClock(20);
    if (stopFlag) openGate(pc.t0);
    const voicing = voiceChord(chord, voicingMode || 'smart');
    const style = opts.style || 'strum';
    const washed = opts.focusStyle === 'shoegaze' || bandOptions.texture === 'wash' || bandOptions.texture === 'fuzz';
    const dur = washed ? 1.6 : 1.2;
    const top = voicing.slice(-Math.min(4, voicing.length));
    const at = (ms, fn) => previewTimers.push(setTimeout(() => { if (token === previewToken) fn(pc.t0 + ms / 1000); }, Math.max(0, pc.wall0 + ms - AHEAD_MS - perfNow())));
    const hit = (notes, ms, noteDur, vel) => at(ms, time => {
      [].concat(notes).forEach(n => {
        if (opts.onNote) previewTimers.push(setTimeout(() => { if (token === previewToken) { try { opts.onNote(-1, chord, n); } catch (e) {} } }, Math.max(0, (time - nowS()) * 1000)));
      });
      trigger(chordInst, notes, noteDur, time, vel == null ? 0.7 : vel);
    });
    const strum = (notes, ms, spread, noteDur, vel, up) => (up ? notes.slice().reverse() : notes)
      .forEach((n, j) => hit(n, ms + j * spread + humanOffset(4, j + 73), noteDur, humanVelocity(vel, j + 89, 0.08)));
    if (style === 'arpeggio') {
      const seq = [0, 2, 4, 1, 3, 5, 4, 2];
      const stepMs = washed ? 115 : 90;
      seq.forEach((noteIdx, j) => hit(voicing[noteIdx % voicing.length], j * stepMs, dur * 0.5, humanVelocity(0.7, j + 3, 0.1)));
    } else if (style === 'strum') {
      strum(voicing, 0, currentInstrument === 'guitar' ? 18 : 12, dur, 0.74, false);
    } else {
      hit(voicing, 0, dur, 0.72);
    }
  }

  async function previewNote(noteName) {
    await start();
    if (!chordInst) return;
    if (stopFlag) openGate(nowS() + 0.01);
    trigger(chordInst, noteName, 0.8, nowS() + 0.01, 0.72);
  }

  global.Audio = {
    start, setInstrument, setBandOptions, playProgression, playDrums, playBacking, playWithMelody, playSong, playKey,
    previewChord, previewNote, stop, voiceChord, LEAD_MS,
  };
})(typeof window !== 'undefined' ? window : globalThis);
