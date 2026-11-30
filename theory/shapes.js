/* ChordPath — theory/shapes.js
 * Guitar chord shapes a hand can play.
 *
 * The shapes offered first are the ones in every chord book: the open
 * chords, and the movable grips (E, A and D shapes, the small F, the small
 * minor) slid to wherever the chord's root is. Each is checked note by note
 * against the chord and given its fingering. Only a chord no book grip fits
 * (a 13th, an altered chord) falls back to a search of the neck.
 *
 * Shapes are ranked by how hard they are to hold: how many fingers (a barre
 * is one finger), how far they stretch, whether a full barre is needed, a
 * muted string between played ones, how far up the neck, and whether the
 * root is in the bass.
 *
 * Beyond the best shape it offers the others to choose from, a simpler
 * chord that does the same job when even the best shape is hard, and a capo
 * that makes a whole section easier.
 */
(function (global) {
  'use strict';

  const TUNING = [40, 45, 50, 55, 59, 64];          // E2 A2 D3 G3 B3 E4, low to high
  const OPEN_PCS = TUNING.map(m => m % 12);
  const LAST_WINDOW = 12;                            // frets 12–15 is the highest reach searched
  const X = null;

  // The chord-book grips, as frets relative to the lowest string played (X:
  // not played). Slid up the neck they make the chord on every root; at the
  // nut many are the open chords. Each line names what it is in C or the open key.
  const GRIPS = [
    // E shape: root on the low E string
    [0, 2, 2, 1, 0, 0],   // major (E, F barre)
    [0, 2, 2, 0, 0, 0],   // minor
    [0, 2, 0, 1, 0, 0],   // 7
    [0, 2, 2, 1, 3, 0],   // 7 (E7 022130)
    [0, 2, 0, 0, 0, 0],   // m7
    [0, 2, 2, 0, 3, 0],   // m7 (Em7 022030)
    [0, 2, 1, 1, 0, 0],   // maj7 (Emaj7)
    [0, X, 1, 1, 0, X],   // maj7
    [0, 2, 2, 2, 0, 0],   // sus4
    [0, 2, 0, 2, 0, 0],   // 7sus4
    [0, 2, 2, 1, 2, 0],   // 6
    [0, 2, 2, 0, 2, 0],   // m6
    [0, 2, 2, 1, 0, 2],   // add9 (E 022102)
    [0, 2, 0, 1, 0, 2],   // 9
    [0, X, 0, 0, -1, X],  // m7♭5
    [0, X, -1, 0, -1, X], // dim7
    [0, 2, 2, X, X, X],   // power chord
    [0, 2, X, X, X, X],   // power chord, two strings
    // A shape: root on the A string
    [X, 0, 2, 2, 2, 0],   // major (A, B♭ barre)
    [X, 0, 2, 2, 1, 0],   // minor
    [X, 0, 2, 0, 2, 0],   // 7
    [X, 0, 2, 2, 2, 3],   // 7 (A7 x02223)
    [X, 0, 2, 0, 1, 0],   // m7
    [X, 0, 2, 2, 1, 3],   // m7 (Am7 x02213)
    [X, 0, 2, 1, 2, 0],   // maj7
    [X, 0, 2, 2, 0, 0],   // sus2
    [X, 0, 2, 2, 3, 0],   // sus4
    [X, 0, 2, 0, 3, 0],   // 7sus4
    [X, 0, 2, 2, 2, 2],   // 6
    [X, 0, 2, 2, 1, 2],   // m6
    [X, 0, 2, 4, 2, 0],   // add9 (A x02420)
    [X, 0, 1, 0, 1, X],   // m7♭5
    [X, 0, 1, 2, 1, 2],   // dim7
    [X, 0, 1, 2, 1, X],   // dim
    [X, 0, -1, 0, 0, 0],  // 9 (C9 x32333)
    [X, 0, -2, 0, 0, 0],  // m9 (Cm9 x31333)
    [X, 0, -1, 1, 0, X],  // maj9 (Cmaj9 x3243x)
    [X, 0, -1, 0, -2, 0], // 7 (B7 x21202)
    [X, 0, -1, -2, -2, X],// augmented (C+ x3211x)
    [X, 0, 2, X, X, X],   // power chord
    [X, 0, 2, 2, X, X],   // power chord with the octave
    // C shape: root on the A string, three frets up
    [X, 0, -1, -3, -2, -3], // major (C x32010)
    [X, 0, -1, 0, -2, -3],  // 7 (C7 x32310)
    [X, 0, -1, -3, -3, -3], // maj7 (Cmaj7 x32000)
    [X, 0, -1, -3, 0, -3],  // add9 (Cadd9 x32030)
    [X, 0, -1, -3, 0, 0],   // add9 (Cadd9 x32033)
    [X, 0, -1, -1, -2, -3], // 6 (C6 x32210)
    [X, 0, 0, -3, -2, -2],  // sus4 (Csus4 x33011)
    [X, 0, -3, -3, -3, -3], // maj9 (Cmaj9 x30000)
    // G shape: root on the low E string, three frets up
    [0, -1, -3, -3, -3, 0],  // major (G 320003)
    [0, -1, -3, -3, 0, 0],   // major (G 320033)
    [0, -1, -3, -3, -3, -2], // 7 (G7 320001)
    [0, -1, -3, -3, -3, -1], // maj7 (G 320002)
    [0, -1, -3, -3, -3, -3], // 6 (G6 320000)
    [0, -1, -3, -1, -3, 0],  // add9 (G 320203)
    // D shape: root on the D string
    [X, X, 0, 2, 3, 2],   // major
    [X, X, 0, 2, 3, 1],   // minor
    [X, X, 0, 2, 1, 2],   // 7
    [X, X, 0, 2, 1, 1],   // m7
    [X, X, 0, 2, 2, 2],   // maj7
    [X, X, 0, 2, 3, 0],   // sus2
    [X, X, 0, 2, 3, 3],   // sus4
    [X, X, 0, 2, 0, 2],   // 6
    [X, X, 0, 2, 0, 1],   // m6
    [X, X, 0, 1, 1, 1],   // m7♭5
    [X, X, 0, 1, 0, 1],   // dim7
    [X, X, 0, 2, 3, X],   // power chord
    // Small shapes on the top four strings
    [X, X, 0, -1, -2, -2], // major (small F xx3211)
    [X, X, 0, -2, -2, -2], // minor (small Fm xx3111)
    [X, X, 0, -1, -2, -3], // maj7 (Fmaj7 xx3210)
    [X, X, 0, -1, -2, 0],  // add9 (F xx3213)
    [X, X, 0, 0, -1, -2],  // minor (small Bm xx4432)
    [X, X, 0, 0, 0, -2],   // major (small B xx4442)
    [X, X, 0, -2, -1, -2], // 7 (small F7 xx1211 shape)
    [X, X, 0, 0, -2, -2],  // sus4 (small Fsus4 xx3311)
  ].map(g => g.map(v => (v == null ? null : v)));

  function fretsKey(frets) {
    // 'x32010'; with a fret of 10 or more the frets are separated: 'x-12-14-14-13-12'.
    const sep = frets.some(f => f >= 10) ? '-' : '';
    return frets.map(f => (f < 0 ? 'x' : String(f))).join(sep);
  }

  // Which of the chord's notes a shape must have, and which it may leave out.
  // The plain fifth can always go; an 11th or 13th chord may drop its 9th;
  // a dominant 11th is played without its third (it clashes with the 11th).
  function toneRoles(rootPc, intervals, relax) {
    const ivs = intervals.slice();
    const pcOf = iv => ((rootPc + iv) % 12 + 12) % 12;
    const all = new Set(ivs.map(pcOf));
    const optional = new Set();
    const has = iv => ivs.includes(iv);
    if (has(7) && all.size >= 3) optional.add(pcOf(7));
    const extended = has(17) || has(21);
    if (extended && has(14)) optional.add(pcOf(14));
    if (has(17) && has(4) && has(10)) optional.add(pcOf(4));
    if (has(21) && has(17)) optional.add(pcOf(17));
    if (relax >= 1) ivs.forEach(iv => { if (iv >= 12) optional.add(pcOf(iv)); });
    if (relax >= 2) ivs.forEach(iv => { if (![0, 3, 4, 9, 10, 11].includes(iv)) optional.add(pcOf(iv)); });
    const required = new Set([...all].filter(pc => !optional.has(pc)));
    const sig = [...new Set(ivs.map(iv => ((iv % 12) + 12) % 12))].sort((a, b) => a - b).join(',');
    const symmetric = sig === '0,3,6,9' || sig === '0,4,8';
    return { all, required, optional, rootPc: ((rootPc % 12) + 12) % 12, fifthPc: pcOf(7), symmetric };
  }

  // ── Fingering ─────────────────────────────────────────────────────────────
  // Which finger holds each fretted string, or null when one hand cannot.
  // The index may lie flat across several strings at the lowest fret (a
  // barre); another finger may lie across two or three neighbouring strings
  // at one fret (the ring finger in an A-shape barre). Fingers go up the
  // neck in order, at most one fret squeezed between neighbours.
  function finger(frets, fretted, minF, barre) {
    const tryUnits = merge => {
      const units = [];
      if (barre) units.push({ fret: minF, strings: fretted.filter(s => s >= barre.from && s <= barre.to && frets[s] === minF), barre: true });
      const rest = fretted.filter(s => !(barre && s >= barre.from && s <= barre.to && frets[s] === minF))
        .sort((a, b) => frets[a] - frets[b] || a - b);
      for (const s of rest) {
        const last = units[units.length - 1];
        if (merge && last && !last.barre && last.fret === frets[s] && last.strings[last.strings.length - 1] === s - 1 && last.strings.length < 3) {
          last.strings.push(s);
          last.mini = true;
        } else units.push({ fret: frets[s], strings: [s] });
      }
      const fingerOf = [0, 0, 0, 0, 0, 0];
      let next = 1;
      for (const u of units) {
        const f = Math.max(next, u.fret - minF);
        if (f > 4) return null;
        u.strings.forEach(s => { fingerOf[s] = f; });
        next = f + 1;
      }
      return { fingerOf, units, minis: units.filter(u => u.mini).length };
    };
    return tryUnits(false) || tryUnits(true);
  }

  // ── Judging one shape ─────────────────────────────────────────────────────
  // frets: six numbers, low E first, -1 for a string not played. Returns null
  // when the shape is wrong (a note outside the chord, a needed note missing)
  // or cannot be held by one hand.
  function judge(frets, roles, origin) {
    const sounding = [];
    for (let s = 0; s < 6; s++) if (frets[s] >= 0) sounding.push(s);
    const minStrings = roles.all.size <= 2 ? 2 : 3;
    if (sounding.length < minStrings) return null;

    const covered = new Set();
    for (const s of sounding) {
      const pc = (OPEN_PCS[s] + frets[s]) % 12;
      if (!roles.all.has(pc)) return null;
      covered.add(pc);
    }
    for (const pc of roles.required) if (!covered.has(pc)) return null;

    const lo = sounding[0], hi = sounding[sounding.length - 1];
    let inner = 0;
    for (let s = lo + 1; s < hi; s++) if (frets[s] < 0) inner++;
    if (inner > 1) return null;

    const fretted = sounding.filter(s => frets[s] > 0);
    const fretNums = fretted.map(s => frets[s]);
    const minF = fretNums.length ? Math.min(...fretNums) : 0;
    const maxF = fretNums.length ? Math.max(...fretNums) : 0;
    const span = maxF - minF;
    if (span > 3 && !(span === 4 && minF >= 7)) return null;

    // The index finger flat across every string from the lowest to the
    // highest one at the lowest fret; each string under it must be played
    // at that fret or above (an open or muted string breaks it). Players
    // barre only when the shape needs it.
    let barre = null;
    const atMin = fretted.filter(s => frets[s] === minF);
    if (atMin.length >= 2) {
      const from = atMin[0], to = atMin[atMin.length - 1];
      let ok = true;
      for (let s = from; s <= to; s++) if (frets[s] < minF) { ok = false; break; }
      if (ok) barre = { fret: minF, from, to };
    }
    let fing = finger(frets, fretted, minF, null);
    let useBarre = false;
    const withBarre = barre ? finger(frets, fretted, minF, barre) : null;
    const count = f => (f ? new Set(f.fingerOf.filter(Boolean)).size : 9);
    // Barre with the index when the fingers otherwise run out, or when a
    // finger would have to lie flat while others reach round it (x24442).
    if (!fing || (withBarre && (fing.minis || (count(fing) >= 4 && count(withBarre) < count(fing))))) {
      if (!withBarre) return null;
      fing = withBarre;
      useBarre = true;
    }
    const fingers = count(fing);
    if (fingers > 4) return null;

    // ── How hard it is ──
    let hard = fingers * 0.55;
    const width = useBarre ? barre.to - barre.from + 1 : 0;
    if (useBarre) hard += width >= 5 ? 2.2 : width === 4 ? 2.0 : 0.9;
    hard += fing.minis * 0.5;
    hard += [0, 0, 0.35, 1.5, 3][Math.min(4, span)];
    hard += inner * 2.5;
    hard += (5 - hi) * (roles.all.size <= 2 ? 0.1 : 0.7);   // treble strings to keep quiet (power chords always do)
    if (lo > 2) hard += (lo - 2) * 0.6;              // a top-strings-only chord
    if (minF > 3) hard += (minF - 3) * 0.45;         // further up the neck than most songs go
    // Two fingers on one fret, far apart, with a ringing string between
    // them: the hand twists to reach (x10331 for B flat).
    const byFret = {};
    fretted.forEach(s => { if (!(useBarre && frets[s] === minF)) (byFret[frets[s]] = byFret[frets[s]] || []).push(s); });
    Object.values(byFret).forEach(list => {
      if (list.length < 2) return;
      const a = list[0], b = list[list.length - 1];
      let ringing = false;
      for (let s = a + 1; s < b; s++) if (frets[s] === 0) ringing = true;
      if (b - a >= 3 && ringing) hard += 1.5;
    });

    // ── How it sounds ──
    let sound = 0;
    // The root in the bass, unless every note could be the root (°7, +).
    const bassPc = (OPEN_PCS[lo] + frets[lo]) % 12;
    if (bassPc !== roles.rootPc && !roles.symmetric) sound += bassPc === roles.fifthPc ? 1.2 : 2.5;
    sound += (6 - sounding.length) * 0.3;
    if (lo === 2) sound += 0.3;
    if (sounding.length <= 3 && roles.all.size >= 3) sound += 1.2;
    let missing = 0;
    roles.optional.forEach(pc => { if (!covered.has(pc)) missing++; });
    sound += missing * 0.4;
    // Open strings ring nicely by the nut; under a hand at fret 5 or above
    // they make an odd, unfamiliar voicing.
    const opens = sounding.filter(s => frets[s] === 0).length;
    if (minF >= 5) sound += opens * 0.7;
    else sound -= Math.min(3, opens) * 0.2;

    // Book grips first; a shape only the search found must be much easier to win.
    const cost = hard + sound + (origin === 'book' ? 0 : 2.5);

    return {
      frets: frets.slice(), key: fretsKey(frets), finger: fing.fingerOf, cost, hard,
      fingers, span, minFret: minF, maxFret: maxF, inner, minis: fing.minis,
      barre: useBarre ? { fret: barre.fret, from: barre.from, to: barre.to } : null,
      strings: sounding.length, opens, bassIsRoot: bassPc === roles.rootPc,
      missing: [...roles.all].filter(pc => !covered.has(pc)),
      origin: origin || 'search',
    };
  }

  // ── Finding them ──────────────────────────────────────────────────────────
  // Every book grip slid to each fret where it makes this chord. The C and
  // G shapes (a finger three frets below the root) are open chords only:
  // barred further up they are a stretch no songbook asks for.
  function fromGrips(roles, found) {
    for (const grip of GRIPS) {
      const low = Math.min(...grip.filter(v => v != null));
      const openOnly = low <= -3;
      for (let r = openOnly ? -low : 0; r <= (openOnly ? -low : LAST_WINDOW); r++) {
        const frets = grip.map(v => (v == null ? -1 : v + r));
        if (frets.some((f, s) => grip[s] != null && f < 0) || frets.some(f => f > 15)) continue;
        const key = fretsKey(frets);
        if (found.has(key)) continue;
        const shape = judge(frets, roles, 'book');
        if (shape) found.set(key, shape);
      }
    }
  }

  // Every way to sound the chord with the hand in one place on the neck.
  function fromSearch(roles, found) {
    for (let base = 1; base <= LAST_WINDOW; base++) {
      const options = TUNING.map((open, s) => {
        const list = [-1];
        if (roles.all.has(OPEN_PCS[s])) list.push(0);
        for (let f = base; f <= base + 3; f++) if (roles.all.has((OPEN_PCS[s] + f) % 12)) list.push(f);
        return list;
      });
      const frets = [0, 0, 0, 0, 0, 0];
      (function walk(s) {
        if (s === 6) {
          const key = fretsKey(frets);
          if (found.has(key)) return;
          const shape = judge(frets, roles, 'search');
          if (shape) found.set(key, shape);
          return;
        }
        for (const f of options[s]) { frets[s] = f; walk(s + 1); }
      })(0);
    }
  }

  const cache = new Map();
  let preferred = {};

  function chordKey(rootPc, intervals) { return (((rootPc % 12) + 12) % 12) + ':' + intervals.join(','); }

  // Every playable shape for the chord, easiest first (a handful, each a
  // different grip or place on the neck). When no shape can hold all of a
  // big chord, the colour beyond the seventh is let go, then everything but
  // the shell; such shapes list what they leave out.
  function all(rootPc, intervals) {
    const key = chordKey(rootPc, intervals);
    if (cache.has(key)) return cache.get(key);
    let list = [];
    for (let relax = 0; relax <= 2 && !list.length; relax++) {
      const roles = toneRoles(rootPc, intervals, relax);
      const found = new Map();
      fromGrips(roles, found);
      fromSearch(roles, found);
      list = [...found.values()].sort((a, b) => a.cost - b.cost);
    }
    // The others offered are real alternatives: nothing much harder than the
    // best, and a shape only the search found only while book grips are few.
    const picked = [];
    const hasBook = list.some(s => s.origin === 'book');
    for (const s of list) {
      if (picked.length >= 5) break;
      if (picked.length && s.cost > picked[0].cost + 3.5) break;
      if (picked.length && s.origin === 'search' && hasBook) continue;
      if (!picked.some(p => sameGrip(p, s))) picked.push(s);
    }
    cache.set(key, picked);
    if (cache.size > 400) cache.delete(cache.keys().next().value);
    return picked;
  }

  // The same grip, near enough: in the same place, held the same way,
  // differing by one string. (Leaving out the string that needed the barre
  // is a different, easier grip: xx4432 beside x24432.)
  function sameGrip(a, b) {
    let diff = 0;
    for (let s = 0; s < 6; s++) if (a.frets[s] !== b.frets[s]) diff++;
    return diff <= 1 && !!a.barre === !!b.barre && a.fingers === b.fingers;
  }

  // The shape to show: the writer's own choice for this chord if they made
  // one, otherwise the easiest.
  function best(rootPc, intervals) {
    const list = all(rootPc, intervals);
    const mine = preferred[chordKey(rootPc, intervals)];
    return (mine && list.find(s => s.key === mine)) || list[0] || null;
  }

  function choose(rootPc, intervals, key) {
    const k = chordKey(rootPc, intervals);
    if (key) preferred[k] = key; else delete preferred[k];
  }
  function setPreferred(map) { preferred = Object.assign({}, map || {}); }
  function getPreferred() { return Object.assign({}, preferred); }

  // The shape in the old findChordShape form: a window start and one
  // { fret, pc, finger } (or null) per string.
  function legacy(shape) {
    if (!shape) return null;
    return {
      base: shape.maxFret <= 4 ? 0 : shape.minFret,
      shape: shape.frets.map((f, s) => (f < 0 ? null : { fret: f, pc: (OPEN_PCS[s] + f) % 12, finger: shape.finger[s] })),
      played: shape.strings,
      score: -shape.cost,
      barre: shape.barre,
      key: shape.key,
    };
  }

  // The notes the shape sounds, low to high, as MIDI numbers.
  function midi(shape) {
    if (!shape) return [];
    return shape.frets.map((f, s) => (f < 0 ? null : TUNING[s] + f)).filter(m => m != null);
  }

  // ── Saying how hard it is ────────────────────────────────────────────────
  // 'easy' (open, or no full barre and three fingers at most), 'medium', 'hard'.
  function ease(shape) {
    if (!shape) return 'hard';
    const fullBarre = shape.barre && shape.barre.to - shape.barre.from >= 4;
    if (shape.inner || shape.span >= 3 || (fullBarre && shape.fingers >= 4)) return 'hard';
    if (fullBarre || shape.fingers >= 4 || (shape.barre && shape.minFret > 3)) return 'medium';
    return 'easy';
  }

  const STRING_NAMES = ['low E', 'A', 'D', 'G', 'B', 'high e'];
  function describe(shape) {
    if (!shape) return '';
    const bits = [];
    if (!shape.fingers) bits.push('all open strings');
    else if (shape.barre) {
      const width = shape.barre.to - shape.barre.from + 1;
      bits.push(width >= 5 ? `barre at fret ${shape.barre.fret}`
        : `first finger flat across the ${STRING_NAMES[shape.barre.from]} to ${STRING_NAMES[shape.barre.to]} strings at fret ${shape.barre.fret}`);
    } else if (shape.maxFret <= 4) bits.push(shape.opens ? 'open position' : 'near the nut');
    else bits.push(`up at fret ${shape.minFret}`);
    if (shape.fingers) bits.push(`${shape.fingers} finger${shape.fingers === 1 ? '' : 's'}`);
    if (shape.minis) bits.push('one finger flat across neighbouring strings');
    if (shape.span >= 3) bits.push(`a stretch over ${shape.span + 1} frets`);
    if (shape.inner) bits.push('one string in the middle kept quiet');
    return bits.join(', ');
  }

  // ── Easier ways round a hard chord ───────────────────────────────────────
  // A simpler chord that does the same job: the colour on top dropped, one
  // step at a time, until a shape is clearly easier.
  const SIMPLER = {
    maj9: 'maj7', maj13: 'maj9', maj7s11: 'maj7', maj7: 'maj',
    '9': '7', '11': '7sus4', '13': '9', '13b9': '7b9', '7b9': '7', '7s9': '7', '7s11': '7', '7alt': '7',
    '7b5': '7', '7s5': '7', '7sus4': 'sus4',
    m9: 'm7', m11: 'm9', m13: 'm9', mMaj9: 'mMaj7', mMaj7: 'm', m7: 'm', m6: 'm', madd9: 'm',
    '6/9': '6', '6': 'maj', add9: 'maj', add11: 'maj', augMaj7: 'aug', so_what: 'm7', quartal: 'sus4',
  };
  const LOSES = {
    maj9: 'the 9th on top', maj13: 'the 13th', maj7s11: 'the ♯11', maj7: 'the major 7th’s dreaminess',
    '9': 'the 9th', '11': 'the 11th', '13': 'the 13th', '13b9': 'the 13th', '7b9': 'the ♭9 bite', '7s9': 'the ♯9 grit',
    '7s11': 'the ♯11', '7alt': 'the altered tones', '7b5': 'the ♭5', '7s5': 'the ♯5', '7sus4': 'the 7th',
    m9: 'the 9th', m11: 'the 11th', m13: 'the 13th', mMaj9: 'the 9th', mMaj7: 'the major 7th’s tension',
    m7: 'the soft 7th', m6: 'the 6th', madd9: 'the 9th', '6/9': 'the 9th', '6': 'the 6th', add9: 'the 9th’s shimmer',
    add11: 'the 11th', augMaj7: 'the 7th', so_what: 'the stacked fourths', quartal: 'the stacked fourths',
  };

  function simpler(chord) {
    const C = global.Chords;
    if (!C || !chord) return null;
    const own = best(chord.rootPc, chord.intervals);
    if (own && ease(own) === 'easy') return null;
    let q = chord.quality;
    const lost = [];
    for (let step = 0; step < 4 && SIMPLER[q]; step++) {
      lost.push(LOSES[q] || 'some colour');
      q = SIMPLER[q];
      const next = C.buildChord(chord.root, q, { preferFlats: chord.preferFlats });
      const shape = all(next.rootPc, next.intervals)[0];
      const RANK = { easy: 0, medium: 1, hard: 2 };
      const easierToHold = !own || RANK[ease(shape)] < RANK[ease(own)] || own.cost - shape.cost >= 1.2;
      if (shape && easierToHold && ease(shape) !== 'hard') {
        return { chord: next, shape, loses: lost.join(' and ') };
      }
    }
    return null;
  }

  // A capo that makes these chords easier to hold, all together: the shapes
  // are those of a lower key, and the capo brings them back up to pitch.
  function capo(chords) {
    const C = global.Chords, S = global.Scales;
    const list = [];
    const seen = new Set();
    (chords || []).forEach(ch => {
      const k = ch.rootPc + ':' + ch.quality;
      if (!seen.has(k)) { seen.add(k); list.push(ch); }
    });
    if (!list.length || !C || !S) return null;
    const total = shift => list.reduce((sum, ch) => {
      const s = all(ch.rootPc - shift, ch.intervals)[0];
      return sum + (s ? s.cost : 12);
    }, 0);
    const without = total(0);
    let bestShift = 0, bestTotal = without;
    // A capo low on the neck is the usual choice: each fret higher has to earn its place.
    for (let c = 1; c <= 7; c++) {
      const t = total(c) + (c - 1) * 0.6;
      if (t < bestTotal - 0.01) { bestTotal = t; bestShift = c; }
    }
    if (!bestShift || without - bestTotal < Math.max(2, without * 0.2)) return null;
    const hardNow = list.filter(ch => ease(all(ch.rootPc, ch.intervals)[0]) !== 'easy').length;
    if (!hardNow) return null;
    return {
      capo: bestShift,
      shapes: list.map(ch => S.noteName(((ch.rootPc - bestShift) % 12 + 12) % 12, false) + (C.QUALITIES[ch.quality] ? C.QUALITIES[ch.quality].short : '')),
      chords: list.map(ch => ch.shortName),
      hardNow,
    };
  }

  global.Shapes = {
    TUNING, GRIPS, all, best, choose, setPreferred, getPreferred, legacy, midi, ease, describe, simpler, capo,
    chordKey, fretsKey, judge, toneRoles,
  };
})(typeof window !== 'undefined' ? window : globalThis);
