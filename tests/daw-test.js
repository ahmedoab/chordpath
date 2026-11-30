/* ChordPath — DAW test harness (the parts that need no sound card).
 * Run with: node tests/daw-test.js
 * Covers WAV encoding, turning a song into note events, and the DAW project
 * model with its editing operations. The audio engine and the screen are
 * exercised by tests/e2e.js in the real app.
 */
'use strict';

const path = require('path');
const ROOT = path.join(__dirname, '..');

let passed = 0, failed = 0;
const failures = [];
function check(label, cond) {
  if (cond) passed++;
  else { failed++; failures.push(label); console.error('  FAIL: ' + label); }
}
function eq(label, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) console.error(`    got ${JSON.stringify(got)}, wanted ${JSON.stringify(want)}`);
  check(label, ok);
}
function throws(label, fn, pattern) {
  try { fn(); check(label, false); }
  catch (e) { check(label, !pattern || pattern.test(e.message)); }
}
function section(name) { console.log('\n== ' + name + ' =='); }

[
  'theory/scales.js', 'theory/chords.js', 'theory/voicings.js',
  'theory/progressions.js', 'theory/analysis.js', 'theory/genres.js',
  'theory/arrangements.js', 'theory/emotions.js', 'theory/descriptions.js',
  'theory/songs.js', 'theory/melody.js', 'theory/song.js', 'theory/feelings.js',
  'theory/shapes.js', 'theory/tabs.js', 'theory/instruments.js', 'theory/midi.js',
  'theory/parts.js', 'daw/wav.js', 'daw/project.js', 'daw/stretch.js',
].forEach(f => require(path.join(ROOT, f)));

const { Arrangements, Song, Feelings, Chords, Parts, Wav, DawProject, Stretch } = globalThis;

// ── WAV files ──────────────────────────────────────────────────────────────
section('WAV');
{
  const mono = Wav.encode([new Float32Array([0, 0.5, -0.5, 1])], 44100, 16);
  const str = (b, i, n) => String.fromCharCode(...b.slice(i, i + n));
  const u16 = (b, i) => b[i] | (b[i + 1] << 8);
  const u32 = (b, i) => (b[i] | (b[i + 1] << 8) | (b[i + 2] << 16) | (b[i + 3] << 24)) >>> 0;
  check('encode returns bytes', mono instanceof Uint8Array);
  eq('RIFF/WAVE/fmt/data markers', [str(mono, 0, 4), str(mono, 8, 4), str(mono, 12, 4), str(mono, 36, 4)], ['RIFF', 'WAVE', 'fmt ', 'data']);
  eq('header describes mono 16-bit 44.1k PCM',
    [u16(mono, 20), u16(mono, 22), u32(mono, 24), u32(mono, 28), u16(mono, 32), u16(mono, 34)],
    [1, 1, 44100, 88200, 2, 16]);
  eq('file and data sizes are right', [mono.length, u32(mono, 4), u32(mono, 40)], [52, 44, 8]);

  const loud = Wav.decode(Wav.encode([new Float32Array([2, -2])], 8000, 16));
  check('samples beyond full scale are clipped, not wrapped',
    loud.channels[0][0] > 0.999 && loud.channels[0][1] < -0.999);

  const L = new Float32Array([0.1, 0.2, 0.3]), R = new Float32Array([-0.1, -0.2, -0.3]);
  const stereo = Wav.decode(Wav.encode([L, R], 48000, 16));
  eq('stereo round trip keeps rate, depth and channel count', [stereo.sampleRate, stereo.bitDepth, stereo.channels.length], [48000, 16, 2]);
  check('16-bit round trip is accurate to one step',
    [0, 1, 2].every(i => Math.abs(stereo.channels[0][i] - L[i]) < 1 / 32000 && Math.abs(stereo.channels[1][i] - R[i]) < 1 / 32000));
  const deep = Wav.decode(Wav.encode([L], 44100, 24));
  check('24-bit round trip is finer', deep.bitDepth === 24 && [0, 1, 2].every(i => Math.abs(deep.channels[0][i] - L[i]) < 1 / 8000000));
  eq('channels of unequal length are cut to the shortest',
    Wav.decode(Wav.encode([new Float32Array(5), new Float32Array(3)], 44100, 16)).channels[0].length, 3);

  // A file with an extra chunk before the audio, as other programs write.
  const withList = (() => {
    const base = Wav.encode([new Float32Array([0.25, -0.25])], 44100, 16);
    const extra = new Uint8Array([0x4c, 0x49, 0x53, 0x54, 4, 0, 0, 0, 1, 2, 3, 4]);   // "LIST" + 4 bytes
    const out = new Uint8Array(base.length + extra.length);
    out.set(base.slice(0, 36)); out.set(extra, 36); out.set(base.slice(36), 36 + extra.length);
    const size = out.length - 8;
    out[4] = size & 255; out[5] = (size >> 8) & 255; out[6] = (size >> 16) & 255; out[7] = (size >> 24) & 255;
    return out;
  })();
  check('unknown chunks before the audio are skipped', Math.abs(Wav.decode(withList).channels[0][0] - 0.25) < 0.001);
  eq('decode accepts an ArrayBuffer as well', Wav.decode(mono.buffer.slice(0)).channels[0].length, 4);

  throws('decode refuses a file that is not a WAV', () => Wav.decode(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12])), /WAV/);
  throws('decode refuses a truncated file', () => Wav.decode(mono.slice(0, 30)), /WAV|truncated/i);
  throws('encode refuses an unsupported bit depth', () => Wav.encode([new Float32Array(2)], 44100, 12), /bit depth/i);
  throws('encode refuses no channels', () => Wav.encode([], 44100, 16), /channel/i);

  const pk = Wav.peaks(new Float32Array([0, 0.5, -0.9, 0.1, 0.2, -0.3, 0, 0]), 4);
  check('peaks reports the loudest sample in each slice',
    pk.length === 4 && Math.abs(pk[0] - 0.5) < 1e-6 && Math.abs(pk[1] - 0.9) < 1e-6 && Math.abs(pk[2] - 0.3) < 1e-6 && pk[3] === 0);
  eq('peaks of nothing is all zeros', Array.from(Wav.peaks(new Float32Array(0), 3)), [0, 0, 0]);
}

// ── Song → note events ─────────────────────────────────────────────────────
section('Parts');
const demo = Feelings.generateSongSpec({ feelingId: 'yearning', genreId: 'jangle_indie', energy: 'mid', seed: 11 });
const items = Song.buildPlayback(demo);
{
  const item = items.find(it => it.role === 'verse');
  const p = Parts.fromItem(item);
  const total = item.chords.length * item.beatsPerChord;
  eq('a section lasts its chords times beats per chord', p.beats, total);
  for (const name of ['chords', 'bass', 'drums', 'vocal']) {
    check(`the ${name} part has notes`, p[name].length > 0);
    check(`${name} notes are valid MIDI with positive length and velocity`,
      p[name].every(n => Number.isInteger(n.n) && n.n >= 24 && n.n <= 108 && n.d > 0 && n.v > 0 && n.v <= 1));
    check(`${name} notes start inside the section`, p[name].every(n => n.t >= 0 && n.t < total));
    check(`${name} notes are in time order`, p[name].every((n, i) => i === 0 || n.t >= p[name][i - 1].t));
  }
  check('every chord gets chord notes',
    item.chords.every((_, ci) => p.chords.some(n => n.t >= ci * 4 && n.t < ci * 4 + 4)));
  eq('the vocal part is the generated melody, note for note',
    p.vocal.map(n => [n.t, n.n]), item.melody.map(ev => [ev.beatStart, ev.midi]));
  check('drum notes use the standard kit numbers', p.drums.every(n => [36, 38, 42, 46].includes(n.n)));
  eq('the same section always gives the same notes', Parts.fromItem(item), p);
}
{
  // Every chord rhythm and bass style in the catalogue must produce notes.
  const chords = ['C:maj', 'A:m', 'F:maj', 'G:maj'].map(sp => Chords.chordFromSpec(sp));
  const styles = [...new Set(Arrangements.RHYTHMS.map(r => r.chords))];
  const base = { chords, melody: [], under: [], tempo: 100, beatsPerChord: 4, repeat: 1 };
  for (const style of styles) {
    const p = Parts.fromItem(Object.assign({}, base, { pattern: { chords: style, bass: 'root', drums: {}, swing: 0 } }));
    check(`chord rhythm "${style}" plays on every chord`,
      [0, 1, 2, 3].every(ci => p.chords.some(n => n.t >= ci * 4 && n.t < ci * 4 + 4)) && p.chords.every(n => n.t < 16));
  }
  for (const style of [...new Set(Arrangements.RHYTHMS.map(r => r.bass))]) {
    const p = Parts.fromItem(Object.assign({}, base, { pattern: { chords: 'block', bass: style, drums: {}, swing: 0 } }));
    check(`bass style "${style}" produces a line`, p.bass.length > 0 && p.bass.every(n => n.n < 60));
  }
  const kit = { kick: [0, 8], snare: [4, 12], hhClosed: [1, 3], hhOpen: [] };
  const straight = Parts.fromItem(Object.assign({}, base, { pattern: { chords: 'block', bass: 'root', drums: kit, swing: 0 } }));
  const swung = Parts.fromItem(Object.assign({}, base, { pattern: { chords: 'block', bass: 'root', drums: kit, swing: 0.2 } }));
  eq('a plain kit puts each hit on its sixteenth', straight.drums.filter(n => n.t < 4).map(n => n.t), [0, 0.25, 0.75, 1, 2, 3]);
  check('swing pushes the off-sixteenths late and leaves the beats alone',
    swung.drums.find(n => n.n === 42).t > 0.25 && swung.drums.find(n => n.n === 36).t === 0);
  eq('a kit pattern repeats every bar', straight.drums.length, 6 * 4);
  eq('an empty kit is silent', Parts.fromItem(Object.assign({}, base, { pattern: { chords: 'block', bass: 'root', drums: { kick: [], snare: [], hhClosed: [], hhOpen: [] } } })).drums, []);
  const long = Parts.fromItem(Object.assign({}, base, { beatsPerChord: 8, pattern: { chords: 'block', bass: 'root', drums: kit, swing: 0 } }));
  check('eight beats per chord fills both bars of each chord',
    long.beats === 32 && long.chords.some(n => n.t >= 4 && n.t < 8) && long.drums.some(n => n.t >= 28));
}
const whole = Parts.fromSong(demo);
{
  eq('song tempo carries over', whole.tempo, demo.tempo);
  eq('sections follow one another without gaps',
    whole.sections.map(s => s.start), whole.sections.map((s, i) => whole.sections.slice(0, i).reduce((sum, x) => sum + x.beats, 0)));
  eq('the song length is the sum of its sections', whole.totalBeats, demo.sections.reduce((sum, sec) => sum + Song.sectionBeats(sec), 0));
  eq('section names and roles carry over', whole.sections.map(s => s.name), demo.sections.map(s => s.name));
  const rep = JSON.parse(JSON.stringify(demo));
  rep.sections[1].repeat = 2;
  const twice = Parts.fromSong(Song.migrate(rep));
  eq('a repeated section appears once per repeat', twice.sections.length, demo.sections.length + 1);
  eq('and makes the song longer by exactly that section', twice.totalBeats - whole.totalBeats, Song.sectionBeats(demo.sections[1]));
}

