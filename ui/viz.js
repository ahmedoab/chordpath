/* ChordPath — ui/viz.js
 * Visualizers for the section editor: piano keyboard, scale fretboard,
 * chord-shape SVG diagram (uses Tabs.findChordShape), and the tension chart.
 * Ported from the old app.js; same element ids, same behaviour.
 */
(function (global) {
  'use strict';

  const S = global.Scales;
  const doc = global.document;
  const $ = id => doc.getElementById(id);

  const WHITE_PCS = [0, 2, 4, 5, 7, 9, 11];
  const GUITAR_TUNING = [4, 11, 7, 2, 9, 4]; // high E, B, G, D, A, E (top → bottom rows)
  const FRET_COUNT = 12;

  // ── Piano ────────────────────────────────────────────────────────────────
  function buildPiano(previewNote) {
    const host = $('pianoKeys');
    if (!host) return;
    const startOct = 3, endOct = 5;
    const whiteList = [];
    for (let o = startOct; o <= endOct; o++) {
      WHITE_PCS.forEach(pc => whiteList.push({ pc, oct: o }));
    }
    host.innerHTML = '';
    whiteList.forEach(({ pc, oct }) => {
      const k = doc.createElement('div');
      k.className = 'piano-key white';
      k.dataset.pc = pc; k.dataset.oct = oct;
      const noteName = ['C', 'D', 'E', 'F', 'G', 'A', 'B'][WHITE_PCS.indexOf(pc)];
      k.innerHTML = `<span class="name">${noteName}${oct}</span>`;
      k.addEventListener('click', () => {
        if (previewNote) previewNote(noteName + oct);
        k.classList.add('preview');
        setTimeout(() => k.classList.remove('preview'), 400);
      });
      host.appendChild(k);
    });
    const totalWhites = whiteList.length;
    const whiteWidthPct = 100 / totalWhites;
    let whiteIdx = 0;
    for (let o = startOct; o <= endOct; o++) {
      WHITE_PCS.forEach(pc => {
        const nextHasBlack = [0, 2, 5, 7, 9].includes(pc);
        if (nextHasBlack) {
          const blackPc = pc + 1;
          const b = doc.createElement('div');
          b.className = 'piano-key black';
          b.dataset.pc = blackPc; b.dataset.oct = o;
          b.style.left = ((whiteIdx + 1) * whiteWidthPct - whiteWidthPct * 0.28) + '%';
          b.addEventListener('click', (e) => {
            e.stopPropagation();
            if (previewNote) previewNote(S.noteName(blackPc, false) + o);
            b.classList.add('preview');
            setTimeout(() => b.classList.remove('preview'), 400);
          });
          host.appendChild(b);
        }
        whiteIdx++;
      });
    }
  }

  function renderPiano(chord) {
    const host = $('pianoKeys');
    if (!host) return;
    [...host.children].forEach(k => k.classList.remove('active', 'root'));
    if (!chord) return;
    const chordPcs = new Set(chord.intervals.map(iv => (chord.rootPc + iv) % 12));
    [...host.children].forEach(k => {
      const pc = parseInt(k.dataset.pc, 10);
      if (chordPcs.has(pc)) k.classList.add('active');
      if (pc === chord.rootPc) k.classList.add('root');
    });
  }

  // ── Fretboard ────────────────────────────────────────────────────────────
  function buildFretboard() {
    const host = $('fretGrid');
    if (!host) return;
    host.innerHTML = '';
    for (let s = 0; s < 6; s++) {
      const lbl = doc.createElement('div');
      lbl.className = 'fret-cell open-label';
      lbl.textContent = S.noteName(GUITAR_TUNING[s], false);
      host.appendChild(lbl);
      for (let f = 0; f <= FRET_COUNT; f++) {
        const cell = doc.createElement('div');
        cell.className = 'fret-cell' + (f === 0 ? ' head' : '');
        cell.dataset.string = s;
        cell.dataset.fret = f;
        if (s === 2 && [3, 5, 7, 9].includes(f)) {
          const m = doc.createElement('span'); m.className = 'fret-marker';
          cell.appendChild(m);
        }
        if (s === 2 && f === 12) {
          const m1 = doc.createElement('span'); m1.className = 'fret-marker'; m1.style.left = '35%';
          const m2 = doc.createElement('span'); m2.className = 'fret-marker'; m2.style.left = '65%';
          cell.appendChild(m1); cell.appendChild(m2);
        }
        const dot = doc.createElement('span'); dot.className = 'dot';
        cell.appendChild(dot);
        host.appendChild(cell);
      }
    }
  }

  function renderFretboard(chord) {
    const host = $('fretGrid');
    if (!host) return;
    [...host.children].forEach(c => c.classList.remove('lit', 'root'));
    if (!chord) return;
    const chordPcs = new Set(chord.intervals.map(iv => (chord.rootPc + iv) % 12));
    for (let s = 0; s < 6; s++) {
      for (let f = 0; f <= FRET_COUNT; f++) {
        const pc = (GUITAR_TUNING[s] + f) % 12;
        const cell = host.querySelector(`[data-string="${s}"][data-fret="${f}"]`);
        if (!cell) continue;
        if (chordPcs.has(pc)) {
          cell.classList.add('lit');
          cell.querySelector('.dot').textContent = S.noteName(pc, chord.preferFlats);
          if (pc === chord.rootPc) cell.classList.add('root');
        }
      }
    }
  }

  // ── Chord-shape diagram ──────────────────────────────────────────────────
  // The shape to hold: which finger on each string (1 index to 4 little), a
  // barre drawn as one bar, x for a string not played, o for an open one.
  // Arrows step through the other ways to play it; the one chosen is kept
  // (Shapes.choose) and opts.onChoose is told, so the tab can follow.
  const EASE_WORD = { easy: 'Easy', medium: 'Takes some practice', hard: 'Hard' };

  function renderChordShape(chord, opts) {
    opts = opts || {};
    const svg = $('chordShape');
    const nameEl = $('chordShapeName');
    const infoEl = $('chordShapeInfo');
    const navEl = $('shapeNav');
    const hintEl = $('shapeHint');
    if (!svg || !nameEl) return;
    if (navEl) navEl.innerHTML = '';
    if (hintEl) { hintEl.innerHTML = ''; hintEl.classList.add('hidden'); }

    if (!chord) {
      nameEl.textContent = '—';
      svg.innerHTML = '<text x="100" y="68" class="empty-note">add a chord to see how to play it</text>';
      if (infoEl) infoEl.textContent = 'Pick a chord to see the frets.';
      return;
    }

    nameEl.textContent = (opts.preview ? 'Preview: ' : '') + chord.shortName +
      (chord.fullName && chord.fullName !== chord.shortName ? ' - ' + chord.fullName : '');
    const Sh = global.Shapes;
    const list = Sh ? Sh.all(chord.rootPc, chord.intervals) : [];
    const shape = Sh ? Sh.best(chord.rootPc, chord.intervals) : null;
    if (!shape) {
      svg.innerHTML = '<text x="100" y="68" class="empty-note">no shape one hand can hold</text>';
      if (infoEl) infoEl.textContent = 'No shape fits under one hand. Try a simpler chord colour, or play it as single notes.';
      return;
    }
    const idx = Math.max(0, list.indexOf(shape));
    svg.innerHTML = shapeSvg(shape, chord);
    svg.setAttribute('aria-label', `${chord.shortName}: frets ${shape.frets.map(f => (f < 0 ? 'x' : f)).join(' ')}`);

    if (navEl && list.length > 1) {
      navEl.innerHTML = `<button type="button" class="ghost tiny" data-step="-1" title="Another way to play it" aria-label="Previous shape">‹</button>` +
        `<span class="meta">${idx + 1} of ${list.length}</span>` +
        `<button type="button" class="ghost tiny" data-step="1" title="Another way to play it" aria-label="Next shape">›</button>`;
      navEl.querySelectorAll('[data-step]').forEach(b => b.addEventListener('click', () => {
        const next = list[(idx + parseInt(b.dataset.step, 10) + list.length) % list.length];
        Sh.choose(chord.rootPc, chord.intervals, next === list[0] ? null : next.key);
        if (opts.onChoose) opts.onChoose();
        renderChordShape(chord, opts);
      }));
    }

    if (infoEl) {
      const frets = shape.frets.map(f => (f < 0 ? 'x' : String(f))).join(' ');
      const left = shape.missing.length
        ? ` It leaves out ${shape.missing.map(pc => S.noteName(pc, chord.preferFlats)).join(' and ')}, which the chord can do without.` : '';
      infoEl.textContent = `${EASE_WORD[Sh.ease(shape)]}: ${Sh.describe(shape)}. Frets, low E to high e: ${frets}.${left}`;
    }
    if (hintEl && opts.hint) {
      hintEl.innerHTML = opts.hint;
      hintEl.classList.remove('hidden');
      if (opts.onHint) opts.onHint(hintEl);
    }
  }

  function shapeSvg(shape, chord) {
    const stringX = [25, 55, 85, 115, 145, 175];
    const top = 22, bottom = 118;
    const base = shape.maxFret <= 4 ? 0 : shape.minFret;
    const cells = Math.min(5, Math.max(4, base === 0 ? shape.maxFret : shape.maxFret - base + 1));
    const step = (bottom - top) / cells;
    const lineY = i => top + i * step;
    const cellOf = fret => (base === 0 ? fret : fret - base + 1);
    const midY = fret => (lineY(cellOf(fret) - 1) + lineY(cellOf(fret))) / 2;
    const stringNames = ['E', 'A', 'D', 'G', 'B', 'e'];
    const parts = [];
    parts.push(`<line class="${base === 0 ? 'nut' : 'grid-line'}" x1="${stringX[0]}" y1="${top}" x2="${stringX[5]}" y2="${top}"/>`);
    for (let i = 1; i <= cells; i++) parts.push(`<line class="grid-line" x1="${stringX[0]}" y1="${lineY(i)}" x2="${stringX[5]}" y2="${lineY(i)}"/>`);
    for (let s = 0; s < 6; s++) parts.push(`<line class="grid-line" x1="${stringX[s]}" y1="${top}" x2="${stringX[s]}" y2="${bottom}"/>`);
    if (base > 0) parts.push(`<text class="fret-num" x="2" y="${top + step / 2 + 3}">${base}fr</text>`);
    const pcAt = s => (global.Shapes.TUNING[s] + shape.frets[s]) % 12;
    for (let s = 0; s < 6; s++) {
      const f = shape.frets[s];
      if (f < 0) parts.push(`<text class="muted-x" x="${stringX[s]}" y="14">×</text>`);
      else if (f === 0) parts.push(`<circle data-pc="${pcAt(s)}" cx="${stringX[s]}" cy="11" r="5" class="open-dot${pcAt(s) === chord.rootPc ? ' root' : ''}"/>`);
    }
    if (shape.barre) {
      const y = midY(shape.barre.fret);
      parts.push(`<rect class="barre" x="${stringX[shape.barre.from] - 8}" y="${y - 8}" width="${stringX[shape.barre.to] - stringX[shape.barre.from] + 16}" height="16" rx="8"/>`);
    }
    for (let s = 0; s < 6; s++) {
      const f = shape.frets[s];
      if (f <= 0) continue;
      const y = midY(f);
      const pc = pcAt(s);
      const underBarre = shape.barre && f === shape.barre.fret && s >= shape.barre.from && s <= shape.barre.to;
      parts.push(`<circle data-pc="${pc}" class="finger${pc === chord.rootPc ? ' root' : ''}${underBarre ? ' on-barre' : ''}" cx="${stringX[s]}" cy="${y}" r="8"/>`);
      parts.push(`<text data-pc="${pc}" class="finger-label" x="${stringX[s]}" y="${y}">${shape.finger[s] || ''}</text>`);
    }
    for (let s = 0; s < 6; s++) parts.push(`<text class="string-label" x="${stringX[s]}" y="${bottom + 10}">${stringNames[s]}</text>`);
    return parts.join('');
  }

  // ── Tension chart ────────────────────────────────────────────────────────
  // Drawn in the chart's own 200 × 28 box, which is stretched to the row's
  // width: lines keep their thickness and the dots stay round however wide it is.
  function renderTensionChart(arc) {
    const svg = $('tensionChart');
    if (!svg) return;
    svg.innerHTML = '';
    if (!arc || arc.length === 0) {
      svg.innerHTML = '<path d="M 6 22 L 194 22" stroke="currentColor" stroke-opacity="0.3" stroke-width="1.5" stroke-dasharray="4 4" fill="none" vector-effect="non-scaling-stroke" />';
      return;
    }
    const W = 200, H = 28, pad = 4;
    const stepX = arc.length > 1 ? (W - 2 * pad) / (arc.length - 1) : 0;
    const pts = arc.map((v, i) => [pad + i * stepX, H - pad - (v / 10) * (H - 2 * pad)]);
    const areaPath = (pts.length >= 2 ? `M ${pad} ${H - pad} ` + pts.map(p => `L ${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join(' ') + ` L ${W - pad} ${H - pad} Z` : '');
    const linePath = pts.map((p, i) => (i === 0 ? 'M' : 'L') + p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join(' ');
    const grad = `<defs>
        <linearGradient id="g1" x1="0" y1="1" x2="0" y2="0">
          <stop offset="0%"  stop-color="#7fbf6a" stop-opacity="0.0"/>
          <stop offset="60%" stop-color="#d49a3e" stop-opacity="0.25"/>
          <stop offset="100%" stop-color="#d36464" stop-opacity="0.45"/>
        </linearGradient>
        <linearGradient id="g2" x1="0" x2="1">
          <stop offset="0%"  stop-color="#7fbf6a"/>
          <stop offset="50%" stop-color="#d49a3e"/>
          <stop offset="100%" stop-color="#d36464"/>
        </linearGradient>
      </defs>`;
    const area = areaPath ? `<path d="${areaPath}" fill="url(#g1)" />` : '';
    const line = `<path d="${linePath}" stroke="url(#g2)" stroke-width="2.4" fill="none" stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke" />`;
    const dots = pts.map(p => `<path class="dot" d="M ${p[0].toFixed(1)} ${p[1].toFixed(1)} l 0 0" stroke="#d4a857" stroke-width="6" stroke-linecap="round" vector-effect="non-scaling-stroke" />`).join('');
    svg.innerHTML = grad + area + line + dots;
  }

  global.Viz = {
    GUITAR_TUNING,
    buildPiano, renderPiano,
    buildFretboard, renderFretboard,
    renderChordShape,
    renderTensionChart,
  };
})(typeof window !== 'undefined' ? window : globalThis);
