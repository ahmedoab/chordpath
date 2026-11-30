/* ChordPath — daw/samples.js
 * Recorded instruments: a grand piano, an acoustic guitar and an electric
 * bass. A note every few semitones is bundled in vendor/samples (see the
 * README there for where they come from); the notes between are the nearest
 * recording played a little faster or slower.
 *
 * They are fetched and decoded once, as soon as the page loads. Until they
 * are ready, and wherever they cannot be loaded (a page opened straight from
 * the disk, the tests in Node), the players fall back to their synthesised
 * voices, so nothing ever waits on them for long.
 */
(function (global) {
  'use strict';

  const SETS = {
    piano: {
      dir: 'vendor/samples/piano/',
      notes: ['A1', 'C2', 'Ds2', 'Fs2', 'A2', 'C3', 'Ds3', 'Fs3', 'A3', 'C4', 'Ds4', 'Fs4', 'A4', 'C5', 'Ds5', 'Fs5', 'A5', 'C6', 'Ds6', 'Fs6', 'A6', 'C7'],
    },
    guitar: {
      dir: 'vendor/samples/guitar/',
      notes: ['E2', 'G2', 'As2', 'Cs3', 'E3', 'G3', 'As3', 'Cs4', 'E4', 'G4', 'As4', 'Cs5', 'D5'],
    },
    bass: {
      dir: 'vendor/samples/bass/',
      notes: ['E1', 'G1', 'As1', 'Cs2', 'E2', 'G2', 'As2', 'Cs3', 'E3'],
    },
  };

  const PCS = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
  // 'Ds4' → 63 (s for sharp, as the files are named).
  function midiOf(name) {
    const m = /^([A-G])(s?)(-?\d)$/.exec(name);
    return m ? PCS[m[1]] + (m[2] ? 1 : 0) + (parseInt(m[3], 10) + 1) * 12 : null;
  }
  // 'Ds4' → 'D#4', the way Tone.js names notes.
  function toneName(name) { return name.replace('s', '#'); }

  const buffers = {};          // set → [{ midi, name, buffer }], low to high
  let loading = null;

  // Fetch and decode every set. Resolves when all have been tried; a set
  // that fails simply stays unavailable.
  function load() {
    if (loading) return loading;
    const canFetch = typeof global.fetch === 'function' && (global.OfflineAudioContext || global.webkitOfflineAudioContext) &&
      global.location && /^(app|https?):$/.test(global.location.protocol);
    if (!canFetch) { loading = Promise.resolve(false); return loading; }
    const Offline = global.OfflineAudioContext || global.webkitOfflineAudioContext;
    const decoder = new Offline(1, 1, 44100);
    loading = Promise.all(Object.entries(SETS).map(async ([set, def]) => {
      try {
        const list = await Promise.all(def.notes.map(async name => {
          const res = await global.fetch(def.dir + name + '.mp3');
          if (!res.ok) throw new Error(name + ': ' + res.status);
          const data = await res.arrayBuffer();
          const buffer = await decoder.decodeAudioData(data);
          return { midi: midiOf(name), name, buffer: trimStart(buffer) };
        }));
        buffers[set] = list.sort((a, b) => a.midi - b.midi);
      } catch (e) {
        delete buffers[set];
      }
    })).then(() => Object.keys(buffers).length > 0);
    return loading;
  }

  // The recordings start with a few milliseconds of near-silence before the
  // attack; a note should sound the moment it is played, so that is cut
  // away, keeping a millisecond before the sound begins (a hundredth of its peak).
  function trimStart(buffer) {
    const data = buffer.getChannelData(0);
    const look = Math.min(data.length, Math.floor(buffer.sampleRate * 0.3));
    let peak = 0;
    for (let k = 0; k < look; k++) peak = Math.max(peak, Math.abs(data[k]));
    const threshold = Math.max(0.0008, peak * 0.01);
    let i = 0;
    const limit = Math.min(data.length, Math.floor(buffer.sampleRate * 0.08));
    while (i < limit && Math.abs(data[i]) < threshold) i++;
    const lead = Math.max(0, i - Math.floor(buffer.sampleRate * 0.001));
    if (lead < 16) return buffer;
    const Ctx = global.OfflineAudioContext || global.webkitOfflineAudioContext;
    const out = new Ctx(buffer.numberOfChannels, 1, buffer.sampleRate).createBuffer(buffer.numberOfChannels, buffer.length - lead, buffer.sampleRate);
    for (let c = 0; c < buffer.numberOfChannels; c++) out.copyToChannel(buffer.getChannelData(c).subarray(lead), c);
    return out;
  }

  function ready(set) { return !!(buffers[set] && buffers[set].length); }

  // The recording to play for a note, and how fast to play it.
  function pick(set, midi) {
    const list = buffers[set];
    if (!list || !list.length) return null;
    let best = list[0];
    for (const s of list) if (Math.abs(s.midi - midi) < Math.abs(best.midi - midi)) best = s;
    return { buffer: best.buffer, rate: Math.pow(2, (midi - best.midi) / 12) };
  }

  // { 'D#4': AudioBuffer, ... } for a Tone.Sampler.
  function urls(set) {
    const list = buffers[set];
    if (!list) return null;
    const out = {};
    list.forEach(s => { out[toneName(s.name)] = s.buffer; });
    return out;
  }

  global.Samples = { SETS, load, ready, pick, urls, midiOf };

  // Start loading straight away; the first Play should not have to wait.
  if (global.document) setTimeout(() => { load(); }, 0);
})(typeof window !== 'undefined' ? window : globalThis);
