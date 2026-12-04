/* columns.js — the strum columns as a swappable part: which columns exist, and which notes each one plays.
 *
 *   <script src="scales.js"></script>
 *   <script src="columns.js"></script>
 *
 * No drawing, no sound, no page: pure functions, so any instrument (or a different column set) can use them.
 *
 *   Columns.catalog              every column: { id, label, color, frame: 'key' | 'chord', chord?: true }
 *   Columns.byId.triad
 *   Columns.presets              named layouts: { jazz: ['triad', 'base', ...], ... }
 *   Columns.notes(id, ctx)       -> { notes: [midi...], patternLen, rootIdxInPattern }   (a column's strings, low to high)
 *   Columns.chordRows(id, ctx)   -> [{ notes, label, names }]   for the held-finger chord columns (cTriad, c7, c9, c13)
 *   Columns.label(col, ctx)      the column's title (relabelled in Blues)
 *   Columns.frame(col, ctx)      'key' (built on the tonic) or 'chord' (built on the current chord's root)
 *   Columns.degreeLabel(midi, col, ctx)   the number shown beside a note: chord numbers (1, b3, 5) or key numerals (I, bIII, V)
 *
 * ctx = {
 *   root:       0..11 the key's tonic            scaleId: a Scales id ('ionian', 'blues', ...)
 *   chord:      the current chord (a Scales.diatonicChords() entry, or Scales.parallelOf())
 *   baseOctave: 1..  (3 = columns start at C3)    octaves: octaves per column
 *   colorMode:  'diatonic' | 'fixed'  (how 9/11/13 are chosen)
 *   degreeMode: 'frame' | 'key'       (number notes by each column's frame, or always by the key)
 *   noteNames:  ['C','Db',...]        (only for chordRows)
 * }
 *
 * Chord-quality columns (id starts with 'q'): a fixed chord type built on the current chord's root, whatever
 * quality that chord has (half-dim, dim7, aug7, sus2, sus4, 7b5, 6, m6, ...). They are listed in QUALITIES below.
 *
 * A column is plain data (id, label, color, frame) plus one branch in notes(): to add your own column,
 * add it to the catalog and give it a pattern there.
 */