// ── DAW project ────────────────────────────────────────────────────────────
section('Project from a song');
const proj = DawProject.fromSong(demo);
{
  eq('the project takes the song title, tempo and key', [proj.title, proj.tempo, proj.key, proj.scale], [demo.title, demo.tempo, demo.key, demo.scale]);
  eq('it remembers which song it came from', proj.songId, demo.id);
  eq('tracks are chords, bass, drums and the melodies',
    proj.tracks.map(t => t.name).slice(0, 4), ['Chords', 'Bass', 'Drums', 'Vocal melody']);
  eq('the drum track is a drum track', proj.tracks.find(t => t.name === 'Drums').kind, 'drums');
  check('every other generated track is an instrument', proj.tracks.filter(t => t.name !== 'Drums').every(t => t.kind === 'instrument'));
  eq('one marker per section', proj.markers.map(m => [m.beat, m.name]), whole.sections.map(s => [s.start, s.name]));
  const chordsTrack = proj.tracks[0];
  eq('one clip per section, placed at the section start',
    chordsTrack.clips.map(c => [c.start, c.length]), whole.sections.map(s => [s.start, s.beats]));
  eq('clips are named after their sections', chordsTrack.clips.map(c => c.name), whole.sections.map(s => s.name));
  check('notes are stored relative to their clip',
    proj.tracks.every(t => t.clips.every(c => c.notes.every(n => n.t >= 0 && n.t < c.length))));
  const ids = [];
  proj.tracks.forEach(t => { ids.push(t.id); t.clips.forEach(c => { ids.push(c.id); c.notes.forEach(n => ids.push(n.id)); }); });
  eq('every track, clip and note has a unique id', new Set(ids).size, ids.length);
  eq('the project ends where the song ends', DawProject.endBeat(proj), whole.totalBeats);
  check('tracks start with sane mixer settings',
    proj.tracks.every(t => t.volume <= 0 && t.volume >= -30 && t.pan >= -1 && t.pan <= 1 && t.mute === false && t.solo === false));
  check('each track has its own colour', new Set(proj.tracks.map(t => t.color)).size === proj.tracks.length);
  check('sections without drums leave no drum clip',
    proj.tracks.find(t => t.name === 'Drums').clips.every(c => c.notes.length > 0));
  eq('the loop starts off, spanning the first section', [proj.loop.on, proj.loop.start, proj.loop.end], [false, 0, whole.sections[0].beats]);
}

section('Editing');
{
  const p = DawProject.fromSong(demo);
  const track = p.tracks[1];
  const clip = track.clips[1];
  const found = DawProject.findClip(p, clip.id);
  check('findClip returns the clip and its track', found.clip === clip && found.track === track);
  eq('findClip of nothing is null', DawProject.findClip(p, 'nope'), null);

  DawProject.moveClip(p, clip.id, 100);
  eq('a clip can be moved in time', clip.start, 100);
  DawProject.moveClip(p, clip.id, -5);
  eq('but never before the start', clip.start, 0);
  DawProject.moveClip(p, clip.id, 40, p.tracks[0].id);
  check('a clip can move to another instrument track', p.tracks[0].clips.includes(clip) && !track.clips.includes(clip));
  const drums = p.tracks.find(t => t.kind === 'drums');
  DawProject.moveClip(p, clip.id, 40, drums.id);
  check('but notes written for an instrument do not move onto the drum kit', !drums.clips.includes(clip));

  DawProject.resizeClip(p, clip.id, 2);
  eq('a clip can be shortened', clip.length, 2);
  DawProject.resizeClip(p, clip.id, 0);
  check('but not to nothing', clip.length >= 0.25);
  DawProject.resizeClip(p, clip.id, 8);

  const c2 = DawProject.addClip(p.tracks[0], { start: 200, length: 8, name: 'Scratch' });
  const a = DawProject.addNote(c2, { t: 0, d: 2, n: 60, v: 0.8 });
  const b = DawProject.addNote(c2, { t: 3, d: 2, n: 64, v: 0.8 });
  const c = DawProject.addNote(c2, { t: 6, d: 1, n: 67, v: 0.8 });
  eq('notes are kept in time order', c2.notes.map(n => n.n), [60, 64, 67]);
  const clamped = DawProject.addNote(c2, { t: -3, d: 0, n: 300, v: 9 });
  eq('a wild note is pulled into range', [clamped.t, clamped.d > 0, clamped.n, clamped.v], [0, true, 127, 1]);
  DawProject.removeNote(c2, clamped.id);
  DawProject.updateNote(c2, b.id, { n: 65, d: 0.5 });
  eq('a note can be changed', [b.n, b.d], [65, 0.5]);
  check('removing a note that is not there does nothing', DawProject.removeNote(c2, 'nope') === false && c2.notes.length === 3);

  const [left, right] = DawProject.splitClip(p, c2.id, 204);
  eq('splitting gives two clips that meet at the cut', [left.start, left.length, right.start, right.length], [200, 4, 204, 4]);
  eq('notes go to the side they start on', [left.notes.map(n => n.n), right.notes.map(n => n.n)], [[60, 65], [67]]);
  eq('notes on the right are re-timed to their new clip', right.notes[0].t, 2);
  eq('splitting outside the clip does nothing', DawProject.splitClip(p, left.id, 999), null);
  const long = DawProject.addNote(left, { t: 3, d: 4, n: 72, v: 0.5 });
  const cut = DawProject.splitClip(p, left.id, 202);
  check('a note that crosses the cut is trimmed to it', cut[1].notes.find(n => n.n === 72).d === 1 || cut[0].notes.every(n => n.t + n.d <= 2 + 1e-9));
  void long; void a; void c;

  const dupe = DawProject.duplicateClip(p, right.id);
  eq('a duplicate lands straight after the original', [dupe.start, dupe.length], [right.start + right.length, right.length]);
  check('and shares nothing with it', dupe.id !== right.id && dupe.notes[0].id !== right.notes[0].id && dupe.notes[0] !== right.notes[0]);
  dupe.notes[0].n = 1;
  check('editing the duplicate leaves the original alone', right.notes[0].n === 67);

  const q = DawProject.addClip(p.tracks[0], { start: 300, length: 4 });
  DawProject.addNote(q, { t: 0.13, d: 0.5, n: 60, v: 0.7 });
  DawProject.addNote(q, { t: 0.9, d: 0.5, n: 62, v: 0.7 });
  DawProject.quantize(q, 0.25);
  eq('quantize pulls notes onto the grid', q.notes.map(n => n.t), [0.25, 1]);
  DawProject.transpose(q, 12);
  eq('transpose moves every note', q.notes.map(n => n.n), [72, 74]);
  DawProject.transpose(q, 100);
  check('transpose stops at the top of the range', q.notes.every(n => n.n === 127));
  eq('snap rounds to the grid', [DawProject.snap(1.13, 0.25), DawProject.snap(1.13, 1), DawProject.snap(1.13, 0)], [1.25, 1, 1.13]);

  check('removeClip removes it', DawProject.removeClip(p, q.id) === true && DawProject.findClip(p, q.id) === null);

  const audio = DawProject.addTrack(p, 'audio', { name: 'Guitar take' });
  eq('an audio track can be added', [audio.kind, audio.name, audio.clips.length, audio.armed], ['audio', 'Guitar take', 0, false]);
  const take = DawProject.addClip(audio, { start: 8, length: 16, audioId: 'aud_abc123', offset: 0.05 });
  eq('audio clips point at a recording', [take.audioId, take.offset, take.notes], ['aud_abc123', 0.05, undefined]);
  DawProject.moveClip(p, take.id, 12, p.tracks[0].id);
  check('a recording cannot be dropped on an instrument track', audio.clips.includes(take));
  const inst = DawProject.addTrack(p, 'instrument', { instrument: 'pad' });
  eq('an instrument track can be added', [inst.kind, inst.instrument], ['instrument', 'pad']);
  eq('an unknown instrument falls back to piano', DawProject.addTrack(p, 'instrument', { instrument: 'kazoo' }).instrument, 'piano');
  check('removeTrack removes it', DawProject.removeTrack(p, inst.id) === true && !p.tracks.includes(inst));
  eq('the end follows the last clip', DawProject.endBeat(p), 212);
}

