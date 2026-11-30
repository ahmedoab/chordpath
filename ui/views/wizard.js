/* ChordPath — ui/views/wizard.js
 * Starting a song. Nothing is written for the writer here: they choose the
 * key (that comes first, and it is the one thing that must be chosen), the
 * time signature, the tempo and a title, and if they like a feeling for the
 * ideas to lean towards. The song starts empty, and they go straight to
 * writing its first section.
 */
(function (global) {
  'use strict';

  const doc = global.document;
  const UI = () => global.UI;
  const F = () => global.Feelings;
  const Song = () => global.Song;
  const M = () => global.Meters;

  // Chords a guitarist can play without a barre.
  const OPEN = new Set(['C', 'D', 'E', 'G', 'A', 'Am', 'Dm', 'Em']);
  const STARTS = [
    { id: 'verse', name: 'One verse', roles: ['verse'] },
    { id: 'pair', name: 'Verse and chorus', roles: ['verse', 'chorus'] },
    { id: 'three', name: 'Verse, chorus, bridge', roles: ['verse', 'chorus', 'bridge'] },
  ];
  const TEMPOS = [[66, 'Slow'], [84, 'Easy'], [100, 'Walking'], [120, 'Up'], [144, 'Fast']];

  // pc: the key's note, 0–11, or null until one is chosen. Its name follows
  // the mode: the same note is D♭ major but C♯ minor.
  const state = {};
  function reset() {
    const inst = global.App && global.App.prefs && global.App.prefs.instrument;
    Object.assign(state, { pc: null, scale: 'major', meter: '4/4', tempo: 100, title: '', feelingId: null, start: 'verse',
      sound: inst === 'guitar' ? 'guitar' : state.sound || 'piano' });
  }
  reset();

  function root() { return doc.getElementById('wizardRoot'); }
  function esc(v) { return UI().esc(v); }
  function glyph(name) { return String(name).replace('#', '♯').replace(/^([A-G])b/, '$1♭'); }
  function keyFor(pc) { return global.Scales.keyName(pc, state.scale); }
  function chosenKey() { return state.pc == null ? null : keyFor(state.pc); }
  // A key's name in the chosen mode, with its other name after it: D♭ / C♯.
  function tonicLabel(pc) {
    const name = keyFor(pc);
    const other = [global.Scales.NOTE_NAMES_SHARP[pc], global.Scales.NOTE_NAMES_FLAT[pc]].find(n => n !== name);
    return other ? glyph(name) + ' / ' + glyph(other) : glyph(name);
  }

  function keyChords() {
    if (state.pc == null) return [];
    return global.Chords.diatonicChords(chosenKey(), state.scale, { sevenths: false });
  }

  function keyPanel() {
    if (state.pc == null) {
      return '<p class="meta start-wait">Choose a key to see the chords that live in it.</p>';
    }
    const chords = keyChords();
    const open = chords.filter(c => OPEN.has(c.shortName)).map(c => c.shortName);
    const scaleName = (global.Scales.getScaleMeta(state.scale) || {}).name || state.scale;
    return `
      <div class="start-key-info">
        <p><strong>${esc(glyph(chosenKey()))} ${esc(scaleName)}</strong> — the chords that live in it (click one to hear it):</p>
        <div class="start-chords">${chords.map((c, i) => `
          <button type="button" class="start-chord" data-chord="${i}" title="Hear ${esc(c.shortName)}"><span class="name">${esc(c.shortName)}</span><span class="roman">${esc(c.roman || '')}</span></button>`).join('')}</div>
        <p class="meta">${open.length >= 4
          ? `Good on guitar: ${esc(open.join(', '))} need no barre.`
          : open.length ? `On guitar, ${esc(open.join(', '))} ${open.length === 1 ? 'is' : 'are'} open; the rest want a barre or a capo.`
          : 'On guitar this key is all barre chords; a capo can bring it to open shapes.'}</p>
        <div class="start-row">
          <button type="button" class="ghost small" id="startHearKey" title="Its scale, then a few of its chords">▶ Hear the key</button>
          <span class="seg small" id="startSound" role="group" aria-label="Hear it on">
            <button type="button" data-sound="piano"${state.sound !== 'guitar' ? ' class="active"' : ''}>Piano</button>
            <button type="button" data-sound="guitar"${state.sound === 'guitar' ? ' class="active"' : ''}>Guitar</button>
          </span>
        </div>
        <p class="meta start-key-run">${esc(runWords())}</p>
      </div>`;
  }

  function render() {
    const meter = M().get(state.meter);
    const scaleOptions = global.Scales.SCALE_GROUPS.slice(0, 3).map(group => `
      <optgroup label="${esc(group.label)}">${group.ids.map(id => {
        const meta = global.Scales.getScaleMeta(id);
        return meta ? `<option value="${id}"${id === state.scale ? ' selected' : ''}>${esc(meta.name)}</option>` : '';
      }).join('')}</optgroup>`).join('');
    const feelings = Object.entries(F().groupedFeelings()).map(([group, list]) => `
      <div class="feel-group"><h4>${esc(group)}</h4>
        <div class="start-feelings">${list.map(f => `
          <button type="button" class="chip clickable${state.feelingId === f.id ? ' chosen' : ''}" data-feel="${f.id}" title="${esc(f.vibe)}">${esc(f.name)}</button>`).join('')}</div>
      </div>`).join('');

    root().innerHTML = `
      <div class="wizard start">
        <h3>Start a song</h3>
        <p class="meta">Choose the key first. Everything you write is yours: ChordPath plays it back, and offers ideas when you ask for them.</p>

        <section class="start-block" aria-labelledby="startKeyLabel">
          <h4 id="startKeyLabel">Key</h4>
          <div class="start-tonics" role="group" aria-label="Key">
            ${Array.from({ length: 12 }, (unused, pc) => `<button type="button" class="start-tonic${state.pc === pc ? ' chosen' : ''}" data-pc="${pc}" data-key="${esc(keyFor(pc))}">${esc(tonicLabel(pc))}</button>`).join('')}
          </div>
          <div class="start-row">
            <div class="seg" id="startMode">
              <button type="button" data-scale="major"${state.scale === 'major' ? ' class="active"' : ''}>Major</button>
              <button type="button" data-scale="natural_minor"${state.scale === 'natural_minor' ? ' class="active"' : ''}>Minor</button>
            </div>
            <label class="meta">or another colour <select id="startScale">${scaleOptions}</select></label>
          </div>
          <div id="startKeyInfo">${keyPanel()}</div>
        </section>

        <section class="start-block" aria-labelledby="startTimeLabel">
          <h4 id="startTimeLabel">Time signature</h4>
          <div class="start-meters" role="group" aria-label="Time signature">
            ${M().LIST.map(m => `<button type="button" class="start-meter${state.meter === m.id ? ' chosen' : ''}" data-meter="${m.id}" title="${esc(m.name)}">${esc(m.id)}</button>`).join('')}
          </div>
          <p class="start-feel">${esc(meter.feel)} <span class="meta">Count it: ${esc(meter.count)}.${meter.examples.length ? ' Heard in ' + esc(meter.examples.join(', ')) + '.' : ''}</span></p>
          <button type="button" class="ghost small" id="startHearTime">▶ Hear it</button>
        </section>

        <section class="start-block start-two">
          <div>
            <h4>Tempo</h4>
            <div class="start-row">
              <label class="chip chip-input">♩ <input id="startTempo" type="number" min="40" max="240" value="${esc(state.tempo)}" /> BPM</label>
              <span class="start-tempos">${TEMPOS.map(([bpm, name]) => `<button type="button" class="ghost small" data-tempo="${bpm}">${esc(name)}</button>`).join('')}</span>
            </div>
          </div>
          <div>
            <h4>Title</h4>
            <input id="startTitle" type="text" maxlength="60" placeholder="Untitled song" value="${esc(state.title)}" />
          </div>
        </section>

        <section class="start-block">
          <h4>Start with</h4>
          <div class="seg" id="startShape">
            ${STARTS.map(s => `<button type="button" data-start="${s.id}"${state.start === s.id ? ' class="active"' : ''}>${esc(s.name)}</button>`).join('')}
          </div>
          <p class="meta">Empty sections, for you to fill. You can add, move and remove sections any time.</p>
        </section>

        <details class="start-block start-feeling"${state.feelingId ? ' open' : ''}>
          <summary><h4>A feeling to aim for <span class="meta">(if you have one)</span></h4></summary>
          <p class="meta">Chord ideas will lean towards it. Nothing is written for you.</p>
          ${feelings}
        </details>

        <div class="wizard-nav">
          <button type="button" class="ghost" id="wzCancel">Cancel</button>
          <button type="button" class="primary" id="wzCreate"${state.pc != null ? '' : ' disabled title="Choose a key first"'}>Start writing</button>
        </div>
      </div>`;
    wire();
  }

  function wire() {
    const r = root();
    r.querySelectorAll('.start-tonic[data-pc]').forEach(b => b.addEventListener('click', () => { state.pc = parseInt(b.dataset.pc, 10); render(); }));
    r.querySelectorAll('#startMode [data-scale]').forEach(b => b.addEventListener('click', () => { state.scale = b.dataset.scale; render(); }));
    doc.getElementById('startScale').addEventListener('change', e => { state.scale = e.target.value; render(); });
    r.querySelectorAll('[data-meter]').forEach(b => b.addEventListener('click', () => { state.meter = b.dataset.meter; render(); }));
    r.querySelectorAll('[data-tempo]').forEach(b => b.addEventListener('click', () => { state.tempo = parseInt(b.dataset.tempo, 10); render(); }));
    doc.getElementById('startTempo').addEventListener('change', e => {
      const v = parseInt(e.target.value, 10);
      state.tempo = Number.isFinite(v) ? Math.max(40, Math.min(240, v)) : state.tempo;
      e.target.value = state.tempo;
    });
    doc.getElementById('startTitle').addEventListener('input', e => { state.title = e.target.value; });
    r.querySelectorAll('#startShape [data-start]').forEach(b => b.addEventListener('click', () => { state.start = b.dataset.start; render(); }));
    r.querySelectorAll('[data-feel]').forEach(b => b.addEventListener('click', () => {
      state.feelingId = state.feelingId === b.dataset.feel ? null : b.dataset.feel;
      render();
    }));
    const hearKey = doc.getElementById('startHearKey');
    if (hearKey) hearKey.addEventListener('click', hearTheKey);
    r.querySelectorAll('#startSound [data-sound]').forEach(b => b.addEventListener('click', () => {
      state.sound = b.dataset.sound;
      r.querySelectorAll('#startSound [data-sound]').forEach(x => x.classList.toggle('active', x === b));
    }));
    r.querySelectorAll('.start-chord[data-chord]').forEach(b => b.addEventListener('click', () => {
      const ch = keyChords()[parseInt(b.dataset.chord, 10)];
      if (!ch || !global.Audio) return;
      global.Audio.setInstrument(state.sound);
      global.Audio.previewChord(ch, 'smart', { style: state.sound === 'guitar' ? 'strum' : 'block' }).catch(() => {});
    }));
    doc.getElementById('startHearTime').addEventListener('click', hearTheTime);
    doc.getElementById('wzCancel').addEventListener('click', () => { stop(); global.Nav.go('songs'); });
    doc.getElementById('wzCreate').addEventListener('click', create);
  }

  function stop() { if (global.Audio) global.Audio.stop(); }

  // What makes each kind of key itself, as a few of its chords, by how far
  // each chord's root is above the home note: major's I–IV–V–I, natural
  // minor's falling ♭VI–♭VII, Dorian's bright IV, Mixolydian's ♭VII,
  // Lydian's II, Phrygian's ♭II.
  const KEY_RUNS = {
    major: [[0, 5, 7, 0], 'home, then IV and V pulling back to it'],
    natural_minor: [[0, 8, 10, 0], 'home, then ♭VI and ♭VII climbing back: the sound of natural minor'],
    harmonic_minor: [[0, 5, 7, 0], 'home, iv, then the major V that pulls hard back to it'],
    melodic_minor: [[0, 5, 7, 0], 'home, the major IV and V'],
    dorian: [[0, 5, 10, 0], 'home, then the major IV that makes Dorian brighter than minor'],
    mixolydian: [[0, 10, 5, 0], 'home, then ♭VII and IV: the rock and folk sound of Mixolydian'],
    lydian: [[0, 2, 7, 0], 'home, then the major II that gives Lydian its lift'],
    phrygian: [[0, 1, 10, 0], 'home, then the ♭II right above it that makes Phrygian dark'],
    locrian: [[0, 1, 0], 'home, unsettled, and ♭II above it'],
  };

  function keyRun() {
    const chords = keyChords();
    if (!chords.length) return { list: [], idx: [] };
    const run = (KEY_RUNS[state.scale] || KEY_RUNS.major)[0];
    const at = semi => chords.findIndex(c => ((c.rootPc - state.pc) % 12 + 12) % 12 === semi);
    let idx = run.map(at);
    if (idx.some(i => i < 0)) idx = [0, Math.min(3, chords.length - 1), Math.min(4, chords.length - 1), 0];
    return { list: idx.map(i => chords[i]), idx };
  }

  function runWords() {
    const run = keyRun();
    const what = (KEY_RUNS[state.scale] || [null, 'its home chord and a few others'])[1];
    return run.list.length ? `Plays the scale, then ${run.list.map(c => c.shortName).join(' – ')}: ${what}.` : '';
  }

  // The scale up an octave over the home chord, then the run above.
  function hearTheKey() {
    const run = keyRun();
    if (!run.list.length || !global.Audio) return;
    const chips = [...root().querySelectorAll('.start-chord[data-chord]')];
    const light = i => chips.forEach((c, j) => c.classList.toggle('playing', j === i));
    global.Audio.setInstrument(state.sound);
    global.Audio.playKey({
      tonicPc: state.pc,
      scale: global.Scales.getIntervals(state.scale),
      chords: run.list,
      tempo: Math.min(120, Math.max(72, state.tempo)),
      onChordStart: i => light(run.idx[i]),
      onDone: () => light(-1),
    }).catch(() => UI().toast('Audio could not start'));
  }

  // Two bars of the time signature: its plainest strum and groove, on the home chord.
  function hearTheTime() {
    if (!global.Audio) return;
    const meter = M().parse(state.meter);
    const home = global.Chords.buildChord(chosenKey() || 'C', state.scale === 'major' || !/minor|dorian|phrygian|aeolian|locrian/.test(state.scale) ? 'maj' : 'm');
    const pattern = global.Arrangements.makePlaybackPattern(M().defaultRhythm(meter), M().defaultGroove(meter), meter);
    global.Audio.playBacking([home, home], {
      tempo: state.tempo, voicing: 'smart', withBass: true, pattern, stepsPerChord: M().stepsPerBar(meter), metronome: false,
    }).catch(() => UI().toast('Audio could not start'));
  }

  function create() {
    if (state.pc == null) { UI().toast('Choose a key first'); return; }
    stop();
    const S = Song();
    const shape = STARTS.find(s => s.id === state.start) || STARTS[0];
    const song = S.createSong({
      title: state.title.trim() || 'Untitled song',
      key: chosenKey(), scale: state.scale, tempo: state.tempo,
      meter: M().parse(state.meter), feelingId: state.feelingId,
    });
    shape.roles.forEach(role => song.sections.push(S.createSection({ role })));
    S.autoNameSections(song);
    if (!global.Storage.saveProject(song)) { UI().toast('Could not save the song'); return; }
    UI().toast(`"${song.title}" started in ${glyph(song.key)} ${(global.Scales.getScaleMeta(song.scale) || {}).name || ''}`);
    reset();
    global.Nav.go('section', song.id, song.sections[0].id);
  }

  function enter() {
    reset();
    render();
  }

  global.Views = global.Views || {};
  global.Views.Wizard = { enter };
})(typeof window !== 'undefined' ? window : globalThis);