(function (root) {
  'use strict';

  const Scales = root.Scales;
  const mod12 = (n) => ((n % 12) + 12) % 12;

  // Chord types as semitones above the root, in ascending order inside one octave (so the column repeats cleanly).
  // Note: half-diminished and m7b5 are the same chord, so it is listed once.
  const QUALITIES = [
    { id: 'qHalfDim',  label: 'Half-dim \u00F87 (m7\u266D5)', color: '#f472b6', iv: [0, 3, 6, 10] },
    { id: 'qDim7',     label: 'Full dim \u00B07',              color: '#ec4899', iv: [0, 3, 6, 9] },
    { id: 'qAug7',     label: 'Aug7 (7\u266F5)',               color: '#fbbf24', iv: [0, 4, 8, 10] },
    { id: 'qMaj7s5',   label: 'Maj7\u266F5',                   color: '#facc15', iv: [0, 4, 8, 11] },
    { id: 'qSus2',     label: 'Sus2',                          color: '#fb923c', iv: [0, 2, 7] },
    { id: 'qSus4',     label: 'Sus4 (triad)',                  color: '#f97316', iv: [0, 5, 7] },
    { id: 'q7b5',      label: '7\u266D5',                      color: '#f87171', iv: [0, 4, 6, 10] },
    { id: 'qMaj6',     label: '6',                             color: '#a3e635', iv: [0, 4, 7, 9] },
    { id: 'qMin6',     label: 'm6',                            color: '#84cc16', iv: [0, 3, 7, 9] },
    { id: 'q69',       label: '6/9',                           color: '#bef264', iv: [0, 2, 4, 7, 9] },
    { id: 'qMinMaj7',  label: 'm(maj7)',                       color: '#c084fc', iv: [0, 3, 7, 11] },
    { id: 'q7b9',      label: '7\u266D9',                      color: '#fb7185', iv: [0, 1, 4, 7, 10] },
    { id: 'q7s9',      label: '7\u266F9',                      color: '#e879f9', iv: [0, 3, 4, 7, 10] },
    { id: 'q7s11',     label: '7\u266F11',                     color: '#22d3ee', iv: [0, 4, 6, 7, 10] }
  ];
  const QUALITY_IV = {};
  QUALITIES.forEach(q => { QUALITY_IV[q.id] = q.iv; });

  const catalog = [
    { id: 'core1357', label: '1-3-5-7',      color: '#38bdf8' }, // pure 4-note chord tones per octave (no top cap)
    { id: 'color911', label: '9-11-13-8',    color: '#34d399' }, // pure extensions + octave root, pitch-aligned with 1-3-5-7
    { id: 'color246', label: '2-4-6',        color: '#4ade80' }, // 3 repeating extensions per octave: 9th-11th-13th (no octave root)
    { id: 'bass1357', label: 'Bass 1-3-5-7', color: '#f59e0b' }, // interlocking chord tones 1 octave lower
    { id: 'bass911',  label: 'Bass 9-11-8',  color: '#fb923c' }, // interlocking extensions + octave 1 octave lower
    { id: 'triad',    label: 'Triad',        color: '#a78bfa' },
    { id: 'base',     label: '7th',          color: '#60a5fa' },
    { id: 'ext9',     label: '9th',          color: '#2dd4bf' },
    { id: 'ext13',    label: '13th',         color: '#14b8a6' },
    { id: 'dim7',     label: 'Dim7',         color: '#f472b6' },
    { id: 'aug',      label: 'Aug',          color: '#fbbf24' },
    { id: 'sus4',     label: 'Sus4',         color: '#fb923c' },
    { id: 'shell',    label: 'Shell',        color: '#f87171' }, // R-3-7 guitar/piano shell voicing
    { id: 'six',      label: '6th',          color: '#a3e635' }, // triad + 6th
    { id: 'add9',     label: 'Add9',         color: '#22d3ee' }, // triad + 9th, no 7th
    { id: 'root',     label: 'Rootless',     color: '#e879f9' }, // 3-5-7-9 (Evans-style A voicing)
    // KEY-relative columns: always built on the key's tonic, whatever chord is current
    { id: 'scale',    label: 'Key Scale',      color: '#818cf8', frame: 'key' },
    { id: 'pentMaj',  label: 'Key Pent Maj',   color: '#86efac', frame: 'key' },
    { id: 'pentMin',  label: 'Key Pent Min',   color: '#67e8f9', frame: 'key' },
    { id: 'bluesMaj', label: 'Key Maj Blues',  color: '#93c5fd', frame: 'key' },
    { id: 'bluesMin', label: 'Key Min Blues',  color: '#fda4af', frame: 'key' },
    { id: 'blackNotes', label: 'Black Notes',   color: '#94a3b8', frame: 'key' }, // every note outside the key's scale
    // CHORD-relative scales: built on the root of the current chord
    { id: 'chScale',    label: 'Chord Scale',     color: '#a5b4fc', frame: 'chord' }, // the key's notes, started on the chord's root (its mode)
    { id: 'chPentMaj',  label: 'Chord Pent Maj',  color: '#bbf7d0', frame: 'chord' },
    { id: 'chPentMin',  label: 'Chord Pent Min',  color: '#a5f3fc', frame: 'chord' },
    { id: 'chBluesMaj', label: 'Chord Maj Blues', color: '#bfdbfe', frame: 'chord' },
    { id: 'chBluesMin', label: 'Chord Min Blues', color: '#fecdd3', frame: 'chord' },
    // CHORD-QUALITY columns: a fixed chord type on the current chord's root (generated from QUALITIES, see below)
    ...QUALITIES.map(q => ({ id: q.id, label: q.label, color: q.color, frame: 'chord' })),
    // Chord columns: hold a finger to sustain the chord; each row is an inversion
    { id: 'cTriad',   label: 'Triad',     color: '#a78bfa', chord: true },
    { id: 'c7',       label: '7th',       color: '#38bdf8', chord: true },
    { id: 'c9',       label: '9th',       color: '#34d399', chord: true }, // R-3-7-9 (5th left out -> 4 rows)
    { id: 'c13',      label: '13th',      color: '#2dd4bf', chord: true }  // R-3-7-13
  ];

  const byId = {};
  catalog.forEach(c => { byId[c.id] = c; });

  const presets = {
    default:   ['core1357', 'color246', 'blackNotes', 'c7'],   // what the page opens with
    arpchord:  ['core1357', 'color911', 'c7'],
    arpeggio:  ['core1357', 'color911'],
    arpbass:   ['bass1357', 'bass911', 'core1357', 'color911'],
    chordtypes: ['qHalfDim', 'qDim7', 'qAug7', 'qSus2', 'qSus4', 'qMaj6'],
    standard:  ['triad', 'base', 'ext9', 'dim7'],
    jazz:      ['triad', 'base', 'ext9', 'ext13', 'sus4'],
    full:      ['triad', 'base', 'ext9', 'ext13', 'dim7', 'aug', 'sus4']
  };

  // pentatonic / blues note scales: key-relative (pentMaj, ...) and chord-relative (chPentMaj, ...)
  const KEY_NOTE_SCALE = {};
  const CHORD_NOTE_SCALE = {};
  Scales.noteScales.forEach(s => {
    KEY_NOTE_SCALE[s.id] = s.intervals;
    CHORD_NOTE_SCALE['ch' + s.id[0].toUpperCase() + s.id.slice(1)] = s.intervals;
  });

  const BLUES_COLUMNS = ['core1357', 'color911', 'bass1357', 'bass911'];

  // Computes the 9th (2nd), 11th (4th), and 13th (6th) semitone offsets above the current chord root.
  // 'diatonic': pulls the 2nd, 4th and 6th degrees of the key's scale relative to the chord;
  // 'fixed': natural 9th (+2), 11th (+5) and 13th (+9) above the chord root.
  function colorOffsets(ctx) {
    const fixed = { ninth: 2, eleventh: 5, thirteenth: 9 };
    if (ctx.colorMode === 'fixed') return fixed;
    const scale = Scales.byId[ctx.scaleId];
    if (scale.isBlues) return fixed; // no 7-note scale to pull extensions from
    if (ctx.chord.degree == null) return fixed; // root outside the key's chords (chord board): no degree to pull from
    const deg = ctx.chord.degree;
    const rootSemi = scale.intervals[deg];
    const relSemi = (stepOffset) => {
      const idx = (deg + stepOffset) % 7;
      const oct = Math.floor((deg + stepOffset) / 7) * 12;
      return (scale.intervals[idx] + oct) - rootSemi;
    };
    return {
      ninth: relSemi(1),      // scale 2nd above chord root (2 or b2)
      eleventh: relSemi(3),   // scale 4th above chord root (4 or #4)
      thirteenth: relSemi(5)  // scale 6th above chord root (6 or b6)
    };
  }

  // Which reference a column is built on: the key's tonic or the current chord's root.
  // (While the key is Blues, the four interlocking columns play the blues scale from the tonic.)
  function frame(col, ctx) {
    if (Scales.byId[ctx.scaleId].isBlues && BLUES_COLUMNS.includes(col.id)) return 'key';
    return col.frame || 'chord';
  }

  // Column title: the interlocking columns are relabelled while the key is Blues
  function label(col, ctx) {
    if (Scales.byId[ctx.scaleId].isBlues) {
      if (col.id === 'core1357') return '1-4-5';
      if (col.id === 'color911') return '\u266D3-\u266D5-\u266D7';
      if (col.id === 'bass1357') return 'Bass 1-4-5';
      if (col.id === 'bass911')  return 'Bass \u266D3-\u266D5-\u266D7';
    }
    return col.label;
  }

  // The strings of a column, low to high
  function notes(fretType, ctx) {
    const current = ctx.chord;
    const colors = colorOffsets(ctx);
    const octBase = 12 * (ctx.baseOctave + 1); // Oct 1 = 24 (C1), Oct 2 = 36 (C2), Oct 3 = 48 (C3)

    let baseMidi = octBase + current.root;
    let pattern = [];
    let capTopOctave = true;
    const bluesNotes = Scales.byId[ctx.scaleId].isBlues;
    const isBluesCol = bluesNotes && BLUES_COLUMNS.includes(fretType);

    if (isBluesCol) {
      // 2x3 blues grid, tied to the key's tonic whatever chord is sounding:
      //   left column 1-4-5, right column b3-b5-b7 (each row = a step up, like 1-3-5-7 / 9-11-13-8)
      baseMidi = octBase + ctx.root;
      if (fretType.startsWith('bass')) baseMidi = Math.max(24, baseMidi - 12);
      pattern = fretType.endsWith('1357') ? [0, 5, 7] : [3, 6, 10];
      capTopOctave = false;
    } else if (fretType === 'core1357' || fretType === 'bass1357') {
      if (fretType === 'bass1357') baseMidi = Math.max(24, baseMidi - 12);
      // Pure 1-3-5-7 per octave without top root cap so row 4 (7th) aligns horizontally with row 4 (8th/Root)
      pattern = current.intervals.slice(0, 4);
      capTopOctave = false;
    } else if (fretType === 'color911' || fretType === 'bass911') {
      if (fretType === 'bass911') baseMidi = Math.max(24, baseMidi - 12);
      // Pure 9-11-13-8 per octave in strict ascending pitch order (rows 1..4 = 9, 11, 13, 8)
      pattern = [colors.ninth, colors.eleventh, colors.thirteenth, 12];
      capTopOctave = false;
    } else if (fretType === 'color246') {
      // 3 repeating notes per octave: 2 - 4 - 6 above the chord root (9th, 11th, 13th), ascending, no octave cap
      pattern = [colors.ninth, colors.eleventh, colors.thirteenth];
      capTopOctave = false;
    } else if (QUALITY_IV[fretType]) {
      // fixed chord type on the current chord's root (half-dim, dim7, aug7, sus2, sus4, 7b5, 6, ...)
      pattern = QUALITY_IV[fretType];
    } else if (fretType === 'scale') {
      baseMidi = octBase + ctx.root;
      pattern = Scales.byId[ctx.scaleId].intervals;
    } else if (fretType === 'blackNotes') {
      // the notes the scale does not use ("black notes"), from the key's tonic upward
      baseMidi = octBase + ctx.root;
      const inScale = Scales.byId[ctx.scaleId].intervals.map(mod12);
      pattern = [];
      for (let iv = 1; iv < 12; iv++) if (!inScale.includes(iv)) pattern.push(iv);
      if (!pattern.length) pattern = [0];
    } else if (KEY_NOTE_SCALE[fretType]) {
      // key-relative pentatonic / blues: always from the key's tonic
      baseMidi = octBase + ctx.root;
      pattern = KEY_NOTE_SCALE[fretType];
    } else if (CHORD_NOTE_SCALE[fretType]) {
      // chord-relative pentatonic / blues: from the current chord's root (baseMidi is already that root)
      pattern = CHORD_NOTE_SCALE[fretType];
    } else if (fretType === 'chScale') {
      // the key's own notes, started on the current chord's root: the chord's mode (Dorian over ii, ...)
      const off = mod12(ctx.root - current.root);
      pattern = Scales.byId[ctx.scaleId].intervals.map(iv => (iv + off) % 12).sort((a, b) => a - b);
    } else if (fretType === 'triad') {
      pattern = current.intervals.slice(0, 3);
    } else if (fretType === 'base') {
      pattern = current.intervals;
    } else if (fretType === 'ext9') {
      // Ascending pitch order within the octave: 1 - 2(9) - 3 - 5 - 7 (+ top root cap)
      pattern = [0, colors.ninth, current.intervals[1], current.intervals[2], current.intervals[3]];
    } else if (fretType === 'ext13') {
      // Ascending pitch order within the octave: 1 - 2(9) - 3 - 5 - 6(13) - 7 (+ top root cap)
      pattern = [0, colors.ninth, current.intervals[1], current.intervals[2], colors.thirteenth, current.intervals[3]];
    } else if (fretType === 'dim7') {
      // Follows chord quality:
      //  - minor-third chords (m7, m(maj7), m7b5, dim7): true dim7 on the chord root (m6b5 colour)
      //  - major-third chords (maj7, 7, maj7#5): dim7 a half step above the root,
      //    i.e. the rootless 7b9 sound over dominants / a passing dim over major
      pattern = (current.intervals[1] === 3) ? [0, 3, 6, 9] : [1, 4, 7, 10];
    } else if (fretType === 'aug') {
      pattern = [0, 4, 8];
    } else if (fretType === 'sus4') {
      pattern = [0, 5, 7, 10];
    } else if (fretType === 'shell') {
      pattern = [0, current.intervals[1], current.intervals[3]];
    } else if (fretType === 'six') {
      pattern = [...current.intervals.slice(0, 3), colors.thirteenth];
    } else if (fretType === 'add9') {
      pattern = [0, colors.ninth, current.intervals[1], current.intervals[2]];
    } else if (fretType === 'root') {
      // Ascending rootless voicing within the octave: 2(9) - 3 - 5 - 7
      pattern = [colors.ninth, current.intervals[1], current.intervals[2], current.intervals[3]];
    }

    const octaves = ctx.octaves;
    const totalSteps = pattern.length * octaves;
    const strings = [];
    for (let i = 0; i < totalSteps; i++) {
      const octaveShift = Math.floor(i / pattern.length) * 12;
      const interval = pattern[i % pattern.length];
      strings.push(baseMidi + interval + octaveShift);
    }
    if (capTopOctave) {
      // Cap the column on the exact octave of its lowest note
      strings.push(baseMidi + pattern[0] + octaves * 12);
    }

    // Highlight the root note of the chord in every octave (e.g., index 0 in 1-3-5-7, index 3 in 9-11-13-8)
    const rootIdxInPattern = pattern.findIndex(iv => (iv % 12) === 0);
    return { notes: strings, patternLen: pattern.length, rootIdxInPattern };
  }

  // Held-finger chord columns: one row per inversion
  const CHORD_ROW_NAMES = ['Root', '1st', '2nd', '3rd'];
  function chordRows(fretId, ctx) {
    const chord = ctx.chord;
    const iv = chord.intervals;
    const names = ctx.noteNames || Scales.noteNamesFlat;
    let stack;
    if (fretId === 'cTriad')   stack = iv.slice(0, 3);
    else if (fretId === 'c7')  stack = iv.slice(0, 4);
    else if (fretId === 'c9')  stack = [0, iv[1], iv[3], 14];
    else                       stack = [0, iv[1], iv[3], 21];
    const base = 45 + mod12(chord.root - 45);
    return stack.map((_, k) => {
      const semis = [...stack.slice(k), ...stack.slice(0, k).map(v => v + 12)];
      const ns = semis.map(v => base + v);
      return { notes: ns, label: CHORD_ROW_NAMES[k], names: ns.map(m => names[m % 12]).join(' ') };
    });
  }

  // The number shown beside a note
  const KEY_NUMERALS = ['I', '\u266DII', 'II', '\u266DIII', 'III', 'IV', '\u266FIV', 'V', '\u266DVI', 'VI', '\u266DVII', 'VII'];
  const CHORD_NUMBERS = ['1', '\u266D2', '2', '\u266D3', '3', '4', '\u266D5', '5', '\u266D6', '6', '\u266D7', '7'];

  function keyNumeral(midi, fretId, ctx) {
    const pc = mod12(midi - ctx.root);
    const bluesCol = fretId === 'bluesMaj' || fretId === 'bluesMin';
    if (pc === 6 && (bluesCol || Scales.byId[ctx.scaleId].isBlues)) return '\u266DV'; // the blue note is a flat 5
    return KEY_NUMERALS[pc];
  }

  function degreeLabel(midi, col, ctx) {
    if (ctx.degreeMode === 'frame' && frame(col, ctx) === 'chord') {
      return CHORD_NUMBERS[mod12(midi - ctx.chord.root)];
    }
    return keyNumeral(midi, col.id, ctx);
  }

  root.Columns = { catalog, byId, presets, qualities: QUALITIES, notes, chordRows, label, frame, degreeLabel, colorOffsets };
})(typeof window !== 'undefined' ? window : this);