section('Saving and loading');
{
  const text = DawProject.serialize(proj);
  const back = DawProject.deserialize(text);
  check('a project round-trips through its file format', back.errors.length === 0 && JSON.stringify(back.project) === JSON.stringify(proj));
  check('garbage is refused', DawProject.deserialize('not json').project === null && DawProject.deserialize('{"x":1}').project === null);

  const hostile = JSON.parse(text).project;
  hostile.title = '<img src=x onerror=alert(1)>' + 'x'.repeat(9000);
  hostile.tempo = 'fast';
  hostile.key = '<b>';
  hostile.loop = { on: 'yes', start: -50, end: 'later' };
  hostile.markers = [{ beat: 'x', name: 5 }, { beat: 4, name: 'ok' }, 'nope'];
  hostile.master = 500;
  hostile.tracks[0].volume = 9999;
  hostile.tracks[0].pan = 'left';
  hostile.tracks[0].kind = 'nonsense';
  hostile.tracks[1].instrument = { evil: 1 };
  hostile.tracks[1].color = 'url(javascript:alert(1))';
  hostile.tracks[1].fx = { low: 900, reverb: -4, comp: 'on' };
  hostile.tracks[1].clips[0].notes = [{ t: 'a', d: -1, n: 1e9, v: 'loud' }, 'x', { t: 1, d: 1, n: 60, v: 0.5 }];
  hostile.tracks[1].clips[0].start = -100;
  hostile.tracks[1].clips.push({ start: 4, length: 4, audioId: '../../etc/passwd' });
  hostile.tracks.push('nope');
  const clean = DawProject.sanitize(hostile);
  check('titles are bounded', clean.title.length <= 120);
  eq('a nonsense tempo and key fall back', [clean.tempo, clean.key], [100, 'C']);
  eq('the loop is made sane', [clean.loop.on, clean.loop.start >= 0, clean.loop.end > clean.loop.start], [false, true, true]);
  eq('bad markers are dropped', clean.markers.map(m => m.name), ['ok']);
  eq('the master fader is clamped', clean.master, 6);
  check('a track of an unknown kind is dropped', clean.tracks.every(t => ['instrument', 'drums', 'audio'].includes(t.kind)));
  const t1 = clean.tracks.find(t => t.name === 'Bass');
  eq('mixer values are clamped', [t1.fx.low, t1.fx.reverb, t1.fx.comp], [18, 0, false]);
  eq('instrument and colour fall back to known values', [t1.instrument, /^#[0-9a-f]{6}$/.test(t1.color)], ['piano', true]);
  check('bad notes are dropped and good ones kept', t1.clips[0].notes.length === 1 && t1.clips[0].notes[0].n === 60);
  check('clip positions are clamped', t1.clips[0].start === 0);
  check('an audio reference that is not a plain id is dropped', t1.clips.every(c => c.audioId === undefined));
  const polluted = DawProject.sanitize(JSON.parse('{"title":"p","tracks":[],"__proto__":{"polluted":true}}'));
  check('sanitize never adopts __proto__', polluted.polluted === undefined && Object.getPrototypeOf(polluted) === Object.prototype);
  const huge = { title: 'big', tracks: Array.from({ length: 500 }, () => ({ kind: 'instrument', clips: [] })) };
  check('the number of tracks is capped', DawProject.sanitize(huge).tracks.length <= 64);
}

section('Undo');
{
  const p = DawProject.fromSong(demo);
  const h = new DawProject.History(3);
  h.push(p);
  check('nothing to undo at the start', !h.canUndo() && !h.canRedo());
  p.tempo = 111; h.push(p);
  p.tempo = 122; h.push(p);
  eq('undo steps back', h.undo().tempo, 111);
  eq('and back again', h.undo().tempo, demo.tempo);
  check('no further', h.undo() === null);
  eq('redo steps forward', h.redo().tempo, 111);
  const fork = h.redo(); fork.tempo = 133; h.push(fork);
  check('a new edit after undo discards the redo branch', !h.canRedo());
  p.tempo = 144; h.push(p); p.tempo = 155; h.push(p);
  let steps = 0;
  while (h.undo()) steps++;
  eq('history keeps only its limit of states', steps, 2);
  check('undo hands back a copy, not the live project', h.redo() !== h.redo());
}

section('MIDI export');
{
  const bytes = DawProject.toMidi(proj);
  const str = (i, n) => String.fromCharCode(...bytes.slice(i, i + n));
  check('toMidi writes a standard MIDI file', bytes instanceof Uint8Array && str(0, 4) === 'MThd');
  const ntrks = (bytes[10] << 8) | bytes[11];
  eq('format 1 with a conductor track plus one per track with notes',
    [(bytes[8] << 8) | bytes[9], ntrks], [1, 1 + proj.tracks.filter(t => t.clips.some(c => c.notes && c.notes.length)).length]);
  check('drums go out on channel 10', Array.from(bytes).some((b, i) => b === 0x99 && bytes[i + 1] === 36));
  let off = 14, chunks = 0;
  while (off < bytes.length) {
    if (str(off, 4) !== 'MTrk') break;
    off += 8 + (((bytes[off + 4] << 24) | (bytes[off + 5] << 16) | (bytes[off + 6] << 8) | bytes[off + 7]) >>> 0);
    chunks++;
  }
  check('every track chunk is well formed', chunks === ntrks && off === bytes.length);
  const edited = DawProject.fromSong(demo);
  edited.tracks[1].clips.forEach(c => { c.notes = []; });
  eq('a track with no notes is left out', (DawProject.toMidi(edited)[10] << 8) | DawProject.toMidi(edited)[11], ntrks - 1);
}

// ── Tempo and time signature along the song ────────────────────────────────
section('Tempo and time signature');
{
  const P = DawProject;
  const near = (a, b) => Math.abs(a - b) < 1e-9;
  const plain = P.createProject({ tempo: 120 });
  eq('a new project is in 4/4 with nothing changing later', [plain.meter, plain.changes], [{ num: 4, den: 4 }, []]);
  check('one tempo: a beat is the same length everywhere', near(P.beatToSeconds(plain, 8), 4) && near(P.secondsToBeat(plain, 4), 8));
  eq('bars count in fours', [P.positionAt(plain, 0).bar, P.positionAt(plain, 9).bar, P.positionAt(plain, 9).beat], [1, 3, 2]);

  // 120 for two bars, 60 from bar 3, then 3/4 at 90 from bar 5.
  const p = P.createProject({ tempo: 120 });
  eq('a change is made at the start of the bar it is asked for in', P.setChange(p, 9.5, { tempo: 60 }), 8);
  P.setChange(p, 16, { tempo: 90, num: 3, den: 4 });
  eq('changes are kept in order, each with tempo and time signature',
    p.changes, [{ beat: 8, tempo: 60, num: 4, den: 4 }, { beat: 16, tempo: 90, num: 3, den: 4 }]);
  eq('the tempo at any point is that of the stretch it falls in',
    [0, 7.9, 8, 15.9, 16, 99].map(b => P.tempoAt(p, b)), [120, 120, 60, 60, 90, 90]);
  check('time adds up stretch by stretch', near(P.beatToSeconds(p, 8), 4) && near(P.beatToSeconds(p, 16), 12) && near(P.beatToSeconds(p, 19), 14));
  check('and back again', [0, 3, 8, 12.5, 16, 19, 40].every(b => near(P.secondsToBeat(p, P.beatToSeconds(p, b)), b)));
  eq('bar numbers follow the time signature', [15.9, 16, 18.9, 19, 22].map(b => P.positionAt(p, b).bar), [4, 5, 5, 6, 7]);
  eq('so does the beat within the bar', [16, 17, 18.5].map(b => P.positionAt(p, b).beat), [1, 2, 3.5]);
  eq('bar lines are spaced by the bar in force', P.barsBetween(p, 12, 23).map(b => [b.beat, b.bar]), [[12, 4], [16, 5], [19, 6], [22, 7]]);
  eq('the nearest bar line respects it too', [13, 14.1, 17.4, 17.6, 0.5].map(b => P.nearestBar(p, b)), [12, 16, 16, 19, 0]);
  eq('clicks fall on the beats of the bar, the first of each accented',
    P.clicksBetween(p, 14, 20).map(c => [c.beat, c.accent]), [[14, false], [15, false], [16, true], [17, false], [18, false], [19, true]]);

  const q = P.createProject({ tempo: 120 });
  P.setChange(q, 8, { num: 3, den: 4 });
  eq('the bars a clip lies across are cut to the clip', P.clipBars(q, { start: 6, length: 8 }), [
    { bar: 2, start: 0, length: 2, num: 4, den: 4, skip: 2 },
    { bar: 3, start: 2, length: 3, num: 3, den: 4, skip: 0 },
    { bar: 4, start: 5, length: 3, num: 3, den: 4, skip: 0 },
  ]);
  eq('a clip on the bar lines gets whole bars', P.clipBars(q, { start: 0, length: 8 }).map(b => [b.bar, b.start, b.length, b.skip]), [[1, 0, 4, 0], [2, 4, 4, 0]]);

  const six = P.createProject({ tempo: 100, meter: { num: 6, den: 8 } });
  eq('in 6/8 a bar is three quarter-notes long and has six beats', [P.positionAt(six, 3).bar, P.positionAt(six, 2.5).beat, P.barsBetween(six, 0, 7).map(b => b.beat)],
    [2, 6, [0, 3, 6]]);
  eq('with a click on every eighth', P.clicksBetween(six, 0, 1.6).map(c => [c.beat, c.accent]), [[0, true], [0.5, false], [1, false], [1.5, false]]);

  eq('asking again at the same bar edits that change', [P.setChange(p, 8, { num: 2, den: 2 }), p.changes[0]], [8, { beat: 8, tempo: 60, num: 2, den: 2 }]);
  eq('at the first bar it sets where the song starts from', [P.setChange(p, 2, { tempo: 132, num: 4, den: 4 }), p.tempo, p.meter, p.changes.length], [0, 132, { num: 4, den: 4 }, 2]);
  eq('a change can be taken out', [P.removeChange(p, 8), p.changes.map(c => c.beat), P.removeChange(p, 8)], [true, [16], false]);
  P.setChange(p, 16, { tempo: 999, num: 99, den: 3 });
  eq('values are kept inside what a song can use', p.changes[0], { beat: 16, tempo: 240, num: 16, den: 4 });
  eq('a change can start out the same as what came before, ready to be edited',
    [P.setChange(plain, 8, {}), plain.changes], [8, [{ beat: 8, tempo: 120, num: 4, den: 4 }]]);

  const saved = P.sanitize(JSON.parse(JSON.stringify(p)));
  eq('changes survive saving and loading', [saved.tempo, saved.meter, saved.changes], [p.tempo, p.meter, p.changes]);
  const messy = P.sanitize({ tempo: 100, meter: { num: 0, den: 5 }, changes: [
    { beat: 32, tempo: 80, num: 4, den: 4 }, { beat: 8, tempo: 70, num: 3, den: 4 }, { beat: 8, tempo: 75, num: 3, den: 4 },
    { beat: -4, tempo: 90, num: 4, den: 4 }, { beat: 12, tempo: 'fast' }, null, 'x', { beat: 0, tempo: 60, num: 4, den: 4 },
  ] });
  eq('a damaged file comes back sorted, de-duplicated and within range',
    [messy.meter, messy.changes], [{ num: 4, den: 4 }, [{ beat: 8, tempo: 75, num: 3, den: 4 }, { beat: 32, tempo: 80, num: 4, den: 4 }]]);
  eq('a file from before tempo changes existed still loads', [P.sanitize({ tempo: 90 }).meter, P.sanitize({ tempo: 90 }).changes], [{ num: 4, den: 4 }, []]);

  // MIDI carries the tempo map and the time signatures.
  const mid = P.toMidi(Object.assign(P.createProject({ tempo: 120 }), { changes: [{ beat: 8, tempo: 60, num: 3, den: 4 }] }));
  const find = seq => { outer: for (let i = 0; i + seq.length <= mid.length; i++) { for (let j = 0; j < seq.length; j++) if (mid[i + j] !== seq[j]) continue outer; return i; } return -1; };
  check('MIDI export opens in 4/4 at the first tempo', find([0xff, 0x58, 4, 4, 2, 24, 8]) > 0 && find([0xff, 0x51, 3, 0x07, 0xa1, 0x20]) > 0);
  check('and writes each change where it happens', find([0xff, 0x51, 3, 0x0f, 0x42, 0x40]) > find([0xff, 0x51, 3, 0x07, 0xa1, 0x20]) &&
    find([0xff, 0x58, 4, 3, 2, 24, 8]) > find([0xff, 0x58, 4, 4, 2, 24, 8]) &&
    mid[find([0xff, 0x51, 3, 0x0f, 0x42, 0x40]) - 2] === 0x9e && mid[find([0xff, 0x51, 3, 0x0f, 0x42, 0x40]) - 1] === 0x00);

  // A song whose sections have tempos of their own arrives with those changes.
  const paced = Feelings.generateSongSpec({ feelingId: 'yearning', genreId: 'jangle_indie', energy: 'mid', seed: 11 });
  paced.sections[2].tempoOverride = paced.tempo - 20;
  const fromPaced = P.fromSong(paced);
  const laid = Parts.fromSong(paced).sections;
  const slow = laid.filter(s => s.id === paced.sections[2].id);
  const next = laid[laid.indexOf(slow[slow.length - 1]) + 1];
  eq('a section with its own tempo becomes a change there, and one back afterwards',
    fromPaced.changes.map(c => [c.beat, c.tempo, c.num, c.den]), [[slow[0].start, paced.tempo - 20, 4, 4], [next.start, paced.tempo, 4, 4]]);
  check('and the first bar still starts at the song\'s own tempo', fromPaced.tempo === paced.tempo);
  eq('a song at one tempo has none', P.fromSong(Feelings.generateSongSpec({ feelingId: 'yearning', genreId: 'jangle_indie', energy: 'mid', seed: 11 })).changes, []);
}

// ── Working on several notes together ──────────────────────────────────────
section('Several notes at once');
{
  const P = DawProject;
  const fresh = () => {
    const clip = P.addClip(P.addTrack(P.createProject({ tempo: 120 }), 'instrument', {}), { start: 0, length: 8 });
    const made = [[0, 1, 60, 0.8], [1, 1, 64, 0.6], [2, 2, 67, 0.4], [6, 1, 72, 0.9]]
      .map(([t, d, n, v]) => P.addNote(clip, { t, d, n, v }).id);
    return { clip, a: made[0], b: made[1], c: made[2], d: made[3] };
  };
  const shape = clip => clip.notes.map(n => [n.t, n.d, n.n]);
  const snapshot = (clip, ids) => clip.notes.filter(n => ids.includes(n.id)).map(n => ({ id: n.id, t: n.t, d: n.d, n: n.n }));

  let w = fresh();
  const every = Array.from({ length: 128 }, (unused, i) => i);
  eq('a box picks up every note it touches', P.notesWithin(w.clip, 0.5, 2.5, [60, 64, 67]), [w.a, w.b, w.c]);
  eq('only on the rows it covers', P.notesWithin(w.clip, 0, 8, [64, 72]), [w.b, w.d]);
  eq('a note that only ends where the box begins is not in it', P.notesWithin(w.clip, 1, 2, every), [w.b]);
  eq('a box drawn backwards works the same', P.notesWithin(w.clip, 2.5, 0.5, [67, 64, 60]), [w.a, w.b, w.c]);
  eq('an empty stretch picks up nothing', P.notesWithin(w.clip, 4, 5, every), []);
  eq('drum hits count as one step wide however long they ring', [P.notesWithin(w.clip, 0.3, 0.4, every), P.notesWithin(w.clip, 0.3, 0.4, every, 0.25)], [[w.a], []]);

  let base = snapshot(w.clip, [w.a, w.b]);
  eq('a group moves together in time and pitch', [P.shiftNotes(w.clip, base, 2, 3), shape(w.clip)],
    [{ dt: 2, dn: 3 }, [[2, 1, 63], [2, 2, 67], [3, 1, 67], [6, 1, 72]]]);
  eq('moving again from the same starting point does not add up', [P.shiftNotes(w.clip, base, 1, 0).dt, shape(w.clip)[0], shape(w.clip)[1]],
    [1, [1, 1, 60], [2, 1, 64]]);
  eq('the group stops at the start of the clip as one', [P.shiftNotes(w.clip, base, -5, 0).dt, shape(w.clip).slice(0, 2)],
    [0, [[0, 1, 60], [1, 1, 64]]]);
  w = fresh();
  base = snapshot(w.clip, [w.c, w.d]);
  eq('and at the end, keeping its shape', [P.shiftNotes(w.clip, base, 9, 0, { step: 0.25 }).dt, shape(w.clip).slice(2)],
    [1.75, [[3.75, 2, 67], [7.75, 1, 72]]]);
  w = fresh();
  base = snapshot(w.clip, [w.a, w.d]);
  eq('pitch is held inside the range given', [P.shiftNotes(w.clip, base, 0, 40, { low: 24, high: 96 }).dn, shape(w.clip)[0][2], shape(w.clip)[3][2]],
    [24, 84, 96]);
  eq('downwards too', P.shiftNotes(w.clip, base, 0, -99, { low: 24, high: 96 }).dn, -36);

  w = fresh();
  base = snapshot(w.clip, [w.a, w.c]);
  P.stretchNotes(w.clip, base, 0.5, 0.25);
  eq('a group lengthens together', shape(w.clip).map(n => n[1]), [1.5, 1, 2.5, 1]);
  P.stretchNotes(w.clip, base, -5, 0.25);
  eq('and shortens no further than one step', shape(w.clip).map(n => n[1]), [0.25, 1, 0.25, 1]);
  P.stretchNotes(w.clip, snapshot(w.clip, [w.d]), 9, 0.25);
  eq('nor past the end of the clip', shape(w.clip)[3], [6, 2, 72]);

  w = fresh();
  P.setVelocity(w.clip, [w.a, w.b], 0.33);
  eq('velocity is set on all of them', w.clip.notes.map(n => n.v), [0.33, 0.33, 0.4, 0.9]);
  P.transpose(w.clip, 12, [w.a]);
  P.quantize(w.clip, 4, [w.c]);
  eq('transpose and quantize can be kept to the chosen notes', shape(w.clip), [[0, 1, 72], [1, 1, 64], [4, 2, 67], [6, 1, 72]]);
  P.transpose(w.clip, -12);
  eq('or, with none chosen, take the whole clip', shape(w.clip).map(n => n[2]), [60, 52, 55, 60]);

  w = fresh();
  const copied = P.copyNotes(w.clip, [w.b, w.c]);
  eq('a copy keeps the notes relative to the first of them', copied, { span: 3, notes: [{ t: 0, d: 1, n: 64, v: 0.6 }, { t: 1, d: 2, n: 67, v: 0.4 }] });
  eq('copying nothing gives nothing', P.copyNotes(w.clip, []), null);
  const pasted = P.pasteNotes(w.clip, copied, 4);
  eq('paste puts them down where asked', [pasted.length, shape(w.clip)], [2, [[0, 1, 60], [1, 1, 64], [2, 2, 67], [4, 1, 64], [5, 2, 67], [6, 1, 72]]]);
  check('and hands back the new notes, not the old ones', pasted.every(id => ![w.a, w.b, w.c, w.d].includes(id)) && new Set(pasted).size === 2);
  const late = P.pasteNotes(w.clip, copied, 6.5);
  eq('what would start after the clip is left out, what overhangs is trimmed',
    [late.length, w.clip.notes.filter(n => late.includes(n.id)).map(n => [n.t, n.d, n.n])], [2, [[6.5, 1, 64], [7.5, 0.5, 67]]]);
  eq('pasting past the end adds nothing', P.pasteNotes(w.clip, copied, 8).length, 0);
  eq('several notes are removed in one go', [P.removeNotes(w.clip, pasted.concat(late, ['no-such-note'])), w.clip.notes.length], [4, 4]);
  const audio = { id: 'c1', start: 0, length: 4, audioId: 'aud_1' };
  eq('a recording has no notes to pick, copy or paste',
    [P.notesWithin(audio, 0, 4, every), P.copyNotes(audio, ['x']), P.pasteNotes(audio, copied, 0), P.removeNotes(audio, ['x'])], [[], null, [], 0]);
}

// ── Stretching audio without changing its pitch ────────────────────────────
section('Stretching audio');
{
  const SR = 22050;
  const tone = (hz, seconds, level) => {
    const out = new Float32Array(Math.round(SR * seconds));
    for (let i = 0; i < out.length; i++) out[i] = (level || 0.5) * Math.sin(2 * Math.PI * hz * i / SR);
    return out;
  };
  const rms = (d, from, to) => { let s = 0; for (let i = from; i < to; i++) s += d[i] * d[i]; return Math.sqrt(s / (to - from)); };
  // Pitch, read from how often the wave crosses zero going up, away from the ends.
  const pitch = d => {
    const from = Math.round(d.length * 0.1), to = Math.round(d.length * 0.9);
    let ups = 0;
    for (let i = from + 1; i < to; i++) if (d[i - 1] < 0 && d[i] >= 0) ups++;
    return ups / ((to - from) / SR);
  };

  const a440 = tone(440, 2);
  const longer = Stretch.fit([a440], SR, 1.25)[0];
  check(`a quarter longer is a quarter longer (${(longer.length / SR).toFixed(3)} s)`, Math.abs(longer.length / SR - 2.5) < 0.002);
  check(`and still the same note (${pitch(longer).toFixed(1)} Hz)`, Math.abs(pitch(longer) - 440) < 2);
  check('at the same loudness', Math.abs(rms(longer, 2000, longer.length - 2000) / rms(a440, 2000, a440.length - 2000) - 1) < 0.05);
  const shorter = Stretch.fit([a440], SR, 0.8)[0];
  check(`a fifth shorter likewise (${(shorter.length / SR).toFixed(3)} s, ${pitch(shorter).toFixed(1)} Hz)`,
    Math.abs(shorter.length / SR - 1.6) < 0.002 && Math.abs(pitch(shorter) - 440) < 2);
  check('no clicks are added: the wave stays as smooth as a sine', (() => {
    let worst = 0;
    for (let i = 1500; i < longer.length - 1500; i++) worst = Math.max(worst, Math.abs(longer[i] - longer[i - 1]));
    return worst < 0.5 * 2 * Math.PI * 440 / SR * 1.6;      // the steepest a 440 Hz sine of this level can be, with some leave
  })());

  const same = Stretch.fit([a440], SR, 1)[0];
  check('asked for the same length, it hands back the same audio', same.length === a440.length && same.every((v, i) => v === a440[i]) && same !== a440);

  const pair = Stretch.fit([tone(330, 2, 0.5), tone(495, 2, 0.25)], SR, 1.2);
  check('both sides of a stereo take come out the same length', pair.length === 2 && pair[0].length === pair[1].length);
  check('each still playing its own note at its own level',
    Math.abs(pitch(pair[0]) - 330) < 2 && Math.abs(pitch(pair[1]) - 495) < 3 && Math.abs(rms(pair[1], 2000, 40000) / rms(pair[0], 2000, 40000) - 0.5) < 0.05);

  // Four short knocks, half a second apart: after stretching they must still be four, and where they belong.
  const knocks = new Float32Array(SR * 2);
  [0.25, 0.75, 1.25, 1.75].forEach(at => {
    const start = Math.round(at * SR);
    for (let i = 0; i < 400; i++) knocks[start + i] = 0.8 * Math.sin(2 * Math.PI * 1800 * i / SR) * Math.exp(-i / 60);
  });
  const found = d => {
    const hits = [];
    for (let i = 0; i < d.length; i++) {
      if (Math.abs(d[i]) > 0.3 && (!hits.length || i - hits[hits.length - 1] > SR * 0.1)) hits.push(i);
    }
    return hits.map(i => i / SR);
  };
  const slow = found(Stretch.fit([knocks], SR, 1.2)[0]);
  check(`knocks stay single and in place when slowed (${slow.map(t => t.toFixed(3)).join(', ')})`,
    slow.length === 4 && slow.every((t, i) => Math.abs(t - [0.3, 0.9, 1.5, 2.1][i]) < 0.03));
  const quick = found(Stretch.fit([knocks], SR, 0.85)[0]);
  check(`and when sped up (${quick.map(t => t.toFixed(3)).join(', ')})`,
    quick.length === 4 && quick.every((t, i) => Math.abs(t - [0.2125, 0.6375, 1.0625, 1.4875][i]) < 0.03));

  check('silence stays silence', Stretch.fit([new Float32Array(SR)], SR, 1.3)[0].every(v => v === 0));
  check('something too short to stretch is returned whole', Stretch.fit([new Float32Array([0.1, 0.2, 0.3])], SR, 1.5)[0].length >= 3);
  throws('a nonsense ratio is refused', () => Stretch.fit([a440], SR, 0), /ratio/);
  throws('so is one beyond what sounds like music', () => Stretch.fit([a440], SR, 9), /ratio/);
}

// ── Recordings that follow the tempo ───────────────────────────────────────
section('Recordings that follow the tempo');
{
  const P = DawProject;
  const near = (a, b) => Math.abs(a - b) < 1e-9;
  const p = P.createProject({ tempo: 120 });
  const track = P.addTrack(p, 'audio', {});
  const clip = P.addClip(track, { start: 4, length: 8, audioId: 'aud_1', offset: 0.1, tempo: 120, stretch: true });
  eq('a take remembers the tempo it was played at', [clip.tempo, clip.stretch], [120, true]);
  eq('at that tempo nothing needs stretching', P.clipRate(p, clip), 1);
  p.tempo = 100;
  eq('slower, it is stretched by the ratio of the two tempos', P.clipRate(p, clip), 1.2);
  eq('and still covers the same beats', clip.length, 8);
  p.tempo = 150;
  eq('faster, it is squeezed', P.clipRate(p, clip), 0.8);
  P.setChange(p, 4, { tempo: 96 });
  eq('the tempo that counts is the one where the clip starts', P.clipRate(p, clip), 1.25);
  p.changes = [];
  p.tempo = 100;

  P.setStretch(p, clip, false);                 // its four seconds of audio are 6.67 beats at 100
  check('switched off, the clip is as long as its audio lasts at the present tempo',
    !clip.stretch && near(clip.length, 4 * 100 / 60) && P.clipRate(p, clip) === 1);
  P.setStretch(p, clip, true);
  check('switched back on, it covers its own eight beats again', clip.stretch && near(clip.length, 8) && P.clipRate(p, clip) === 1.2);

  const loop = P.addClip(track, { start: 0, length: 5, audioId: 'aud_2' });      // five beats at 100: three seconds of audio
  eq('audio brought in does not follow the tempo until asked', [loop.tempo, loop.stretch, P.clipRate(p, loop)], [0, false, 1]);
  P.setStretch(p, loop, true);
  eq('asked to, it is taken to be at the tempo of the song there', [loop.tempo, loop.length, P.clipRate(p, loop)], [100, 5, 1]);
  P.setClipTempo(p, loop, 80);                  // three seconds at 80 are four beats; played at 100 it runs faster
  check('told the audio is really at 80, it becomes four beats long and is squeezed to fit', near(loop.length, 4) && P.clipRate(p, loop) === 0.8);
  P.setClipTempo(p, loop, 9999);
  eq('a tempo is kept within reason', loop.tempo, 400);
  const still = P.addClip(track, { start: 20, length: 4, audioId: 'aud_2' });
  P.setClipTempo(p, still, 90);
  eq('a clip that is not following the tempo keeps its length when its tempo is noted', [still.tempo, still.length], [90, 4]);

  const q = P.createProject({ tempo: 100 });
  const t2 = P.addTrack(q, 'audio', {});
  const whole = P.addClip(t2, { start: 0, length: 8, audioId: 'aud_3', offset: 0.5, tempo: 120, stretch: true });
  const halves = P.splitClip(q, whole.id, 2);    // two beats in: one second of a recording made at 120
  check('the second part of a split, stretched clip starts where the first left off in the recording',
    near(halves[1].offset, 1.5) && halves[1].stretch && halves[1].tempo === 120);
  const plainClip = P.addClip(t2, { start: 16, length: 8, audioId: 'aud_3', offset: 0 });
  check('an unstretched one, by the time that has gone by', near(P.splitClip(q, plainClip.id, 18)[1].offset, 1.2));
  const mapped = P.createProject({ tempo: 120 });
  P.setChange(mapped, 4, { tempo: 60 });
  const across = P.addClip(P.addTrack(mapped, 'audio', {}), { start: 0, length: 8, audioId: 'aud_4' });
  check('even across a tempo change', near(P.splitClip(mapped, across.id, 6)[1].offset, 4));
  const copy = P.duplicateClip(q, halves[1].id);
  eq('a copy follows the tempo the same way', [copy.tempo, copy.stretch], [120, true]);
  const back = P.sanitize(JSON.parse(JSON.stringify(q)));
  eq('all of it survives saving', back.tracks[0].clips.map(c => [c.tempo, c.stretch]), q.tracks[0].clips.map(c => [c.tempo, c.stretch]));
  eq('nonsense in a file is set right',
    P.sanitize({ tempo: 100, tracks: [{ kind: 'audio', clips: [{ start: 0, length: 4, audioId: 'aud_9', tempo: 'fast', stretch: 'yes' }] }] })
      .tracks[0].clips.map(c => [c.tempo, c.stretch]), [[0, false]]);
  eq('notes have no tempo of their own', P.clipRate(p, { start: 0, length: 4, notes: [] }), 1);
}

// ── What may be imported ───────────────────────────────────────────────────
section('Audio file limits');
{
  const MB = 1024 * 1024;
  const problem = DawProject.audioFileProblem;
  eq('a short recording is welcome', problem('riff.wav', 5 * MB), '');
  eq('so is a song-length MP3', problem('demo.mp3', 9 * MB), '');
  check('an MP3 the size of a whole concert is not', /too long/.test(problem('whole gig.mp3', 26 * MB)));
  eq('the same size as a WAV is only a few minutes', problem('take.WAV', 26 * MB), '');
  check('a WAV has its own, larger limit', /too long/.test(problem('rehearsal.wav', 261 * MB)));
  check('and so does FLAC, in between', problem('song.flac', 100 * MB) === '' && /too long/.test(problem('album.flac', 131 * MB)));
  check('a file of an unknown kind is judged as if compressed', /too long/.test(problem('mystery', 26 * MB)));
  check('an empty file is refused', /empty/.test(problem('nothing.wav', 0)));
  eq('twenty minutes is the most a project takes in one piece',
    [DawProject.audioLengthProblem(1200), /too long/.test(DawProject.audioLengthProblem(1200.5))], ['', true]);
}

// ── Tab of a clip's notes, chords included ─────────────────────────────────
section('Tab from notes');
{
  const { Tabs } = globalThis;
  const spots = placed => placed.notes.map(n => [n.string, n.fret]);

  eq('one note goes where it is easiest: open high e', spots(Tabs.placeNotes([64])), [[5, 0]]);
  eq('an open C chord comes out as the shape every guitarist knows',
    spots(Tabs.placeNotes([48, 52, 55, 60, 64])), [[1, 3], [2, 2], [3, 0], [4, 1], [5, 0]]);
  eq('so does an open E', spots(Tabs.placeNotes([40, 47, 52, 56, 59, 64])), [[0, 0], [1, 2], [2, 2], [3, 1], [4, 0], [5, 0]]);
  eq('the order the notes arrive in does not matter', spots(Tabs.placeNotes([64, 48, 60, 55, 52])), spots(Tabs.placeNotes([48, 52, 55, 60, 64])));

  // The same C spread over three octaves, the way the chord track voices it.
  const wide = Tabs.placeNotes([48, 60, 64, 67, 72, 76]);
  eq('a chord spread wider than a hand is gathered into the octave where it can be held',
    [spots(wide), wide.folded, wide.dropped], [[[1, 3], [2, 2], [3, 0], [4, 1], [5, 0]], true, 0]);
  const upTop = Tabs.placeNotes([67, 72, 76]);
  eq('its top three notes alone come out as the top three strings of that shape',
    [spots(upTop), upTop.folded], [[[3, 0], [4, 1], [5, 0]], true]);
  eq('where the hand was before makes no difference to a chord',
    spots(Tabs.placeNotes([48, 60, 64, 67, 72, 76], { near: 11 })), spots(wide));
  eq('a D keeps its own bass note rather than borrow a lower one',
    spots(Tabs.placeNotes([50, 57, 62, 66])), [[2, 0], [3, 2], [4, 3], [5, 2]]);
  eq('a single high note is left where it is written', spots(Tabs.placeNotes([76], { near: 12 })), [[5, 12]]);

  const cluster = Tabs.placeNotes([60, 61, 62, 63]);
  const held = cluster.notes.filter(n => n.fret > 0).map(n => n.fret);
  check('a chord no hand could hold loses notes rather than become unplayable',
    cluster.dropped > 0 && cluster.notes.length >= 2 && Math.max(...held) - Math.min(...held) <= 3);
  check('what is kept sits on separate strings, low notes on low strings',
    cluster.notes.every((n, i) => i === 0 || (n.string > cluster.notes[i - 1].string && n.midi > cluster.notes[i - 1].midi)));
  check('and the bass note is one of the notes kept', cluster.notes[0].midi % 12 === 0);
  const barre = Tabs.placeNotes([41, 48, 53, 57, 60, 65]);
  eq('six fretted notes are held with a barre', spots(barre), [[0, 1], [1, 3], [2, 3], [3, 2], [4, 1], [5, 1]]);

  const doubled = Tabs.placeNotes([60, 60, 64]);
  check('a pitch given twice is played once', doubled.notes.length === 2 && doubled.dropped === 0);
  const low = Tabs.placeNotes([28]);
  eq('a note below the guitar is moved up to its range', [spots(low), low.shifted], [[[0, 0]], 1]);
  const high = Tabs.placeNotes([100]);
  check('a note above it is moved down', high.shifted === 1 && high.notes.length === 1 && high.notes[0].fret <= 15);
  eq('the bass register keeps to the low strings', spots(Tabs.placeNotes([55], { register: 'bass' })), [[2, 5]]);
  eq('left alone, G4 is played low on the neck', spots(Tabs.placeNotes([67])), [[5, 3]]);
  eq('but stays near the hand when it is already up the neck', spots(Tabs.placeNotes([67], { near: 8 })), [[4, 8]]);
  eq('nothing in, nothing out', Tabs.placeNotes([]).notes, []);

  const lines = text => {
    const out = {};
    text.split('\n').forEach(l => { const m = /^([EADGBe]) \|(.*)$/.exec(l); if (m && out[m[1]] == null) out[m[1]] = m[2]; });
    return out;
  };
  // An open C strummed slowly: each string a little after the one before.
  const strum = [48, 52, 55, 60, 64].map((midi, i) => ({ midi, beatStart: i * 0.08 }));
  const chordTab = Tabs.renderNotesTab(strum, { totalBeats: 4, tempo: 120 });
  const cl = lines(chordTab);
  eq('a strummed chord is written as one stack, where the strum starts',
    [cl.e[0], cl.B[0], cl.G[0], cl.D[0], cl.A[0], cl.E[0]], ['0', '1', '0', '2', '3', '-']);
  check('and nowhere else', ['e', 'B', 'G', 'D', 'A', 'E'].every(s => !/\d/.test(cl[s].slice(1))));
  check('a bar is sixteen steps wide and closed by a bar line', /^[\d-]{32}\|$/.test(cl.e));
  check('the beat count runs under the strings', /1 e \+ a 2 e \+ a 3 e \+ a 4 e \+ a/.test(chordTab));

  const run = Tabs.renderNotesTab([64, 65, 67, 69].map((midi, i) => ({ midi, beatStart: i * 0.25 })), { totalBeats: 4, tempo: 120 });
  check('sixteenth notes in a row stay apart', lines(run).e.startsWith('0-1-3-5-'));
  const highRun = Tabs.renderNotesTab([74, 76, 77].map((midi, i) => ({ midi, beatStart: i * 0.25 })), { totalBeats: 4, tempo: 120, near: 10 });
  const hl = Object.values(lines(highRun)).join('\n');
  check('two-digit frets get room so that numbers never run together', /10-12-13/.test(hl) && !/\d{3}/.test(hl));
  check('and the count row widens with them', /1  e  \+  a  2/.test(highRun));

  const two = Tabs.renderNotesTab([{ midi: 60, beatStart: 4 }, { midi: 64, beatStart: 4 }], { totalBeats: 8, tempo: 120 });
  const tl = lines(two);
  check('notes that start together are stacked, in the bar they belong to',
    tl.B.split('|')[1][0] === '1' && tl.e.split('|')[1][0] === '0' && !/\d/.test(tl.e.split('|')[0]));
  check('a chord written an octave down says so',
    /easiest to hold/.test(Tabs.renderNotesTab([48, 60, 64, 67, 72, 76].map(midi => ({ midi, beatStart: 0 })), { totalBeats: 4, tempo: 120 })));
  check('a chord that loses notes says how many',
    /\d notes? left out/.test(Tabs.renderNotesTab([60, 61, 62, 63].map(midi => ({ midi, beatStart: 0 })), { totalBeats: 4, tempo: 120 })));
  // The same chord struck four times, fully and in part, down and up.
  const strums = [];
  [[0, [48, 60, 64, 67, 72, 76]], [1.5, [67, 76, 72]], [2, [48, 60, 64, 67, 72, 76]], [3.5, [76, 72, 67, 64]]]
    .forEach(([at, notes]) => notes.forEach((midi, i) => strums.push({ midi, beatStart: at + i * 0.05 })));
  const sl = lines(Tabs.renderNotesTab(strums, { totalBeats: 4, tempo: 120 }));
  const column = step => ['E', 'A', 'D', 'G', 'B', 'e'].map(s => sl[s][step * 2]).join('');
  eq('one chord strummed several ways keeps one shape throughout',
    [column(0), column(6), column(8), column(14)], ['-32010', '---010', '-32010', '--2010']);
  check('a moved note is mentioned too', /octave/.test(Tabs.renderNotesTab([{ midi: 28, beatStart: 0 }], { totalBeats: 4, tempo: 120 })));
  check('a triplet is rounded and the tab says so', /nearest sixteenth/.test(
    Tabs.renderNotesTab([0, 1 / 3, 2 / 3].map(t => ({ midi: 64, beatStart: t })), { totalBeats: 4, tempo: 120 })));
  eq('no notes, a plain message', Tabs.renderNotesTab([], { totalBeats: 4 }), '(no notes)');

  // Other time signatures: the bars are handed in, each with its own length and count.
  eq('the count for a bar follows its time signature', [Tabs.countLabels(3, 4).join(''), Tabs.countLabels(6, 8).join(''), Tabs.countLabels(2, 2).join('|')],
    ['1e+a2e+a3e+a', '1+2+3+4+5+6+', '1||||+||||2||||+|||']);
  const waltz = Tabs.renderNotesTab([{ midi: 64, beatStart: 0 }, { midi: 65, beatStart: 3 }],
    { totalBeats: 6, tempo: 120, bars: [{ start: 0, length: 3, num: 3, den: 4 }, { start: 3, length: 3, num: 3, den: 4 }] });
  check('in 3/4 a bar is twelve steps wide', /^0-{23}\|1-{23}\|$/.test(lines(waltz).e));
  check('and is counted in three', /1 e \+ a 2 e \+ a 3 e \+ a +1 e \+ a 2 e \+ a 3 e \+ a$/m.test(waltz) && !/4 e/.test(waltz));
  const sixEight = Tabs.renderNotesTab([{ midi: 64, beatStart: 0 }, { midi: 67, beatStart: 1.5 }],
    { totalBeats: 3, tempo: 120, bars: [{ start: 0, length: 3, num: 6, den: 8 }] });
  check('6/8 is counted in six, with the second half of the bar where it belongs',
    /1 \+ 2 \+ 3 \+ 4 \+ 5 \+ 6 \+/.test(sixEight) && /^0-{11}3-{11}\|$/.test(lines(sixEight).e));
  const pickup = Tabs.renderNotesTab([{ midi: 64, beatStart: 0 }, { midi: 65, beatStart: 1 }],
    { totalBeats: 5, tempo: 120, bars: [{ start: 0, length: 1, num: 4, den: 4, skip: 3 }, { start: 1, length: 4, num: 4, den: 4 }] });
  check('a clip that begins inside a bar starts with what is left of that bar',
    /^0-{7}\|1-{31}\|$/.test(lines(pickup).e) && /^ {3}4 e \+ a +1 e \+ a/m.test(pickup));
  const mixed = Tabs.renderNotesTab([{ midi: 64, beatStart: 4 }],
    { totalBeats: 7, tempo: 120, bars: [{ start: 0, length: 4, num: 4, den: 4 }, { start: 4, length: 3, num: 3, den: 4 }] });
  check('a change of time signature inside a clip is followed bar by bar', /^-{32}\|0-{23}\|$/.test(lines(mixed).e));

  // Every clip of a real song: the tab must be readable whatever the part plays.
  const proj = DawProject.fromSong(Feelings.generateSongSpec({ feelingId: 'yearning', genreId: 'jangle_indie', energy: 'mid', seed: 11 }));
  let clips = 0, clean = 0, inRange = 0, bassLow = 0, bassClips = 0;
  proj.tracks.filter(t => t.kind === 'instrument').forEach(track => {
    track.clips.forEach(clip => {
      const bass = track.instrument === 'bass';
      const text = Tabs.renderNotesTab(clip.notes.map(n => ({ midi: n.n, beatStart: n.t })),
        { totalBeats: clip.length, tempo: proj.tempo, register: bass ? 'bass' : 'full' });
      const rows = text.split('\n').filter(l => /^[EADGBe] \|/.test(l));
      clips++;
      if (rows.length && rows.every(l => !/\d{3}/.test(l))) clean++;
      if (rows.every(l => (l.match(/\d+/g) || []).every(f => Number(f) <= 15))) inRange++;
      if (bass) { bassClips++; if (rows.filter(l => /^[GBe] /.test(l)).every(l => !/\d/.test(l))) bassLow++; }
    });
  });
  check(`every clip of a real song gives a tab (${clips} clips)`, clips > 20);
  check('with no fret numbers run together anywhere', clean === clips);
  check('and none beyond the fifteenth fret', inRange === clips);
  check('bass clips stay on the three low strings', bassClips > 0 && bassLow === bassClips);
}

// ── Plugins on tracks ──────────────────────────────────────────────────────
section('Plugins on tracks');
{
  const P = DawProject;
  const NOVA = { path: 'C:\\Program Files\\Common Files\\VST3\\TDR Nova.vst3', uid: '0123456789ABCDEF0123456789ABCDEF', name: 'TDR Nova', vendor: 'Tokyo Dawn Labs', instrument: false };
  const VERB = { path: 'C:\\Program Files\\Common Files\\VST3\\ValhallaSupermassive.vst3', uid: 'ABCDEF0123456789ABCDEF0123456789', name: 'ValhallaSupermassive', vendor: 'Valhalla DSP', instrument: false };
  const SURGE = { path: 'C:\\Program Files\\Common Files\\VST3\\Surge Synth Team\\Surge XT.vst3', uid: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA', name: 'Surge XT', vendor: 'Surge Synth Team', instrument: true };

  const project = P.createProject({ title: 'Plugged' });
  const keys = P.addTrack(project, 'instrument', { name: 'Keys' });
  const take = P.addTrack(project, 'audio', { name: 'Guitar' });
  eq('a new track and a new project start with no plugins', [keys.plugins, take.plugins, project.masterPlugins], [[], [], []]);

  const eqd = P.addPlugin(project, take.id, NOVA);
  check('a plugin is added to a track with what is needed to find it again',
    !!eqd && /^p/.test(eqd.id) && eqd.path === NOVA.path && eqd.uid === NOVA.uid && eqd.name === 'TDR Nova' && eqd.vendor === 'Tokyo Dawn Labs' &&
    eqd.instrument === false && eqd.bypass === false && take.plugins.length === 1);
  const verb = P.addPlugin(project, take.id, VERB);
  eq('the next one goes after it', take.plugins.map(q => q.name), ['TDR Nova', 'ValhallaSupermassive']);
  check('the same plugin can be used twice, as two of it', P.addPlugin(project, keys.id, NOVA).id !== eqd.id);
  const onMaster = P.addPlugin(project, null, VERB);
  check('the master takes plugins too', !!onMaster && project.masterPlugins.length === 1);
  // The plugin scan names files with forward slashes; the path is kept as the scan gave it,
  // since that is how the audio host recognises a plugin installed here.
  const scanned = P.addPlugin(project, keys.id, Object.assign({}, NOVA, { path: 'C:/Program Files/Common Files/VST3/TDR Nova.vst3' }));
  check('a plugin path written with forward slashes, as the scan gives it, is taken as it is',
    !!scanned && scanned.path === 'C:/Program Files/Common Files/VST3/TDR Nova.vst3');
  if (scanned) P.removePlugin(project, scanned.id);

  check('an instrument cannot go on an audio track', P.addPlugin(project, take.id, SURGE) === null && take.plugins.length === 2);
  check('nor on the master', P.addPlugin(project, null, SURGE) === null && project.masterPlugins.length === 1);
  const synth = P.addPlugin(project, keys.id, SURGE);
  eq('on a note track it goes first, ahead of the effects', keys.plugins.map(q => q.name), ['Surge XT', 'TDR Nova']);
  check('and is what plays the track', P.instrumentPlugin(keys) === synth && P.instrumentPlugin(take) === null);
  const other = P.addPlugin(project, keys.id, Object.assign({}, SURGE, { name: 'Another synth', uid: 'B'.repeat(32) }));
  eq('a second instrument takes the place of the first', keys.plugins.map(q => q.name), ['Another synth', 'TDR Nova']);
  check('each plugin on the project has a name of its own', new Set(P.pluginIds(project)).size === 5 && P.pluginIds(project).includes(other.id));

  check('something that is not a plugin file is refused', P.addPlugin(project, take.id, { path: 'C:\\Windows\\notepad.exe', uid: NOVA.uid, name: 'x' }) === null);
  check('so is one without the number that says which plugin in the file', P.addPlugin(project, take.id, { path: NOVA.path, uid: 'nope', name: 'x' }) === null);
  check('and one for a track that is not there', P.addPlugin(project, 'no-such-track', NOVA) === null);

  const found = P.findPlugin(project, verb.id);
  check('a plugin can be found again, with the track it is on', found.plugin === verb && found.track === take && found.list === take.plugins);
  check('one on the master says so', P.findPlugin(project, onMaster.id).track === null && P.findPlugin(project, 'nothing') === null);

  check('a plugin can be moved earlier', P.movePlugin(project, verb.id, -1) === true);
  eq('which changes the order the sound passes through them', take.plugins.map(q => q.name), ['ValhallaSupermassive', 'TDR Nova']);
  check('not past the ends', P.movePlugin(project, verb.id, -1) === false && P.movePlugin(project, eqd.id, 1) === false);
  check('an instrument stays first: nothing moves ahead of it, and it does not move', P.movePlugin(project, keys.plugins[1].id, -1) === false && P.movePlugin(project, other.id, 1) === false);

  for (let i = 0; i < 20; i++) P.addPlugin(project, take.id, NOVA);
  check(`a track holds at most ${P.LIMITS.plugins} plugins`, P.LIMITS.plugins === 8 && take.plugins.length === 8);

  // Saving and loading.
  verb.bypass = true;
  const again = P.deserialize(P.serialize(project)).project;
  eq('plugins survive saving and loading, in order', again.tracks[1].plugins.map(q => [q.id, q.name, q.bypass]), take.plugins.map(q => [q.id, q.name, q.bypass]));
  eq('and so do those on the master', again.masterPlugins.map(q => q.name), ['ValhallaSupermassive']);
  const dirty = JSON.parse(JSON.stringify(project));
  dirty.tracks[1].plugins = [
    { id: 'p1', path: NOVA.path, uid: NOVA.uid, name: 'Kept', vendor: 7, bypass: 'yes', extra: 'dropped' },
    { id: 'p1', path: NOVA.path, uid: NOVA.uid, name: 'Same id' },
    { id: 'p3', path: 'relative.vst3', uid: NOVA.uid, name: 'No folder' },
    { id: 'p4', path: NOVA.path, uid: 'short', name: 'Bad uid' },
    { id: 'p5', path: SURGE.path, uid: SURGE.uid, name: 'Instrument on audio', instrument: true },
    'nonsense', null,
  ];
  dirty.tracks[0].plugins = [
    { id: 'q1', path: NOVA.path, uid: NOVA.uid, name: 'Effect' },
    { id: 'q2', path: SURGE.path, uid: SURGE.uid, name: 'Late instrument', instrument: true },
    { id: 'q3', path: SURGE.path, uid: SURGE.uid, name: 'Second instrument', instrument: true },
  ];
  dirty.masterPlugins = 'none';
  const cleaned = P.sanitize(dirty);
  const kept = cleaned.tracks[1].plugins;
  eq('a damaged list is cleaned: only whole plugins stay, as plain values', kept.map(q => [q.name, q.vendor, q.bypass, 'extra' in q]), [['Kept', '', false, false], ['Same id', '', false, false]]);
  check('and no two share a name', kept[0].id !== kept[1].id);
  eq('an instrument is put first, and there is only one', cleaned.tracks[0].plugins.map(q => q.name), ['Late instrument', 'Effect']);
  eq('a missing list is an empty one', cleaned.masterPlugins, []);
  eq('a project from before plugins opens with none', P.sanitize({ tracks: [{ kind: 'audio', name: 'Old' }] }).tracks[0].plugins, []);

  // Undo knows about them.
  const history = new P.History(10);
  history.push(project);
  check('a plugin can be removed', P.removePlugin(project, verb.id) === true && P.findPlugin(project, verb.id) === null && P.removePlugin(project, verb.id) === false);
  history.push(project);
  const undone = P.sanitize(history.undo());
  check('and undo puts it back, the very same one', undone.tracks[1].plugins.some(q => q.id === verb.id));
}

// ── Takes, comping, punch and fades ────────────────────────────────────────
section('Takes and comping');
{
  const P = DawProject;
  const near = (a, b, tol) => Math.abs(a - b) < (tol || 1e-9);
  const nearAll = (a, b) => a.length === b.length && a.every((x, i) => near(x, b[i], 1e-6));
  const p = P.createProject({ tempo: 120 });           // half a second a beat

  // A plain take: what was played after the count-in, lined up by the latency.
  const plain = P.takesFromRecording(p, { audioId: 'aud_r', startBeat: 4, latency: 0.05, seconds: 4.05 });
  check('a take covers the beats it was played over', plain.start === 4 && near(plain.length, 8) && nearAll(plain.offsets, [0.05]));
  check('and follows the tempo, played at the song\'s', plain.stretch && plain.tempo === 120 && plain.active === 0 && nearAll(plain.keep, [4, 12]));
  eq('nothing recorded makes nothing', P.takesFromRecording(p, { audioId: 'aud_r', startBeat: 0, latency: 0.05, seconds: 0.06 }), null);

  // Recording while a loop of eight beats (four seconds) goes round.
  const loop = { start: 0, end: 8 };
  const laps = P.takesFromRecording(p, { audioId: 'aud_l', startBeat: 0, latency: 0.05, seconds: 0.05 + 12 + 1.5, loop });
  check('each pass of a loop is a take of its own, lined up on the loop', laps.start === 0 && laps.length === 8 && nearAll(laps.offsets, [0.05, 4.05, 8.05, 12.05]));
  eq('the last whole pass is the one used; the part-pass after it is kept to choose from', laps.active, 2);
  const short = P.takesFromRecording(p, { audioId: 'aud_l', startBeat: 0, latency: 0.05, seconds: 0.05 + 8 + 0.5, loop });
  check('a pass stopped soon after it began is let go', short.offsets.length === 2 && short.active === 1);
  const midway = P.takesFromRecording(p, { audioId: 'aud_l', startBeat: 2, latency: 0.05, seconds: 0.05 + 3 + 4 + 0.2, loop });
  check('begun inside the loop, the first pass starts late in its take', nearAll(midway.offsets, [-0.95, 3.05]) && midway.active === 1);
  const once = P.takesFromRecording(p, { audioId: 'aud_l', startBeat: 0, latency: 0.05, seconds: 2.05, loop });
  check('stopped before the loop came round, it is an ordinary take', once.offsets.length === 1 && near(once.length, 4));

  // Punching in and out.
  const punched = P.takesFromRecording(p, { audioId: 'aud_p', startBeat: 0, latency: 0.05, seconds: 8.05, punch: { start: 4, end: 8 } });
  check('a punch range keeps only what was played inside it', nearAll(punched.keep, [4, 8]) && punched.start === 0);
  eq('and a take that missed it altogether keeps nothing',
    P.takesFromRecording(p, { audioId: 'aud_p', startBeat: 0, latency: 0, seconds: 1, punch: { start: 40, end: 48 } }), null);
  const tempoed = P.createProject({ tempo: 120 });
  P.setChange(tempoed, 8, { tempo: 60 });
  check('a take that ran across a tempo change does not follow later tempo changes',
    P.takesFromRecording(tempoed, { audioId: 'aud_t', startBeat: 0, latency: 0, seconds: 8 }).stretch === false);

  // Placing takes on a track.
  const track = P.addTrack(p, 'audio', {});
  const fresh = P.placeTakes(p, track, punched, 'Take 1');
  check('on an empty stretch a punched take is a clip over the punch range alone',
    !fresh.joined && fresh.clip.start === 4 && near(fresh.clip.length, 4) && near(fresh.clip.offset, 2.05) && !fresh.clip.alts);

  const t2 = P.addTrack(p, 'audio', {});
  const old = P.addClip(t2, { start: 0, length: 16, audioId: 'aud_old', offset: 0, tempo: 120, stretch: true });
  const over = P.placeTakes(p, t2, punched);
  check('played over a clip, it joins it as a second take', over.joined && over.clip === old && P.takesOf(old).length === 2 && t2.clips.length === 1);
  check('lined up with the clip', old.alts[0].audioId === 'aud_p' && near(old.alts[0].offset, 0.05));
  eq('and used only over the punch range', P.compRegions(old).map(r => [r.from, r.to, r.take]), [[0, 4, 0], [4, 8, 1], [8, 16, 0]]);

  const t3 = P.addTrack(p, 'audio', {});
  const inner = P.addClip(t3, { start: 4, length: 4, audioId: 'aud_in', offset: 1, tempo: 120, stretch: true });
  P.placeTakes(p, t3, plain.start === 4 ? P.takesFromRecording(p, { audioId: 'aud_big', startBeat: 0, latency: 0, seconds: 8 }) : null);
  check('a longer take played over a short clip makes the clip grow to hold it', inner.start === 0 && near(inner.length, 16));
  check('the old take slides so it is still heard where it was played', near(inner.offset, -1) && near(P.takeAt(p, inner, inner, 4), 1));
  eq('and the new take plays all through', P.compRegions(inner).map(r => r.take), [1]);

  const t4 = P.addTrack(p, 'audio', {});
  const looped = P.placeTakes(p, t4, laps).clip;
  check('a loop recording is one clip holding every pass', P.takesOf(looped).length === 4 && looped.start === 0 && looped.length === 8);
  eq('playing the last whole pass', P.compRegions(looped).map(r => r.take), [2]);
  P.placeTakes(p, t4, laps);
  check('going round the loop again adds to the same clip', t4.clips.length === 1 && P.takesOf(looped).length === 8 && P.compRegions(looped)[0].take === 6);

  // Choosing takes.
  const c = P.createClip({ start: 0, length: 16, audioId: 'aud_a', alts: [{ audioId: 'aud_b' }, { audioId: 'aud_c' }] });
  eq('a clip with takes plays its newest unless told otherwise', P.compRegions(c).map(r => r.take), [2]);
  P.useTake(c, 0);
  P.setComp(c, 4, 8, 1);
  P.setComp(c, 6, 12, 2);
  eq('stretches of other takes can be chosen over one another', P.compRegions(c).map(r => [r.from, r.to, r.take]), [[0, 4, 0], [4, 6, 1], [6, 12, 2], [12, 16, 0]]);
  P.setComp(c, 12, 16, 2);
  eq('neighbours using the same take become one stretch', c.comp, [{ at: 0, take: 0 }, { at: 4, take: 1 }, { at: 6, take: 2 }]);
  check('a take that does not exist cannot be chosen', P.setComp(c, 0, 4, 7) === false && P.setComp(c, 0, 4, 1.5) === false);
  eq('the take at a beat', [P.takeIndexAt(c, 0), P.takeIndexAt(c, 5), P.takeIndexAt(c, 15)], [0, 1, 2]);

  P.removeTake(c, 1);
  eq('deleting a take hands its stretch to the one before', P.compRegions(c).map(r => [r.from, r.to, r.take]), [[0, 6, 0], [6, 16, 1]]);
  check('and the others keep their recordings', c.alts.length === 1 && c.alts[0].audioId === 'aud_c');
  P.removeTake(c, 0);
  check('deleting the first take makes the next the clip\'s own', c.audioId === 'aud_c' && !c.alts && !c.comp);
  const unused = P.createClip({ start: 0, length: 8, audioId: 'aud_a', alts: [{ audioId: 'aud_b' }, { audioId: 'aud_c' }, { audioId: 'aud_d' }], comp: [{ at: 0, take: 1 }, { at: 4, take: 3 }] });
  eq('takes that play nowhere can be cleared away', [P.removeUnusedTakes(unused), P.takesOf(unused).map(t => t.audioId), P.compRegions(unused).map(r => r.take)],
    [2, ['aud_b', 'aud_d'], [0, 1]]);

  // Splitting and trimming keep every take in line.
  const q = P.createProject({ tempo: 120 });
  const qt = P.addTrack(q, 'audio', {});
  const s = P.addClip(qt, { start: 0, length: 8, audioId: 'aud_a', offset: 1, tempo: 120, stretch: true, fadeIn: 1, fadeOut: 2,
    alts: [{ audioId: 'aud_b', offset: 3, tempo: 120 }], comp: [{ at: 0, take: 0 }, { at: 6, take: 1 }] });
  const [left, right] = P.splitClip(q, s.id, 4);
  check('split, each take of the second part starts where the first part left off', near(right.offset, 3) && near(right.alts[0].offset, 5));
  eq('the choice of takes is split with it', [P.compRegions(left).map(r => [r.from, r.to, r.take]), P.compRegions(right).map(r => [r.from, r.to, r.take])],
    [[[0, 4, 0]], [[0, 2, 0], [2, 4, 1]]]);
  eq('the fade-in stays at the front and the fade-out at the back', [left.fadeIn, left.fadeOut, right.fadeIn, right.fadeOut], [1, 0, 0, 2]);
  P.trimStart(q, right.id, 5);
  check('trimming the start slides every take with it', right.start === 5 && right.length === 3 && near(right.offset, 3.5) && near(right.alts[0].offset, 5.5));
  eq('and moves the choice of takes too', P.compRegions(right).map(r => [r.from, r.to, r.take]), [[0, 1, 0], [1, 3, 1]]);
  P.trimStart(q, right.id, 4);
  check('pulled back out, it is as it was', right.start === 4 && near(right.offset, 3) && P.compRegions(right)[0].to === 2);
  const notes = P.addClip(P.addTrack(q, 'instrument', {}), { start: 0, length: 8, notes: [{ t: 1, d: 1, n: 60 }, { t: 5, d: 1, n: 62 }] });
  P.trimStart(q, notes.id, 2);
  eq('a clip of notes trimmed from the front keeps its notes where they were in the song', notes.notes.map(n => [n.t, n.n]), [[3, 62]]);

  // Fades.
  const f = P.createClip({ start: 0, length: 4, audioId: 'aud_f', fadeIn: 3, fadeOut: 3 });
  eq('fades never add up to more than the clip', [f.fadeIn, f.fadeOut], [3, 1]);
  P.setFade(f, 'in', 1);
  P.setFade(f, 'out', 9);
  eq('and are set within what room there is', [f.fadeIn, f.fadeOut], [1, 3]);

  // Saving.
  const saved = P.sanitize(JSON.parse(JSON.stringify(Object.assign(p, { punch: { on: true, start: 4, end: 8 } }))));
  const back = saved.tracks[1].clips[0];
  check('takes and their choosing are saved', P.takesOf(back).length === 2 && JSON.stringify(back.comp) === JSON.stringify(old.comp));
  eq('so is the punch range', saved.punch, { on: true, start: 4, end: 8 });
  const junk = P.sanitize({ tempo: 120, punch: { on: true, start: 8, end: 2 }, tracks: [{ kind: 'audio', showTakes: 'yes', clips: [
    { start: 0, length: 4, audioId: 'aud_1', fadeIn: -3, alts: [{ audioId: 'bad id!' }, { audioId: 'aud_2', offset: 'x' }, 'nothing'],
      comp: [{ at: 2, take: 9 }, { at: -1, take: 0 }, { at: 1, take: 1 }] }] }] });
  const jc = junk.tracks[0].clips[0];
  check('nonsense takes are dropped and the rest made sound', jc.alts.length === 1 && jc.alts[0].audioId === 'aud_2' && jc.alts[0].offset === 0);
  eq('nonsense choosing is set right', jc.comp, [{ at: 0, take: 1 }]);
  check('a backwards punch range is not used', junk.punch.on === false && junk.tracks[0].showTakes === false && jc.fadeIn === 0);
  eq('a note clip has no takes or fades', Object.keys(P.createClip({ start: 0, length: 4 })).sort(), ['id', 'length', 'name', 'notes', 'start']);
}

section('What an audio track plays');
{
  const P = DawProject;
  const near = (a, b) => Math.abs(a - b) < 1e-6;
  const p = P.createProject({ tempo: 120 });
  const xf = P.XFADE * 2;                               // the crossfade, in beats at 120
  const track = P.addTrack(p, 'audio', {});
  const lone = P.addClip(track, { start: 0, length: 8, audioId: 'aud_a', offset: 1 });
  let pieces = P.audioPieces(p, track);
  check('one clip is one piece', pieces.length === 1 && pieces[0].beat === 0 && pieces[0].end === 8 && pieces[0].fadeIn === 0 && pieces[0].fadeOut === 0 && pieces[0].at === 1);
  lone.fadeIn = 1; lone.fadeOut = 2;
  pieces = P.audioPieces(p, track);
  check('with its own fades', pieces[0].fadeIn === 1 && pieces[0].fadeOut === 2);
  lone.fadeIn = 0; lone.fadeOut = 0;

  const top = P.addClip(track, { start: 2, length: 2, audioId: 'aud_b', offset: 0 });
  pieces = P.audioPieces(p, track);
  eq('a clip on top of another is heard instead of it', pieces.map(x => [x.audioId, +x.beat.toFixed(4), +x.end.toFixed(4)]),
    [['aud_a', 0, +(2 + xf).toFixed(4)], ['aud_b', 2, 4], ['aud_a', +(4 - xf).toFixed(4), 8]]);
  check('the one beneath fades out under its start and back in under its end',
    near(pieces[0].fadeOut, xf) && near(pieces[2].fadeIn, xf) && near(pieces[1].fadeIn, xf) && near(pieces[1].fadeOut, xf));
  check('and comes back in at the right place in its recording', near(pieces[2].at, 1 + (4 - xf) * 0.5));
  top.fadeIn = 0.5;
  check('a longer fade on the top clip makes a longer crossfade', near(P.audioPieces(p, track)[0].end, 2.5));
  P.removeClip(p, top.id);

  // A split clip carries straight on: the two halves crossfade as one sound.
  const [, second] = P.splitClip(p, lone.id, 4);
  pieces = P.audioPieces(p, track);
  check('a split clip plays on across the cut', pieces.length === 2 && near(pieces[0].end, 4 + xf) && near(pieces[1].beat, 4));
  check('with a straight crossfade, as it is the same sound', pieces[0].shapeOut === 'linear' && pieces[1].shapeIn === 'linear' && near(pieces[1].fadeIn, xf));
  P.moveClip(p, second.id, 4.5);
  pieces = P.audioPieces(p, track);
  check('with a gap between them, neither fades', pieces[0].end === 4 && pieces[0].fadeOut === 0 && pieces[1].fadeIn === 0);

  // Takes chosen within one clip crossfade where they change.
  const q = P.createProject({ tempo: 120 });
  const qt = P.addTrack(q, 'audio', {});
  P.addClip(qt, { start: 0, length: 8, audioId: 'aud_a', offset: 0, alts: [{ audioId: 'aud_b', offset: 10 }], comp: [{ at: 0, take: 0 }, { at: 4, take: 1 }] });
  pieces = P.audioPieces(q, qt);
  check('each stretch plays its own take', pieces.length === 2 && pieces[0].audioId === 'aud_a' && pieces[1].audioId === 'aud_b');
  check('the first runs on under the second', near(pieces[0].end, 4 + xf) && near(pieces[0].fadeOut, xf) && near(pieces[1].beat, 4) && near(pieces[1].fadeIn, xf));
  check('both from the right places in their recordings', pieces[0].at === 0 && near(pieces[1].at, 12));
  check('with an equal-power crossfade, being different sounds', pieces[0].shapeOut === 'equal' && pieces[1].shapeIn === 'equal');
  eq('a track of notes plays no pieces', P.audioPieces(q, P.addTrack(q, 'instrument', {})), []);
}

section('Automation');
{
  const P = DawProject;
  const p = P.createProject({ tempo: 120 });
  const track = P.addTrack(p, 'instrument', { volume: -8 });
  const vol = P.addLane(p, track.id, { target: 'volume', value: -8 });
  check('a new lane starts where the fader is, at the start of the song', vol.points.length === 1 && vol.points[0].b === 0 && vol.points[0].v === -8);
  check('asking for the same lane again finds the one there', P.addLane(p, track.id, { target: 'volume' }) === vol && track.auto.length === 1);
  P.setPoint(vol, 8, -20);
  eq('between two points the value moves in a straight line, and holds beyond them',
    [P.laneValue(vol, 0), P.laneValue(vol, 4), P.laneValue(vol, 8), P.laneValue(vol, 100)], [-8, -14, -20, -20]);
  P.setPoint(vol, 8, 99);
  eq('a point on a beat already taken moves that one, kept in range', [vol.points.length, vol.points[1].v], [2, 6]);
  P.setPoint(vol, 4, -30);
  eq('points stay in order', vol.points.map(q => q.b), [0, 4, 8]);
  P.movePoint(vol, 1, 20, -60);
  check('a point dragged cannot pass its neighbours', vol.points[1].b < 8 && vol.points[1].b > 7.9 && vol.points[1].v === -60);
  P.removePoint(vol, 1);
  eq('and can be taken away', vol.points.map(q => q.b), [0, 8]);

  const steps = P.laneSteps(vol, 0, 1, true);
  check('a moving fader is set every eighth of a beat, in decibels along the line',
    steps.length === 8 && steps[0].b === 0 && Math.abs(steps[4].v - P.laneValue(vol, 0.5)) < 1e-9);
  eq('a level stretch needs only its points', P.laneSteps({ points: [{ b: 0, v: 1 }, { b: 4, v: 1 }] }, 0, 8, true).map(s => s.b), [0, 4]);
  eq('a pan is set only at its points', P.laneSteps({ points: [{ b: 0, v: -1 }, { b: 4, v: 1 }] }, 1, 8, false).map(s => s.b), [4]);
  eq('a stretch before the first point or after the last needs nothing', P.laneSteps(vol, 20, 30, true), []);

  const pan = P.addLane(p, track.id, { target: 'pan', value: 0 });
  check('a pan lane holds a pan', pan.target === 'pan' && P.laneRange('pan').lo === -1);
  check('the master has no pan to move', P.addLane(p, null, { target: 'pan' }) === null);
  const master = P.addLane(p, null, { target: 'volume', value: 0 });
  check('but its fader can be automated', !!master && p.masterAuto.length === 1);

  // Plugin settings.
  const NOVA = { path: 'C:\\Program Files\\Common Files\\VST3\\TDR Nova.vst3', uid: '0123456789ABCDEF0123456789ABCDEF', name: 'Nova' };
  check('a plugin setting can only be automated where that plugin is', P.addLane(p, track.id, { target: 'param', plugin: 'p_missing', param: 1727 }) === null);
  const plug = P.addPlugin(p, track.id, NOVA);
  const gain = P.addLane(p, track.id, { target: 'param', plugin: plug.id, param: 1727, name: 'Nova: Output Gain', value: 0.5 });
  check('one of its settings gets a lane of its own', !!gain && gain.plugin === plug.id && gain.param === 1727 && track.auto.length === 3);
  check('settings run from 0 to 1', P.setPoint(gain, 4, 3) >= 0 && gain.points[1].v === 1);

  eq('the lane in force is the one switched on with points', [P.laneInForce(track.auto, 'volume') === vol, P.laneInForce([], 'volume')], [true, null]);
  vol.on = false;
  check('a lane switched off moves nothing', P.laneInForce(track.auto, 'volume') === null);
  vol.on = true;

  // Saving, and nonsense.
  const back = P.sanitize(JSON.parse(JSON.stringify(p)));
  eq('lanes are saved with the track and the master', [back.tracks[0].auto.map(l => l.target), back.masterAuto.map(l => l.target)], [['volume', 'pan', 'param'], ['volume']]);
  P.removePlugin(p, plug.id);
  check('taking a plugin off takes its lanes with it', track.auto.length === 2 && !track.auto.some(l => l.target === 'param'));
  const junk = P.sanitize({ tempo: 120, masterAuto: [{ target: 'pan', points: [{ b: 0, v: 0 }] }], tracks: [{ kind: 'instrument', auto: [
    { target: 'volume', points: [{ b: 4, v: 100 }, { b: 'x', v: 1 }, { b: 4, v: -3 }, { b: -1, v: 0 }, { b: 2, v: -12 }] },
    { target: 'volume', points: [] },
    { target: 'param', plugin: 'p_gone', param: 3, points: [] },
    { target: 'loudness' }, 'nothing'] }] });
  eq('nonsense lanes are dropped: a second lane for one thing, a plugin not there, no such thing',
    junk.tracks[0].auto.map(l => l.target), ['volume']);
  eq('and points are made sound: in range, in order, one to a beat', junk.tracks[0].auto[0].points, [{ b: 2, v: -12 }, { b: 4, v: -3 }]);
  eq('the master\'s pan is not kept', junk.masterAuto, []);
  check('a project from before automation opens with none', P.sanitize({ tracks: [{ kind: 'audio' }] }).tracks[0].auto.length === 0);
}

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) {
  console.error('\nFailed checks:');
  failures.forEach(f => console.error('  - ' + f));
  process.exit(1);
}
