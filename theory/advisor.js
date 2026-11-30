/* ChordPath — theory/advisor.js
 * The chord advisor: which chord could go here, and what it would do to the
 * song. It weighs a chord against the whole song, not just the chord before:
 *
 *   - Where it falls. Songs move in phrases (most often four bars), and a
 *     section of two phrases is a question and an answer: the first phrase
 *     ends open, the second closes; a verse hands over to what follows it,
 *     a pre-chorus holds its breath, a chorus comes home, a bridge goes
 *     somewhere new and leads back (Everett's statement–restatement–
 *     departure–conclusion; the verse, pre-chorus, chorus and bridge roles
 *     as popular-music theory describes them).
 *   - What listeners expect. How often each chord follows another in rock
 *     and pop, from de Clercq & Temperley's corpus analysis of 100 songs
 *     ("A corpus analysis of rock harmony", Popular Music 30/1, 2011): IV is
 *     the commonest chord either side of home, then V and ♭VII; the commonest
 *     ways home are IV–V–I, V–IV–I, ♭VII–IV–I and vi–IV–I. An expected move
 *     settles; a rare one surprises, and surprise is where much of music's
 *     emotion comes from (Huron, Sweet Anticipation, 2006) — so how much
 *     surprise a moment wants depends on where it is and what it is for.
 *   - What it does to the feeling: how far from home it sits and how much it
 *     pulls (tension), whether it is lighter or darker than what came before
 *     (the major/minor colour and which side of the key it comes from), and
 *     whether it fits the feeling the writer chose for the section.
 *   - The rest of the song: whether the chord is new to the song or heard
 *     already, what the other sections do at this point, the chord the next
 *     section starts on, and whether the section is starting to rock back
 *     and forth between two chords.
 *   - Where it leads: the best way on to the end of the phrase from it.
 *
 * Every suggestion says, in plain words, what it would do here.
 */
