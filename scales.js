/* scales.js — shared scale + chord-from-scale data for the instrument apps.
 *
 *   <script src="scales.js"></script>
 *
 *   Scales.list                      ordered scales for key menus (modes, minors, Blues)
 *   Scales.byId.dorian               one scale: { id, name, short, intervals, numerals, qualities, chordIntervals }
 *   Scales.noteScales                note-only scales (pentatonics, blues) - no chords, used as strum columns
 *   Scales.diatonicChords(root, id)  the chords of a key: [{ degree, numeral, root, rootName, quality, fullName,
 *                                                         intervals, triad, triadName, blues }]
 *   Scales.chordOf(root, qualityId, names?, key?)   a chord from a root and a quality (see QUALITIES); same shape as above + inKey
 *   Scales.parallelOf(chord)        the other-quality chord at the same root (wheel's parallel triad)
 *   Scales.hue(id)                  a color angle per scale
 *   Scales.noteNamesSharp / noteNamesFlat
 *
 * The 7-note scales get their chords by stacking thirds on every degree.
 * "Blues" is the special 3-chord case: I7 - IV7 - V7 over the 6-note blues scale.
 */
(function (root) {
  'use strict';

  const MAJOR_REF = [0, 2, 4, 5, 7, 9, 11];
  const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII'];
  const QUALITY_BY_INTERVALS = {
    '0,4,7,11': 'maj7', '0,3,7,10': 'm7', '0,4,7,10': '7', '0,3,6,10': 'm7b5',
    '0,3,6,9': 'dim7', '0,3,7,11': 'm(maj7)', '0,4,8,11': 'maj7#5'
  };

  const noteNamesSharp = ['C', 'C\u266F', 'D', 'D\u266F', 'E', 'F', 'F\u266F', 'G', 'G\u266F', 'A', 'A\u266F', 'B'];
  const noteNamesFlat  = ['C', 'D\u266D', 'D', 'E\u266D', 'E', 'F', 'G\u266D', 'G', 'A\u266D', 'A', 'B\u266D', 'B'];

  // Stack diatonic thirds on each degree to get the 7th chords, and name them.
  // opts.numerals overrides the generated roman numerals (generated ones are relative to major).
  function build(id, name, short, intervals, opts) {
    opts = opts || {};
    const chordIntervals = [], qualities = [], numerals = [];
    for (let i = 0; i < 7; i++) {
      const iv = [0, 2, 4, 6].map(d => (((intervals[(i + d) % 7] - intervals[i]) % 12) + 12) % 12);
      chordIntervals.push(iv);
      qualities.push(QUALITY_BY_INTERVALS[iv.join(',')] || '?');
      const minorThird = iv[1] === 3;
      const diff = intervals[i] - MAJOR_REF[i];
      const acc = diff < 0 ? '\u266D' : (diff > 0 ? '\u266F' : '');
      const suffix = iv[2] === 6 ? '\u00B0' : (iv[2] === 8 ? '+' : '');
      numerals.push(acc + (minorThird ? ROMAN[i].toLowerCase() : ROMAN[i]) + suffix);
    }
    return { id, name, short, intervals, numerals: opts.numerals || numerals, qualities, chordIntervals };
  }

  // Blues: six-note scale on the tonic, played over dominant I7 / IV7 / V7.
  // The wheel gets only three slices, so chordRoots says where they sit.
  const blues = {
    id: 'blues',
    name: 'Blues',
    short: 'Blu',
    isBlues: true,
    intervals: [0, 3, 5, 6, 7, 10],
    chordRoots: [0, 5, 7],
    numerals: ['I7', 'IV7', 'V7'],
    qualities: ['7', '7', '7'],
    chordIntervals: [[0, 4, 7, 10], [0, 4, 7, 10], [0, 4, 7, 10]]
  };

  const list = [
    build('ionian',     'Ionian',         'Ion',  [0, 2, 4, 5, 7, 9, 11], { numerals: ['I', 'ii', 'iii', 'IV', 'V', 'vi', 'vii\u00B0'] }),
    build('dorian',     'Dorian',         'Dor',  [0, 2, 3, 5, 7, 9, 10]),
    build('phrygian',   'Phrygian',       'Phr',  [0, 1, 3, 5, 7, 8, 10]),
    build('lydian',     'Lydian',         'Lyd',  [0, 2, 4, 6, 7, 9, 11]),
    build('mixolydian', 'Mixolydian',     'Mix',  [0, 2, 4, 5, 7, 9, 10]),
    build('aeolian',    'Aeolian',        'Aeo',  [0, 2, 3, 5, 7, 8, 10], { numerals: ['i', 'ii\u00B0', 'III', 'iv', 'v', 'VI', 'VII'] }),
    build('locrian',    'Locrian',        'Loc',  [0, 1, 3, 5, 6, 8, 10]),
    build('harmonic',   'Harmonic minor', 'HarM', [0, 2, 3, 5, 7, 8, 11], { numerals: ['i', 'ii\u00B0', 'III+', 'iv', 'V', 'VI', 'vii\u00B0'] }),
    build('melodic',    'Melodic minor',  'MelM', [0, 2, 3, 5, 7, 9, 11], { numerals: ['i', 'ii', 'III+', 'IV', 'V', 'vi\u00B0', 'vii\u00B0'] }),
    blues
  ];

  const byId = {};
  list.forEach(s => { byId[s.id] = s; });

  // Note-only scales: no chords of their own, so they live in strum columns (always from the key's tonic)
  const noteScales = [
    { id: 'pentMaj',  name: 'Pentatonic major', label: 'Pent Maj',  intervals: [0, 2, 4, 7, 9] },
    { id: 'pentMin',  name: 'Pentatonic minor', label: 'Pent Min',  intervals: [0, 3, 5, 7, 10] },
    { id: 'bluesMaj', name: 'Major blues',      label: 'Maj Blues', intervals: [0, 2, 3, 4, 7, 9] },
    { id: 'bluesMin', name: 'Minor blues',      label: 'Min Blues', intervals: [0, 3, 5, 6, 7, 10] }
  ];

  function triadSuffix(iv) {
    const t = iv[1], f = iv[2];
    if (t === 4 && f === 7) return '';
    if (t === 3 && f === 7) return 'm';
    if (t === 3 && f === 6) return '\u00B0';
    if (t === 4 && f === 8) return '+';
    return '?';
  }

  // The chords of a key (root = 0..11, id = a scale id). names = note-name array (default flats).
  function diatonicChords(rootIndex, id, names) {
    names = names || noteNamesFlat;
    const scale = byId[id];
    return (scale.chordRoots || scale.intervals).map((interval, idx) => {
      const chordRoot = (rootIndex + interval) % 12;
      return {
        degree: idx,
        numeral: scale.numerals[idx],
        root: chordRoot,
        rootName: names[chordRoot],
        quality: scale.qualities[idx],
        fullName: names[chordRoot] + scale.qualities[idx],
        intervals: scale.chordIntervals[idx],
        triad: scale.chordIntervals[idx].slice(0, 3),
        triadName: names[chordRoot] + (scale.isBlues ? '7' : triadSuffix(scale.chordIntervals[idx])),
        blues: !!scale.isBlues
      };
    });
  }

  // The other-quality chord at the same root: a minor-third chord becomes major, a major-third chord minor
  // (the wheel's "parallel" triad). Same shape as a diatonicChords() entry.
  function parallelOf(c, names) {
    names = names || noteNamesFlat;
    const t = c.triad[1], f = c.triad[2];
    const toMajor = (t === 3 && f === 7) || (t === 3 && f === 6);
    const q = toMajor ? 'maj7' : 'm7';
    return {
      degree: c.degree,
      numeral: toMajor ? c.numeral.replace('\u00B0', '').toUpperCase() : c.numeral.replace('+', '').toLowerCase(),
      root: c.root,
      rootName: c.rootName,
      quality: q,
      fullName: names[c.root] + q,
      intervals: toMajor ? [0, 4, 7, 11] : [0, 3, 7, 10],
      triad: toMajor ? [0, 4, 7] : [0, 3, 7],
      triadName: names[c.root] + (c.blues ? 'm7' : (toMajor ? '' : 'm')),
      blues: !!c.blues
    };
  }

  // Chords by quality, for instruments that choose a quality themselves (the chord board).
  // iv = the chord's four notes (its natural seventh); the triad is the first three. seventh = a "seventh" quality.
  const QUALITIES = {
    maj:  { s: '',          iv: [0, 4, 7, 11] },
    min:  { s: 'm',         iv: [0, 3, 7, 10] },
    dim:  { s: '\u00B0',    iv: [0, 3, 6, 9] },
    aug:  { s: '+',         iv: [0, 4, 8, 11] },
    sus4: { s: 'sus4',      iv: [0, 5, 7, 10] },
    maj7: { s: 'maj7',      iv: [0, 4, 7, 11], seventh: true },
    m7:   { s: 'm7',        iv: [0, 3, 7, 10], seventh: true },
    '7':  { s: '7',         iv: [0, 4, 7, 10], seventh: true },
    m7b5: { s: 'm7\u266D5', iv: [0, 3, 6, 10], seventh: true },
    dim7: { s: '\u00B07',   iv: [0, 3, 6, 9], seventh: true }
  };
  const REL_NUMERALS = ['I', '\u266DII', 'II', '\u266DIII', 'III', 'IV', '\u266FIV', 'V', '\u266DVI', 'VI', '\u266DVII', 'VII'];

  // chordOf(rootPc, qualityId, names?, key?)  key = { root, scale }
  // Same shape as a diatonicChords() entry, plus qualityId, seventh, inKey.
  // degree = the position of this root among the key's chords (null if the root is not one of them);
  // inKey = the key has this very chord (same notes) on that root.
  function chordOf(rootPc, qid, names, key) {
    names = names || noteNamesFlat;
    const q = QUALITIES[qid];
    if (!q) return null;
    const triad = q.iv.slice(0, 3);
    let degree = null, inKey = false, numeral;
    if (key) {
      const kc = diatonicChords(key.root, key.scale, names);
      const i = kc.findIndex(c => c.root === rootPc);
      if (i >= 0) {
        degree = i;
        inKey = q.seventh ? kc[i].intervals.join() === q.iv.join() : kc[i].triad.join() === triad.join();
        if (inKey) numeral = kc[i].numeral;
      }
    }
    if (!numeral) {
      const n = REL_NUMERALS[(((rootPc - (key ? key.root : 0)) % 12) + 12) % 12];
      numeral = q.iv[1] === 3 ? n.toLowerCase() : n;
    }
    return {
      degree, numeral, root: rootPc, rootName: names[rootPc], quality: qid, qualityId: qid,
      fullName: names[rootPc] + q.s, intervals: q.iv, triad, triadName: names[rootPc] + q.s,
      blues: false, seventh: !!q.seventh, inKey
    };
  }

  // A color angle (0-360) for each scale, shared by the key menu and the wheel's hub
  function hue(id) {
    const i = list.findIndex(s => s.id === id);
    return (((i < 0 ? 0 : i) % list.length) / list.length) * 360;
  }

  root.Scales = { list, byId, noteScales, diatonicChords, parallelOf, chordOf, QUALITIES, hue, triadSuffix, noteNamesSharp, noteNamesFlat,
                  get: id => byId[id] };
})(typeof window !== 'undefined' ? window : this);