(function (global) {
  'use strict';

  const S = () => global.Scales;
  const Ch = () => global.Chords;
  const Pr = () => global.Progressions;
  const Em = () => global.Emotions;
  const Fe = () => global.Feelings;
  const Sg = () => global.Song;

  // ── What listeners expect ────────────────────────────────────────────────
  // Chord-to-chord counts by root, relative to the key's home note, from
  // de Clercq & Temperley (2011), table 3. Rows: the chord before; columns:
  // the chord after. Order: I ♭II II ♭III III IV ♯IV V ♭VI VI ♭VII VII.
  const ROOTS = ['I', '♭II', 'II', '♭III', 'III', 'IV', '♯IV', 'V', '♭VI', 'VI', '♭VII', 'VII'];
  const TRANSITIONS = [
    [0, 25, 132, 94, 44, 1052, 2, 710, 104, 302, 470, 16],
    [31, 0, 0, 2, 0, 0, 0, 0, 0, 0, 12, 0],
    [120, 1, 0, 2, 20, 58, 0, 97, 0, 24, 10, 0],
    [50, 6, 6, 0, 0, 64, 2, 2, 67, 0, 41, 0],
    [16, 0, 39, 0, 0, 46, 0, 6, 0, 60, 3, 4],
    [1162, 14, 30, 98, 45, 0, 4, 514, 57, 72, 90, 4],
    [7, 0, 0, 0, 0, 6, 0, 10, 0, 0, 0, 0],
    [788, 0, 36, 6, 17, 392, 4, 0, 6, 191, 48, 0],
    [208, 0, 1, 20, 0, 22, 6, 22, 0, 10, 78, 0],
    [144, 0, 87, 0, 32, 260, 0, 124, 21, 0, 3, 0],
    [386, 0, 0, 11, 2, 188, 2, 26, 114, 6, 0, 0],
    [18, 0, 0, 0, 12, 0, 4, 0, 0, 3, 0, 0],
  ];
  // How often a chord on each root appears at all (their table 2). The
  // minor-key figures are an estimate for songs in minor, where ♭III, ♭VI and
  // ♭VII belong to the key; the corpus itself is mostly in major.
  const ROOT_SHARE = {
    major: [0.328, 0.005, 0.036, 0.026, 0.019, 0.226, 0.003, 0.163, 0.040, 0.072, 0.081, 0.004],
    minor: [0.30, 0.01, 0.025, 0.11, 0.005, 0.13, 0.003, 0.11, 0.13, 0.01, 0.16, 0.007],
  };
  // The commonest three-chord ways home (their table 7), by the two chords
  // before I: 'IV>V' is IV–V–I.
  const WAYS_HOME = { '5>7': 352, '7>5': 292, '10>5': 146, '9>5': 126, '10>8': 103, '3>8': 66, '2>7': 63, '8>10': 60, '7>9': 42, '5>10': 39 };

  // P(next root | previous root), smoothed toward how common each root is.
  function expectProb(prevRel, nextRel, minor) {
    const row = TRANSITIONS[prevRel];
    const total = row.reduce((a, b) => a + b, 0);
    const share = (minor ? ROOT_SHARE.minor : ROOT_SHARE.major)[nextRel];
    let count = row[nextRel];
    // In minor the corpus undercounts the key's own ♭III, ♭VI and ♭VII moves.
    if (minor && [3, 8, 10].includes(nextRel) && [0, 3, 5, 7, 8, 10].includes(prevRel)) count = Math.max(count, total * 0.12);
    const alpha = 30;
    return (count + alpha * share) / (total + alpha);
  }

  function rel(chord, tonicPc) { return (((chord.rootPc - tonicPc) % 12) + 12) % 12; }
  function isMinorScale(scale) { return /minor|aeolian|dorian|phrygian|locrian/.test(scale || ''); }
  function specOf(ch) { return ch.root + ':' + ch.quality; }
  function sameChord(a, b) { return !!a && !!b && a.rootPc === b.rootPc && a.quality === b.quality; }
  function pcsOf(ch) { return new Set(ch.intervals.map(iv => (ch.rootPc + iv) % 12)); }
  function isMinorQ(q) { return /^m(?!aj)/.test(q) && q !== 'm7b5'; }
  function isMajorQ(q) { return ['maj', 'maj7', 'maj9', 'maj13', '6', '6/9', 'add9', '7', '9', '13', 'maj7s11', '11', 'pow'].includes(q); }

  // ── One chord in the key ─────────────────────────────────────────────────
  // tension (0–10): how far from home it sits (how rare a chord on that root
  // is, and how many of its notes are outside the key) and how much it pulls
  // to resolve (a dominant's leading note, a seventh, a suspension).
  // brightness (about -4 to 4): its major or minor colour, and which side of
  // the key it leans to (the sharp side lifts, the flat side darkens).
  const PULL = {
    '7': 1.4, '9': 1.2, '13': 1.2, '11': 0.9, '7b9': 2.4, '7s9': 2.2, '7s11': 1.8, '7alt': 2.8, '13b9': 2.4, '7b5': 2, '7s5': 2,
    dim: 2, dim7: 2.6, m7b5: 1.8, aug: 2.2, augMaj7: 2.2, sus4: 1, '7sus4': 1.3, sus2: 0.3,
    maj7: 0.3, m7: 0.3, m9: 0.4, maj9: 0.4, mMaj7: 1.5, mMaj9: 1.5, add9: 0.2, madd9: 0.3, '6': 0.2, m6: 0.6, '6/9': 0.3, maj7s11: 0.7, aug6: 2.4,
  };
  const FIFTHS_OF = [0, -5, 2, -3, 4, -1, 6, 1, -4, 3, -2, 5];   // semitones above home → place on the line of fifths

  function describe(ch, ctx) {
    const key = specOf(ch);
    if (ctx.cache.has(key)) return ctx.cache.get(key);
    const r = rel(ch, ctx.tonicPc);
    const share = (ctx.minor ? ROOT_SHARE.minor : ROOT_SHARE.major)[r];
    const rarity = Math.log2(ROOT_SHARE[ctx.minor ? 'minor' : 'major'][0] / share);  // 0 at home
    const pcs = pcsOf(ch);
    let outside = 0;
    pcs.forEach(pc => { if (!ctx.scalePcs.has(pc)) outside++; });
    let pull = PULL[ch.quality] || 0;
    // A major chord a fifth above home, or a seventh chord leaning on a
    // chord a fifth below it, pulls hard.
    if (r === 7 && isMajorQ(ch.quality)) pull += 1.1;
    if (ch.category === 'secondary' || ch.category === 'tt-sub') pull += 0.8;
    const tension = Math.max(0, Math.min(10, (rarity * 0.9 + outside * 0.9 + pull) * 1.15));
    // Brightness: where the chord's notes sit on the line of fifths against
    // the home chord's, plus its colour.
    const rootF = FIFTHS_OF[r];
    const tones = ch.intervals.map(iv => {
      const n = ((iv % 12) + 12) % 12;
      return rootF + ({ 0: 0, 1: -5, 2: 2, 3: -3, 4: 4, 5: -1, 6: 6, 7: 1, 8: -4, 9: 3, 10: -2, 11: 5 })[n];
    });
    const homeTones = ctx.minor ? [0, -3, 1] : [0, 4, 1];
    const mean = a => a.reduce((x, y) => x + y, 0) / a.length;
    const colour = isMinorQ(ch.quality) ? -1 : ch.quality === 'dim' || ch.quality === 'dim7' || ch.quality === 'm7b5' ? -1.4 : /sus/.test(ch.quality) ? -0.2 : 0.8;
    const brightness = Math.max(-4, Math.min(4, (mean(tones) - mean(homeTones)) * 0.45 + colour));
    const home = r === 0 && (ctx.minor ? isMinorQ(ch.quality) || ch.quality === 'pow' || /sus/.test(ch.quality) : !isMinorQ(ch.quality) && ch.quality !== 'dim');
    const out = { r, tension, brightness, pull, outside, home, pcs, rarity };
    ctx.cache.set(key, out);
    return out;
  }

  // How a change from one chord to another goes: how expected it is (bits of
  // surprise), the notes the two share, and the cadence it makes.
  function move(a, b, ctx, before) {
    const da = describe(a, ctx), db = describe(b, ctx);
    const p = expectProb(da.r, db.r, ctx.minor);
    let bits = -Math.log2(p);
    // A root heard often but in an odd colour still surprises.
    if (db.outside > 0 && b.category !== 'diatonic') bits += 0.6 * db.outside;
    const shared = [...db.pcs].filter(pc => da.pcs.has(pc)).length;
    let cadence = null;
    if (db.home) {
      if (da.r === 7) cadence = 'authentic';
      else if (da.r === 5) cadence = 'plagal';
      else if (da.r === 10) cadence = 'backdoor';
      else if (da.r === 8) cadence = 'aeolian';
      else if (da.r === 1) cadence = 'phrygian';
      if (before && WAYS_HOME[describe(before, ctx).r + '>' + da.r]) bits -= 0.8;
    } else if (db.r === 7 && isMajorQ(b.quality)) cadence = 'half';
    else if (da.r === 7 && db.r === 9) cadence = 'deceptive';
    return { bits: Math.max(0, bits), shared, cadence };
  }

  // ── The shape of the section ─────────────────────────────────────────────
  // How many chords make a phrase (four bars), how long the section is meant
  // to be (two phrases, or more if already longer), and where this slot falls.
  const ROLE_NAMES = { intro: 'intro', verse: 'verse', prechorus: 'pre-chorus', chorus: 'chorus', bridge: 'bridge', outro: 'outro' };

  function plan(song, section, slot, mode) {
    const S_ = Sg();
    const meter = S_.sectionMeter(song, section);
    const bar = S_.barQuarters(meter);
    const beats = S_.chordBeats(song, section);
    const perBar = bar / beats;                                   // chords in a bar (½ when a chord lasts two)
    const phraseLen = Math.max(2, Math.round(4 * perBar));        // chords in a four-bar phrase
    const have = (section.progSpecs || []).length;
    const filled = mode === 'replace' ? have : have + 1;
    let sectionLen = Math.max(phraseLen * 2, Math.ceil(filled / phraseLen) * phraseLen);
    if (section.role === 'intro' || section.role === 'outro') sectionLen = Math.max(phraseLen, Math.ceil(filled / phraseLen) * phraseLen);
    const pos = slot % phraseLen;
    const phrase = Math.floor(slot / phraseLen);
    const phrases = sectionLen / phraseLen;
    const idx = song.sections.indexOf(section);
    const next = idx >= 0 ? song.sections.slice(idx + 1).find(s => (s.progSpecs || []).length) || song.sections[idx + 1] || null : null;
    const prev = idx > 0 ? song.sections.slice(0, idx).reverse().find(s => (s.progSpecs || []).length) || null : null;
    const peers = song.sections.filter(s => s !== section && s.role === section.role && (s.progSpecs || []).length);
    return {
      slot, pos, phrase, phrases, phraseLen, sectionLen, perBar,
      bar: Math.floor(slot / Math.max(perBar, 1e-9) + 1e-9) + 1,
      bars: Math.round(sectionLen / perBar),
      isPhraseStart: pos === 0,
      isPhraseEnd: pos === phraseLen - 1,
      isFirst: slot === 0,
      isLast: slot === sectionLen - 1,
      answering: phrase % 2 === 1,                                 // the second (answering) phrase of a pair
      departure: phrases >= 4 && phrase === phrases - 2,           // the third of four phrases
      role: section.role || 'verse',
      next, prev, peer: peers[0] || null,
    };
  }

  // The tension the section's shape wants at a point (0 at its start, 1 at
  // its end), nudged by the feeling's own shape.
  const ROLE_CURVE = {
    intro: x => 1.0 + 0.4 * x,
    verse: x => 1.2 + 1.4 * x,
    prechorus: x => 2.0 + 2.6 * x,
    chorus: x => 2.2 - 1.6 * x,
    bridge: x => 3.0 + 0.6 * x,
    outro: x => 1.4 - 1.2 * x,
  };
  function wantedTension(pl, feeling) {
    const x = pl.sectionLen > 1 ? pl.slot / (pl.sectionLen - 1) : 0;
    let t = (ROLE_CURVE[pl.role] || ROLE_CURVE.verse)(x);
    const shape = feeling && feeling.tensionShape;
    if (shape === 'build') t += 1.0 * x;
    if (shape === 'unresolved') t += 0.5 + 0.4 * x;
    if (shape === 'resolve') t -= 0.6 * x;
    const e = feeling && Em().getEmotion(feeling.emotionId);
    if (e) t += { low: -0.4, mid: 0.2, high: 1.0, rising: 0.7 * x, falling: -0.7 * x }[e.tension] || 0;
    // A phrase starts settled; where it ends is for the form to decide.
    if (pl.isPhraseStart) t -= 1.0;
    return Math.max(0, Math.min(8, t));
  }

  // ── Scoring one candidate ────────────────────────────────────────────────
  // Returns the parts of its score and the reasons behind them. `before` is
  // the section's chords up to the slot; `after` is the chord that follows
  // the slot when changing a chord in the middle.
  function judge(cand, before, after, pl, ctx) {
    const d = describe(cand, ctx);
    const last = before[before.length - 1] || null;
    const last2 = before[before.length - 2] || null;
    const reasons = [];
    const say = (weight, text, tag) => reasons.push({ weight, text, tag });
    const parts = { form: 0, expect: 0, feeling: 0, variety: 0, song: 0, smooth: 0 };
    const roleName = ROLE_NAMES[pl.role] || 'section';
    const next = pl.isLast && pl.next ? ctx.firstOf(pl.next) : null;
    const nextName = pl.next ? pl.next.name : '';

    // What it does after the chord before.
    let mv = null;
    if (last) {
      mv = move(last, cand, ctx, last2);
      parts.smooth += Math.min(2, mv.shared) * 0.35 - Math.max(0, Pr().vlDistance(last, cand) - 4) * 0.08;
      if (mv.shared >= 2) say(0.4, 'Keeps notes from the chord before, so the change is smooth.', 'smooth');
    } else if (pl.prev) {
      // Out of the section before. Staying on its last chord is natural here
      // (a chorus ends on I, the next verse starts on I).
      const from = ctx.lastOf(pl.prev);
      if (from) mv = sameChord(from, cand) ? { bits: describe(cand, ctx).home ? 1.5 : 3.2, shared: 3, cadence: null } : move(from, cand, ctx, null);
    }

    // ── Where it falls ──
    const surpriseWanted = pl.role === 'bridge' || pl.departure ? 3.3 : pl.role === 'prechorus' ? 2.9 : pl.isPhraseEnd ? 2.2 : 2.6;
    if (mv) {
      // Expected moves suit most places; a bridge or a departure wants more surprise.
      const off = mv.bits - surpriseWanted;
      parts.expect += off > 0 ? -off * 0.45 : off * 0.15;
      if (mv.bits <= 2.2 && last) say(0.3, `${ROOTS[describe(last, ctx).r]} to ${ROOTS[d.r]} is one of the moves listeners know best.`, 'familiar');
      else if (mv.bits >= 4.5) say(pl.role === 'bridge' || pl.departure ? 0.9 : 0.4, 'A rare move, so it will stand out.', 'surprise');
    }

    if (pl.isFirst) {
      const startsHome = d.home;
      const prevLast = pl.prev ? ctx.lastOf(pl.prev) : null;
      if (prevLast && sameChord(prevLast, cand) && !startsHome) {
        parts.form -= 0.7; say(-0.5, `Starts on the chord the ${pl.prev.name} ended on, which blurs the change of section.`, 'form');
      }
      if (pl.role === 'verse' || pl.role === 'intro') {
        if (startsHome) { parts.form += 1.2; say(0.8, `Opens the ${roleName} at home, so it starts settled.`, 'form'); }
      } else if (pl.role === 'chorus') {
        const verse = ctx.song.sections.find(s => s.role === 'verse' && (s.progSpecs || []).length);
        const verseStart = verse ? ctx.firstOf(verse) : null;
        if (verseStart && sameChord(verseStart, cand) && !startsHome) parts.form -= 0.4;
        if (verseStart && describe(verseStart, ctx).home && !startsHome && [5, 9, 3, 8, 10].includes(d.r)) {
          parts.form += 0.9; say(0.9, 'Starts the chorus somewhere the verse did not, so it feels like arriving in a new room.', 'form');
        } else if (startsHome) { parts.form += 0.9; say(0.7, 'Starts the chorus at home: a strong, clear arrival.', 'form'); }
      } else if (pl.role === 'prechorus') {
        if (!startsHome && [2, 5, 9, 8, 3].includes(d.r)) { parts.form += 1; say(0.8, 'Steps away from home to start the climb to the chorus.', 'form'); }
        if (startsHome) parts.form -= 0.6;
      } else if (pl.role === 'bridge') {
        if (!startsHome) { parts.form += 1; say(0.8, 'Starts away from home, which is what a bridge is for.', 'form'); } else parts.form -= 1;
      } else if (pl.role === 'outro' && startsHome) parts.form += 0.6;
    } else if (pl.isPhraseStart && pl.answering) {
      // The answering phrase often begins as the first one did.
      const echo = before[pl.slot - pl.phraseLen];
      if (echo && sameChord(echo, cand) && !pl.departure) { parts.form += 0.8; say(0.7, 'Begins the second phrase the way the first began, so it answers it.', 'form'); }
    } else if (!pl.isPhraseEnd && pl.answering && !pl.departure) {
      const echo = before[pl.slot - pl.phraseLen];
      if (echo && sameChord(echo, cand) && pl.pos < pl.phraseLen - 2) parts.form += 0.35;
    }

    if (pl.departure && !pl.isPhraseEnd) {
      const heard = new Set(before.map(specOf));
      if (!heard.has(specOf(cand))) { parts.form += 0.7; say(0.7, 'Goes somewhere this section has not been yet.', 'form'); }
    }

    if (pl.isPhraseEnd && !pl.isLast) {
      // The end of a first phrase: open, so the next phrase can answer.
      if (d.home) { parts.form -= 1.0; say(-0.5, 'Lands home early: the phrase stops instead of asking a question.', 'form'); }
      else if (d.r === 7 || d.r === 5 || /sus/.test(cand.quality) || d.r === 10) { parts.form += 1.1; say(0.9, 'Ends the phrase open, so the next one can answer it.', 'form'); }
      else parts.form += 0.3;
    }

    if (pl.isLast) {
      const closes = d.home && mv && ['authentic', 'plagal', 'backdoor', 'aeolian', 'phrygian'].includes(mv.cadence);
      if (pl.role === 'chorus' || pl.role === 'outro' || (!pl.next && pl.role !== 'prechorus')) {
        if (closes) { parts.form += 1.6; say(1.2, `Brings the ${roleName} home${mv.cadence === 'plagal' ? ' the soft way, IV to I' : mv.cadence === 'authentic' ? ', V to I' : ''}.`, 'form'); }
        else if (d.home) { parts.form += 0.8; say(0.6, `Ends the ${roleName} at home.`, 'form'); }
      }
      if (pl.role === 'prechorus') {
        if (d.r === 7 || /sus/.test(cand.quality) || d.r === 5 || d.r === 10) { parts.form += 1.5; say(1.2, 'Holds its breath right before the chorus.', 'form'); }
        if (d.home) parts.form -= 1.4;
      }
      if (pl.role === 'verse' && pl.next && pl.next.role !== 'verse' && !d.home) { parts.form += 0.5; say(0.5, `Leaves the verse open for the ${ROLE_NAMES[pl.next.role] || 'next section'}.`, 'form'); }
      if (pl.role === 'bridge' && (d.r === 7 || d.r === 5)) { parts.form += 1.1; say(1, 'Leads out of the bridge and back toward home.', 'form'); }
      if (next) {
        const m2 = move(cand, next, ctx, last);
        const lead = 2.6 - m2.bits;
        parts.song += Math.max(-1, Math.min(1.4, lead * 0.5)) + (m2.cadence && m2.cadence !== 'half' ? 0.8 : 0);
        if (m2.cadence && ['authentic', 'plagal', 'backdoor'].includes(m2.cadence)) say(1.1, `Pulls straight into the ${nextName}, which starts on ${next.shortName}.`, 'song');
        else if (m2.bits <= 2.2) say(0.6, `Leads naturally into the ${nextName} (${next.shortName}).`, 'song');
      }
    }

    if (after) {
      // Changing a chord in the middle: it must also lead into the one after.
      const m3 = move(cand, after, ctx, last);
      parts.expect += Math.max(-1.2, Math.min(0.8, (2.8 - m3.bits) * 0.35));
      if (m3.shared >= 2) parts.smooth += 0.3;
      if (m3.cadence === 'authentic' || m3.cadence === 'plagal') say(0.6, `Sets up the ${after.shortName} after it.`, 'form');
    }

    // ── Rocking between two chords ──
    if (last2 && sameChord(last2, cand)) {
      const last3 = before[before.length - 3];
      if (last3 && sameChord(last3, last)) { parts.variety -= 2.6; say(-1, 'Would keep it rocking between the same two chords.', 'variety'); }
      else parts.variety -= 0.6;
    }
    // Round the same three chords again: a loop that fights four-bar phrases.
    const b3 = before.length;
    if (b3 >= 5 && sameChord(before[b3 - 3], cand) && sameChord(before[b3 - 4], last) && sameChord(before[b3 - 5], last2)) {
      parts.variety -= 1.6; say(-0.8, 'Would go round the same three chords again.', 'variety');
    }
    const count = before.filter(c => sameChord(c, cand)).length;
    if (before.length >= 3 && count / before.length > 0.34) parts.variety -= (count / before.length - 0.34) * 4;
    const distinct = new Set(before.map(specOf));
    if (before.length >= 2 && distinct.size <= 2 && !distinct.has(specOf(cand))) {
      parts.variety += 1.0; say(0.8, 'Brings in a new chord, so the section stops going back and forth.', 'variety');
    }

    // A section all in one colour (only minor chords, or only major) is
    // lifted by one of the other.
    if (before.length >= 3) {
      const minorish = c => isMinorQ(c.quality) || /dim|m7b5/.test(c.quality);
      const allMinor = before.every(minorish), allMajor = before.every(c => !minorish(c));
      if (allMinor && !minorish(cand)) { parts.variety += 0.8; say(0.6, 'A major chord brings some warmth in among the minor ones.', 'variety'); }
      if (allMajor && minorish(cand)) { parts.variety += 0.5; say(0.5, 'A minor chord brings some shade in among the major ones.', 'variety'); }
    }

    // ── The rest of the song ──
    const inSong = ctx.songSpecs.has(specOf(cand));
    const freshSoFar = before.filter(c => !ctx.songSpecs.has(specOf(c))).length;
    if (!inSong) {
      if (pl.role === 'bridge' && freshSoFar < 2) { parts.song += 0.8; say(0.8, 'A chord the song has not used yet: the contrast a bridge brings.', 'fresh'); }
      else if (pl.role === 'bridge') parts.song -= 0.3;
      else if (pl.role === 'prechorus' || pl.role === 'chorus') parts.song += 0.25;
      else if (ctx.songSpecs.size >= 4 && cand.category !== 'diatonic') parts.song -= 0.4;
    } else if (pl.role === 'verse' || pl.role === 'chorus') parts.song += 0.2;
    if (pl.peer) {
      const peerChord = ctx.chordsOf(pl.peer)[pl.slot];
      if (peerChord && sameChord(peerChord, cand)) { parts.song += 1.1; say(0.9, `This is where ${pl.peer.name} went at this point.`, 'peer'); }
    }

    // ── The feeling ──
    const feeling = ctx.feeling;
    const want = wantedTension(pl, feeling);
    let tensionFit = -Math.abs(d.tension - want) * 0.22;
    if (pl.isPhraseEnd && !pl.isLast) tensionFit = -Math.abs(d.tension - Math.max(want, 2.5)) * 0.15;
    parts.feeling += tensionFit;
    if (feeling) {
      const e = Em().getEmotion(feeling.emotionId);
      if (e) {
        const fit = Em().scoreEmotion(cand, e.id, last);
        parts.feeling += (fit - 3) * 0.14;
        if (e.qualities.includes(cand.quality) && fit >= 7) say(0.55, `Its colour suits ${feeling.name.toLowerCase()}.`, 'feeling');
        const bright = ['Bright', 'Floating'].includes(e.group), dark = ['Dark'].includes(e.group);
        if (bright) parts.feeling += d.brightness * 0.12;
        if (dark) parts.feeling -= d.brightness * 0.12;
        if (feeling.tensionShape === 'unresolved' && pl.isLast && d.home && pl.role !== 'chorus' && pl.role !== 'outro') {
          parts.feeling -= 0.8;
          say(-0.4, `Resolves fully, which ${feeling.name.toLowerCase()} usually holds back.`, 'feeling');
        }
        if (feeling.tensionShape === 'unresolved' && (pl.isPhraseEnd || pl.isLast) && (/sus/.test(cand.quality) || d.r === 5 || d.r === 7)) {
          parts.feeling += 0.6; say(0.7, `Leaves the question hanging, as ${feeling.name.toLowerCase()} wants.`, 'feeling');
        }
        if (pl.isFirst && Array.isArray(feeling.openingDegrees)) {
          const deg = ctx.degreeOf(cand);
          if (deg != null && feeling.openingDegrees.includes(deg)) parts.feeling += 0.4;
        }
      }
    }

    // ── Colour that has to earn its place ──
    const catCost = { diatonic: 0, borrowed: 0.5, secondary: 0.85, 'tt-sub': 1.6, 'dim-passing': 0.9, chromatic: 1.8, neapolitan: 1.4, aug6: 1.6 }[cand.category] || 0;
    const adventurous = ctx.adventurous;
    parts.expect -= catCost * (adventurous ? 0.5 : 1) * (pl.role === 'bridge' || pl.departure ? 0.6 : 1);
    if (cand.category === 'secondary' && after && after.rootPc === (cand.rootPc + 5) % 12) { parts.form += 0.9; say(0.8, `Points hard at the ${after.shortName} after it.`, 'form'); }

    const total = parts.form * 1.2 + parts.expect + parts.feeling + parts.variety + parts.song * 0.9 + parts.smooth * 0.6;
    return { total, parts, reasons, d, mv };
  }

  // ── Where it leads ───────────────────────────────────────────────────────
  // The best way on from a candidate to the end of its phrase (at most three
  // chords ahead), so a chord that walks into a dead end scores lower.
  function onward(seq, slot, pl, pool, ctx, depth) {
    const toEnd = pl.phraseLen - 1 - pl.pos;
    const steps = Math.min(depth, toEnd);
    if (steps <= 0) return { score: 0, path: [] };
    let beam = [{ seq, score: 0, path: [] }];
    for (let k = 1; k <= steps; k++) {
      const s = slot + k;
      const sub = Object.assign({}, pl, positionOf(pl, s));
      const grown = [];
      for (const b of beam) {
        const ranked = pool.filter(c => !sameChord(c, b.seq[b.seq.length - 1]))
          .map(c => ({ c, j: judge(c, b.seq, null, sub, ctx).total }))
          .sort((x, y) => y.j - x.j).slice(0, 4);
        ranked.forEach(r => grown.push({ seq: b.seq.concat([r.c]), score: b.score + r.j, path: b.path.concat([r.c]) }));
      }
      beam = grown.sort((x, y) => y.score - x.score).slice(0, 4);
    }
    const best = beam[0];
    return best ? { score: best.score / steps, path: best.path } : { score: 0, path: [] };
  }

  function positionOf(pl, slot) {
    const pos = slot % pl.phraseLen;
    const phrase = Math.floor(slot / pl.phraseLen);
    return {
      slot, pos, phrase,
      isPhraseStart: pos === 0, isPhraseEnd: pos === pl.phraseLen - 1,
      isFirst: slot === 0, isLast: slot === pl.sectionLen - 1,
      answering: phrase % 2 === 1, departure: pl.phrases >= 4 && phrase === pl.phrases - 2,
      bar: Math.floor(slot / pl.perBar + 1e-9) + 1,
    };
  }

  // ── The context the advisor works in ─────────────────────────────────────
  function context(song, section) {
    const key = Sg().sectionKey(song, section);
    const scale = song.scale;
    const tonicPc = S().noteIndex(key);
    const ivs = S().getIntervals(scale) || [0, 2, 4, 5, 7, 9, 11];
    const chordsCache = new Map();
    const chordsOf = sec => {
      if (!chordsCache.has(sec.id)) chordsCache.set(sec.id, Sg().chordsOf(song, sec));
      return chordsCache.get(sec.id);
    };
    const songSpecs = new Set();
    song.sections.forEach(sec => { if (sec !== section) chordsOf(sec).forEach(c => songSpecs.add(specOf(c))); });
    const mine = chordsOf(section);
    const adventurousCount = song.sections.reduce((n, sec) => n + chordsOf(sec).filter(c => c.category !== 'diatonic').length, 0);
    const diatonic = Ch().diatonicChords(key, scale, { sevenths: false });
    return {
      song, section, key, scale, tonicPc, minor: isMinorScale(scale),
      scalePcs: new Set(ivs.map(iv => (tonicPc + iv) % 12)),
      cache: new Map(), chordsOf, songSpecs,
      firstOf: sec => chordsOf(sec)[0] || null,
      lastOf: sec => { const l = chordsOf(sec); return l[l.length - 1] || null; },
      feeling: Fe() ? Fe().getFeeling(Sg().sectionFeeling(song, section)) : null,
      adventurous: adventurousCount >= 2 || (mine.length && mine.filter(c => c.category !== 'diatonic').length / mine.length > 0.3),
      degreeOf: c => { const i = diatonic.findIndex(x => x.rootPc === c.rootPc); return i < 0 ? null : i; },
    };
  }

  // ── Suggestions ──────────────────────────────────────────────────────────
  // opts: { song, section, slot (where the chord goes; the end when adding),
  //         mode: 'add' | 'replace', sevenths, filters }
  // Returns { plan, items: [{ chord, total, fit (0–1), reasons, effect,
  //   path, tags }] } best first.
  function suggest(opts) {
    const song = opts.song, section = opts.section;
    const all = Sg().chordsOf(song, section);
    const mode = opts.mode === 'replace' && opts.slot < all.length ? 'replace' : 'add';
    const slot = mode === 'replace' ? opts.slot : all.length;
    const before = all.slice(0, slot);
    const after = mode === 'replace' ? all[slot + 1] || null : null;
    const ctx = context(song, section);
    const pl = plan(song, section, slot, mode);
    // The chords to weigh: the usual pool for the chord before this slot.
    const pool = Pr().getNextChordOptions({
      key: ctx.key, scale: song.scale, progression: before,
      sevenths: opts.sevenths, filters: opts.filters,
    }).filter(c => !(mode === 'replace' && sameChord(c, all[slot])));
    if (!pool.length) return { plan: pl, items: [], ctx };

    const judged = pool.map(c => ({ c, j: judge(c, before, after, pl, ctx) }));
    judged.sort((a, b) => b.j.total - a.j.total);
    // Look ahead from the strongest few, to the end of their phrase.
    const lookPool = judged.slice(0, 14).map(x => x.c);
    judged.slice(0, 10).forEach(x => {
      if (mode === 'replace' || pl.isPhraseEnd) { x.ahead = { score: 0, path: [] }; return; }
      x.ahead = onward(before.concat([x.c]), slot, pl, lookPool, ctx, 2);
      x.j.total += x.ahead.score * 0.35;
    });
    judged.sort((a, b) => b.j.total - a.j.total);

    const top = judged[0].j.total, bottom = judged[judged.length - 1].j.total;
    const last = before[before.length - 1] || null;
    const lastD = last ? describe(last, ctx) : null;
    const items = judged.map(x => {
      const d = x.j.d;
      const effect = {
        tension: d.tension,
        tensionChange: lastD ? d.tension - lastD.tension : null,
        brightnessChange: lastD ? d.brightness - lastD.brightness : null,
        home: d.home,
        surprise: x.j.mv ? x.j.mv.bits : null,
      };
      const reasons = x.j.reasons.filter(r => r.weight > 0).sort((a, b) => b.weight - a.weight);
      const warnings = x.j.reasons.filter(r => r.weight < 0).sort((a, b) => a.weight - b.weight);
      const tags = [];
      if (!ctx.songSpecs.has(specOf(x.c)) && ctx.songSpecs.size) tags.push('new to the song');
      if (x.j.reasons.some(r => r.tag === 'peer') && pl.peer) tags.push('like ' + pl.peer.name);
      return {
        chord: x.c, total: x.j.total, parts: x.j.parts,
        fit: top === bottom ? 1 : (x.j.total - bottom) / (top - bottom),
        reasons, warnings, effect, tags,
        path: x.ahead && x.ahead.path ? x.ahead.path : [],
      };
    });
    return { plan: pl, items, ctx };
  }

  // A sentence about where the slot falls, for the top of the list.
  function whereWords(pl, section, ctx) {
    const role = ROLE_NAMES[pl.role] || 'section';
    const bits = [];
    const barText = pl.perBar >= 1 ? `Bar ${pl.bar} of ${pl.bars}` : `Chord ${pl.slot + 1} of ${pl.sectionLen}`;
    bits.push(`${barText} of the ${section.name || role}`);
    if (pl.isFirst) bits.push(`the ${role}'s first chord`);
    else if (pl.isLast) bits.push(pl.next ? `the ${role}'s last chord, before the ${pl.next.name}` : `the ${role}'s last chord`);
    else if (pl.isPhraseEnd) bits.push('the end of its first phrase, a place to leave things open');
    else if (pl.isPhraseStart && pl.answering) bits.push('the start of its answering phrase');
    else if (pl.departure) bits.push('a place to go somewhere new');
    return bits.join(': ') + '.';
  }

  // Tension on the advisor's scale, for the chart and the cards.
  function tensionOf(chord, song, section) {
    const ctx = context(song, section);
    return describe(chord, ctx).tension;
  }
  function tensionArc(chords, song, section) {
    const ctx = context(song, section);
    return chords.map(c => describe(c, ctx).tension);
  }

  global.Advisor = { suggest, whereWords, tensionOf, tensionArc, plan, describe: (c, song, section) => describe(c, context(song, section)), expectProb, ROOTS };
})(typeof window !== 'undefined' ? window : globalThis);
