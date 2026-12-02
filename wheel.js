/* wheel.js — the chord wheel as a drop-in part: three rings (minor triads, major triads, 12 notes) on a canvas.
 *
 *   <script src="scales.js"></script>
 *   <script src="theme.js"></script>            (optional: the look shared with key-menu.js and the page)
 *   <script src="synth-engine.js"></script>     (window.Synth: it makes the sound)
 *   <script src="wheel.js"></script>
 *
 *   const wheel = ChordWheel.mount(canvasEl, {
 *     root: 0, scale: 'ionian',                 // the key (see scales.js for the scale ids)
 *     noteNames: ['C','Db',...],                // default: flats
 *     order: 'chromatic',                       // or 'fifths'
 *     chordSound: true,                         // false = chord buttons only select (silent)
 *     size: 0.9,                                // fraction of the canvas the wheel fills
 *     holdButton: true,                         // false = hide the small HOLD ONLY toggle in the corner of the canvas
 *     theme: { shading: 'spectrum' },           // look overrides for this wheel only (settings are listed in theme.js)
 *     chordTone: () => tone, noteTone: () => tone, noteSustain: () => 0.6,    // tone objects (or functions returning them)
 *     onChord(sel) { },                         // the current chord changed: sel = { deg, parallel, chord, reason }
 *     onEvent(ev) { },                          // every press / release, for recording (see below)
 *     onHubTap() { }                            // the center hub was tapped (open a key menu, say)
 *   });
 *
 *   wheel.setKey(root, scaleId)       wheel.configure({ order, chordSound, size, noteNames, holdNumbers })
 *   wheel.setTheme({ ... })           per-wheel look overrides
 *   wheel.getChord()                  the current chord object (the last one touched; it stays after release)
 *   wheel.getSelection()              { deg, parallel }          wheel.setSelection(deg, parallel)
 *   wheel.pressChord(id, deg, parallel)  /  wheel.release(id)    hold a chord from code or the keyboard
 *   wheel.releaseAll()   wheel.resize()   wheel.redraw()   wheel.destroy()
 *
 * Events (onEvent): { type: 'chordOn' | 'chordOff' | 'noteOn' | 'noteOff', id, time, ... }
 *   chordOn  adds deg, parallel, root, name, midis      noteOn  adds pc, midi
 * 'id' pairs an On with its Off. Everything needed to replay a performance is in these events.
 */
(function (root) {
  'use strict';

  const POS_STEP = Math.PI / 6;
  const FLAT = '\u266D', SHARP = '\u266F';
  const FALLBACK_THEME = { base: 'dark', hueMode: 'key', hue: 210, shading: 'distance', chordAccent: 'amber', holdNumbers: false };
  const CHORD_NUM = { 0: '1', 3: '\u266D3', 4: '3', 6: '\u266D5', 7: '5', 8: '\u266F5', 10: '\u266D7', 11: '7' };
  const circDist = (a, b) => { const d = Math.abs(a - b) % 12; return Math.min(d, 12 - d); };
  const val = (x) => (typeof x === 'function' ? x() : x);

  function mount(canvas, opts) {
    opts = opts || {};
    const Synth = opts.synth || root.Synth;
    const Scales = root.Scales;
    const ctx = canvas.getContext('2d');
    canvas.style.touchAction = 'none';

    let names = opts.noteNames || Scales.noteNamesFlat;
    let rootIdx = opts.root || 0;
    let scaleId = opts.scale || 'ionian';
    let order = opts.order || 'chromatic';
    let chordSound = opts.chordSound !== false;
    let size = opts.size || 0.9;
    let selDeg = 0, selParallel = false;
    let tid = 0;
    const touches = new Map();     // pointer id (or 'k:Digit1', ...) -> { target, voices, hubTap, evId }

    // ---- theory ----
    const chordsOfKey = () => Scales.diatonicChords(rootIdx, scaleId, names);
    const chordCount = () => chordsOfKey().length;
    const posOfRel = (rel) => (order === 'fifths' ? (rel * 7) % 12 : rel);
    const relOfPos = (pos) => (order === 'fifths' ? (pos * 7) % 12 : pos);   // 7 x 7 = 49 = 1 (mod 12)
    const posAngle = (pos) => -Math.PI / 2 + pos * POS_STEP;                 // centre of note cell `pos`
    const chordIntervals = (chord) => (chord.blues ? chord.intervals : chord.triad);

    function currentChord() {
      const chords = chordsOfKey();
      const base = chords[Math.min(selDeg, chords.length - 1)];
      return selParallel ? Scales.parallelOf(base, names) : base;
    }

    function emit(ev) {
      ev.time = (root.performance || Date).now();
      if (opts.onEvent) opts.onEvent(ev);
    }

    // ---- layout ----
    // 12 note positions with the tonic at the top (chromatic: semitones; fifths: steps around the circle of fifths).
    // Each chord of the key owns the part of the ring nearest its root's position, so its two triad buttons
    // sit under their own root note, and no button exists for the notes outside the key.
    function getMetrics() {
      const rect = canvas.getBoundingClientRect();
      const cx = rect.width / 2, cy = rect.height / 2;
      const maxR = (Math.min(cx, cy) - 8) * size;
      // hub (key) | minor triads | major triads | notes
      return { width: rect.width, height: rect.height, cx, cy, maxR, hubR: maxR * 0.17, r1: maxR * 0.44, r2: maxR * 0.72 };
    }

    function getSlices() {
      const items = chordsOfKey().map((chord, deg) => ({
        deg, chord, pos: posOfRel((((chord.root - rootIdx) % 12) + 12) % 12)
      }));
      items.sort((a, b) => a.pos - b.pos);
      const n = items.length;
      items.forEach((it, i) => {
        const prev = items[(i + n - 1) % n], next = items[(i + 1) % n];
        const pp = prev.pos < it.pos ? prev.pos : prev.pos - 12;
        const np = next.pos > it.pos ? next.pos : next.pos + 12;
        it.p0 = (pp + it.pos) / 2;   // the slice runs halfway to each neighbouring chord root
        it.p1 = (it.pos + np) / 2;
      });
      return items;
    }

    function chordTarget(deg, parallel) {
      const base = chordsOfKey()[deg];
      const chord = parallel ? Scales.parallelOf(base, names) : base;
      return { kind: 'chord', deg, parallel, chord, key: 'c:' + deg + (parallel ? 'p' : 'd') };
    }

    function targetAt(x, y, m) {
      const dx = x - m.cx, dy = y - m.cy, dist = Math.hypot(dx, dy);
      if (dist <= m.hubR) return { kind: 'hub', key: 'hub' };
      if (dist > m.maxR) return null;
      let pos = (Math.atan2(dy, dx) + Math.PI / 2) / POS_STEP;
      pos = ((pos % 12) + 12) % 12;
      if (dist >= m.r2) {
        const p = Math.floor(pos + 0.5) % 12;
        return { kind: 'note', pos: p, pc: (rootIdx + relOfPos(p)) % 12, key: 'n:' + p };
      }
      let best = null;
      getSlices().forEach(s => { if (!best || circDist(pos, s.pos) < circDist(pos, best.pos)) best = s; });
      const ring = dist < m.r1 ? 'minor' : 'major';
      const parallel = (ring === 'minor') !== (best.chord.triad[1] === 3);
      return chordTarget(best.deg, parallel);
    }

    // ---- theme ----
    // The look comes from Theme (theme.js) so the wheel and the key menu share it; opts.theme overrides per wheel.
    let localHold = null;
    function theme() {
      const t = Object.assign({}, root.Theme ? root.Theme.get() : FALLBACK_THEME, opts.theme || {});
      if (!root.Theme && localHold !== null) t.holdNumbers = localHold;
      return t;
    }
    function setHold(v) {
      if (root.Theme) root.Theme.set({ holdNumbers: v }); else { localHold = v; draw(); }
    }

    // colour helpers: surfaces / lines / text are written as for the dark look; the light look mirrors the lightness
    function makePalette(t, keyHue) {
      const light = t.base === 'light';
      const hue = t.hueMode === 'fixed' ? t.hue : keyHue;
      const hsl = (h, s, l, a) => 'hsla(' + (((h % 360) + 360) % 360).toFixed(1) + ',' + Math.round(s) + '%,' + l.toFixed(1) + '%,' + (a == null ? 1 : a) + ')';
      return {
        light, hue,
        fill: (h, s, l, a) => hsl(h, s, light ? 100 - 0.6 * l : l, a),
        line: (h, s, l, a) => hsl(h, s, light ? 100 - 0.8 * l : l, a),
        text: (h, s, l, a) => hsl(h, s, light ? 100 - l : l, a),
        // hue of a wheel position, and how "close to home" it is (1 = home, 0 = the far side)
        hueAt: (pos) => (t.shading === 'spectrum' ? hue + pos * 30 : hue),
        bright: (pos) => {
          const near = 1 - Math.min(circDist(pos, 0), 6) / 6;
          return t.shading === 'distance' ? near : (t.shading === 'spectrum' ? 0.55 + 0.45 * near : 0.6);
        },
        chordHue: t.chordAccent === 'complement' ? hue + 180 : 38
      };
    }

    function romanFor(rel, scaleIv) {
      const r = { 0: 'I', 1: FLAT + 'II', 2: 'II', 3: FLAT + 'III', 4: 'III', 5: 'IV', 7: 'V', 8: FLAT + 'VI', 9: 'VI', 10: FLAT + 'VII', 11: 'VII' };
      r[6] = scaleIv.includes(5) ? FLAT + 'V' : SHARP + 'IV';
      return r[rel];
    }

    // ---- drawing ----
    function annularSlice(m, innerR, outerR, a0, a1, fill, stroke, lineWidth) {
      ctx.beginPath();
      ctx.arc(m.cx, m.cy, outerR, a0, a1);
      ctx.arc(m.cx, m.cy, innerR, a1, a0, true);
      ctx.closePath();
      ctx.fillStyle = fill;
      ctx.fill();
      ctx.lineWidth = lineWidth || 2;
      ctx.strokeStyle = stroke;
      ctx.stroke();
    }

    function glowSlice(m, innerR, outerR, a0, a1, fill, stroke, lineWidth, glow, blur) {
      ctx.save();
      ctx.shadowColor = glow;
      ctx.shadowBlur = blur;
      annularSlice(m, innerR, outerR, a0, a1, fill, stroke, lineWidth);
      ctx.restore();
    }

    function pill(x, y, w, h, r) {
      ctx.beginPath();
      ctx.moveTo(x + r, y);
      ctx.arcTo(x + w, y, x + w, y + h, r);
      ctx.arcTo(x + w, y + h, x, y + h, r);
      ctx.arcTo(x, y + h, x, y, r);
      ctx.arcTo(x, y, x + w, y, r);
      ctx.closePath();
    }

    const holdRect = (m) => ({ x: 8, y: m.height - 28, w: 82, h: 20 });

    function drawHub(m, P, line1, line2) {
      ctx.save();
      ctx.shadowColor = P.line(P.hue, 95, 58, 0.55);
      ctx.shadowBlur = 16;
      ctx.beginPath();
      ctx.arc(m.cx, m.cy, m.hubR, 0, Math.PI * 2);
      ctx.fillStyle = P.fill(P.hue, 64, 22);
      ctx.fill();
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = P.line(P.hue, 95, 76, 0.9);
      ctx.stroke();
      ctx.restore();
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = P.light ? '#0b1220' : '#ffffff';
      ctx.font = '700 13px sans-serif';
      ctx.fillText(line1, m.cx, m.cy - 6);
      ctx.fillStyle = P.text(P.hue, 95, 84);
      ctx.font = '600 8px sans-serif';
      ctx.fillText(line2, m.cx, m.cy + 8);
    }

    function drawHoldButton(m, P, on) {
      const r = holdRect(m);
      pill(r.x, r.y, r.w, r.h, 10);
      ctx.fillStyle = on ? P.fill(P.hue, 64, 22) : P.fill(P.hue, 30, 10, 0.7);
      ctx.fill();
      ctx.lineWidth = 1.4;
      ctx.strokeStyle = on ? P.line(P.hue, 95, 76, 0.9) : P.line(P.hue, 40, 45, 0.45);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(r.x + 11, r.y + r.h / 2, 3.5, 0, Math.PI * 2);
      ctx.fillStyle = on ? P.text(P.hue, 95, 84) : P.text(P.hue, 25, 45);
      ctx.fill();
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.font = '700 9.5px sans-serif';
      ctx.fillStyle = on ? P.text(P.hue, 95, 88) : P.text(P.hue, 30, 62);
      ctx.fillText('HOLD ONLY', r.x + 20, r.y + r.h / 2 + 0.5);
      ctx.textAlign = 'center';
    }

    function draw() {
      const m = getMetrics();
      ctx.clearRect(0, 0, m.width, m.height);

      const t = theme();
      const P = makePalette(t, Scales.hue(scaleId));
      const hue = P.hue, light = P.light, ch = P.chordHue;
      const U = Math.max(0.6, Math.min(1.8, (m.maxR - m.r2) / 41));    // scale of the text on the note ring

      const pressed = new Set();
      let chordHeld = false;
      touches.forEach(tc => {
        if (!tc.target) return;
        pressed.add(tc.target.key);
        if (tc.target.kind === 'chord') chordHeld = true;
      });
      const curKey = 'c:' + selDeg + (selParallel ? 'p' : 'd');
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      // --- the two triad rings (lit ones are drawn last so their glow is not painted over) ---
      const ops = [];
      getSlices().forEach(sl => {
        const a0 = posAngle(sl.p0), a1 = posAngle(sl.p1), midA = (a0 + a1) / 2;
        const baseMinor = sl.chord.triad[1] === 3;
        ['minor', 'major'].forEach(ring => {
          const isMinor = ring === 'minor';
          const parallel = isMinor !== baseMinor;           // not the chord that is in the key
          const key = 'c:' + sl.deg + (parallel ? 'p' : 'd');
          const chord = parallel ? Scales.parallelOf(sl.chord, names) : sl.chord;
          const rIn = isMinor ? m.hubR : m.r1, rOut = isMinor ? m.r1 : m.r2;
          const isCur = key === curKey, isDown = pressed.has(key), lit = isCur || isDown;
          const h = P.hueAt(sl.pos);
          const g = (sl.pos === 0 && !parallel) ? 1 : P.bright(sl.pos);     // home chord always shows in the key colour

          ops.push({ lit, fn() {
            let fill, stroke, lw = 1.4;
            if (isDown)         { fill = P.fill(h, 78, 40); stroke = P.line(h, 100, 88); lw = 2.4; }
            else if (isCur)     { fill = P.fill(h, 70, 30); stroke = P.line(h, 95, 76, 0.95); lw = 2.4; }
            else if (parallel)  { fill = P.fill(hue, 24, isMinor ? 7 : 9); stroke = P.line(hue, 35, 40, 0.3); }
            else                { fill = P.fill(h, 40 + 24 * g, 10 + 13 * g + (isMinor ? -2 : 3)); stroke = P.line(h, 75, 56 + 14 * g, 0.28 + 0.5 * g); }
            if (lit) glowSlice(m, rIn, rOut, a0, a1, fill, stroke, lw, P.line(h, 95, 58, 0.5), 14);
            else annularSlice(m, rIn, rOut, a0, a1, fill, stroke, lw);

            const midR = (rIn + rOut) / 2;
            const tx = m.cx + Math.cos(midA) * midR, ty = m.cy + Math.sin(midA) * midR;
            ctx.fillStyle = lit ? P.text(h, 60, 88) : (parallel ? P.text(hue, 20, 45) : P.text(h, 35, 68));
            ctx.font = '600 8px sans-serif';
            ctx.fillText(chord.numeral, tx, ty - 7);
            ctx.fillStyle = lit ? P.text(h, 30, 100) : (parallel ? P.text(hue, 22, 62) : P.text(h, 55, 90));
            ctx.font = '700 ' + (isMinor ? 12 : 13) + 'px sans-serif';
            ctx.fillText(chord.triadName, tx, ty + 6);
          } });
        });
      });
      ops.sort((a, b) => (a.lit ? 1 : 0) - (b.lit ? 1 : 0)).forEach(o => o.fn());

      // --- the note ring: 12 notes; notes outside the key are black (white on a light page) with the letter in a circle ---
      const cur = currentChord();
      const numByRel = new Map();
      chordIntervals(cur).forEach(iv => {
        numByRel.set((((cur.root - rootIdx) % 12) + 12 + iv) % 12, CHORD_NUM[iv] || '');
      });
      const scaleIv = Scales.byId[scaleId].intervals;
      const showChord = !t.holdNumbers || chordHeld;      // hold-only mode: chord highlights exist only while a chord is held
      const noteOps = [];

      for (let p = 0; p < 12; p++) {
        const rel = relOfPos(p);
        const pc = (rootIdx + rel) % 12;
        const inScale = scaleIv.includes(rel);
        const num = numByRel.get(rel);
        const chordLit = num !== undefined && showChord;
        const isDown = pressed.has('n:' + p);
        const isTonic = rel === 0;
        const full = inScale || chordLit || isDown;
        const a0 = posAngle(p - 0.5), a1 = posAngle(p + 0.5), midA = posAngle(p);
        const h = P.hueAt(p), g = isTonic ? 1 : P.bright(p);
        const roman = romanFor(rel, scaleIv);
        const rIn = m.r2, H = m.maxR - rIn;
        const midR = (rIn + m.maxR) / 2;
        const tx = m.cx + Math.cos(midA) * midR, ty = m.cy + Math.sin(midA) * midR;

        if (!full) {
          // out of the key: one solid piece, a line across its middle, the letter in a circle on that line
          noteOps.push({ lit: false, fn() {
            const fill = light ? '#ffffff' : '#06080d', edge = light ? '#cfd6e4' : '#1c2438';
            annularSlice(m, rIn, m.maxR, a0, a1, fill, edge, 1.4);
            const lineR = midR, pad = 0.05;
            ctx.beginPath();
            ctx.arc(m.cx, m.cy, lineR, a0 + pad, a1 - pad);
            ctx.lineWidth = 1;
            ctx.strokeStyle = light ? '#b8c2d6' : '#2a3550';
            ctx.stroke();
            const rc = Math.max(7, Math.min(H * 0.27, lineR * (a1 - a0) * 0.35));
            ctx.beginPath();
            ctx.arc(tx, ty, rc, 0, Math.PI * 2);
            ctx.fillStyle = fill;
            ctx.fill();
            ctx.lineWidth = 1.2;
            ctx.strokeStyle = light ? '#94a3b8' : '#3a4766';
            ctx.stroke();
            ctx.fillStyle = light ? '#1e293b' : '#aab5cc';
            ctx.font = '700 ' + Math.max(8, Math.min(rc * 1.05, 13 * U)).toFixed(1) + 'px sans-serif';
            ctx.fillText(names[pc], tx, ty + 0.5);
            // roman numeral, with a halo so the dividing line never runs through it
            ctx.font = '600 ' + (7 * U).toFixed(1) + 'px sans-serif';
            ctx.lineWidth = 3;
            ctx.strokeStyle = fill;
            ctx.strokeText(roman, tx, ty + rc + 5 * U);
            ctx.fillStyle = light ? '#64748b' : '#566178';
            ctx.fillText(roman, tx, ty + rc + 5 * U);
          } });
          continue;
        }

        const lit = isDown || isTonic || chordLit;
        noteOps.push({ lit, fn() {
          let fill, stroke, lw = 1.4, glow = null;
          let main, sub;
          if (isDown) {
            fill = light ? '#0f172a' : '#f8fafc'; stroke = light ? '#000000' : '#ffffff'; lw = 2.2;
            main = light ? '#f8fafc' : '#0f172a'; sub = light ? '#94a3b8' : '#475569';
          } else if (isTonic) {
            // the active key: same colours as the centre cell of the key menu
            fill = P.fill(hue, 64, 22); stroke = P.line(hue, 95, 76, 0.9); lw = 2.6; glow = P.line(hue, 95, 58, 0.55);
            main = P.text(hue, 82, 95); sub = P.text(hue, 70, 80);
          } else if (chordLit) {
            fill = chordHeld ? P.fill(ch, 90, 44) : P.fill(ch, 80, 22); stroke = P.line(ch, 95, 62);
            main = chordHeld ? P.text(ch, 100, 96) : P.text(ch, 90, 80);
            sub = chordHeld ? P.text(ch, 80, 88) : P.text(ch, 60, 70);
          } else {
            fill = P.fill(h, 40 + 24 * g, 10 + 13 * g); stroke = P.line(h, 75, 56 + 14 * g, 0.28 + 0.5 * g);
            main = P.text(h, 75, 78 + 12 * g); sub = P.text(h, 40, 62 + 10 * g);
          }
          if (glow) glowSlice(m, rIn, m.maxR, a0, a1, fill, stroke, lw, glow, 14); else annularSlice(m, rIn, m.maxR, a0, a1, fill, stroke, lw);
          if (chordLit && (isTonic || isDown)) {
            // the key / pressed colour wins the cell; a thin chord-colour frame inside shows it is also in the chord
            annularSlice(m, rIn + 3, m.maxR - 3, a0 + 0.03, a1 - 0.03, 'rgba(0,0,0,0)', P.line(ch, 95, 62), 1.8);
          }

          ctx.fillStyle = main;
          ctx.font = (isTonic ? 800 : 700) + ' ' + (13 * U).toFixed(1) + 'px sans-serif';
          ctx.fillText(names[pc], tx, ty + (chordLit ? -12.5 : -6) * U);
          ctx.fillStyle = sub;
          ctx.font = '600 ' + (8 * U).toFixed(1) + 'px sans-serif';
          ctx.fillText(roman, tx, ty + (chordLit ? 0.5 : 8) * U);
          if (chordLit) {
            // the chord number (1 3 5 7) in a small badge, only while the chord is highlighted
            const by = ty + 13 * U;
            ctx.beginPath();
            ctx.arc(tx, by, 6.4 * U, 0, Math.PI * 2);
            ctx.fillStyle = P.fill(ch, 85, 10);
            ctx.fill();
            ctx.lineWidth = 1.2;
            ctx.strokeStyle = P.line(ch, 95, 60);
            ctx.stroke();
            ctx.fillStyle = P.text(ch, 100, 78);
            ctx.font = '800 ' + (8.5 * U).toFixed(1) + 'px sans-serif';
            ctx.fillText(num, tx, by + 0.5);
          }
        } });
      }
      noteOps.sort((a, b) => (a.lit ? 1 : 0) - (b.lit ? 1 : 0)).forEach(o => o.fn());

      // ring edges
      [m.r1, m.r2].forEach(r => {
        ctx.beginPath();
        ctx.arc(m.cx, m.cy, r, 0, Math.PI * 2);
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = P.line(hue, 45, 38, 0.55);
        ctx.stroke();
      });

      // hub shows the key (tap it: onHubTap)
      drawHub(m, P, names[rootIdx], Scales.byId[scaleId].short.toUpperCase());
      if (opts.holdButton !== false) drawHoldButton(m, P, !!t.holdNumbers);
    }

    // ---- playing ----
    function chordMidis(chord) {
      const base = 48 + (((chord.root - 48) % 12) + 12) % 12;   // chord sits in C3..B3 (+ its tones above)
      return chordIntervals(chord).map(iv => base + iv);
    }

    function enter(touch, target, id) {
      touch.target = target;
      touch.voices = [];
      touch.evId = null;
      if (!target) return;
      const evId = id + '#' + (++tid);
      if (target.kind === 'chord') {
        selDeg = target.deg;
        selParallel = target.parallel;
        const midis = chordMidis(target.chord);
        if (chordSound) {
          const vel = 0.55 / Math.sqrt(midis.length / 2);
          midis.forEach(mi => touch.voices.push(
            Synth.hold(mi, val(opts.chordTone) || Synth.presets.harp,
                       { velocity: vel, sustain: val(opts.chordSustain) || 0.7, bus: 'chords' })));
        }
        touch.evId = evId;
        emit({ type: 'chordOn', id: evId, deg: target.deg, parallel: target.parallel,
               root: target.chord.root, name: target.chord.triadName, midis: midis, sounding: chordSound });
        if (opts.onChord) opts.onChord({ deg: selDeg, parallel: selParallel, chord: target.chord, reason: 'touch' });
      } else if (target.kind === 'note') {
        const midi = 60 + target.pc;
        touch.voices.push(Synth.hold(midi, val(opts.noteTone) || Synth.presets.harp,
                                     { velocity: 0.8, sustain: val(opts.noteSustain) || 0.6 }));
        touch.evId = evId;
        emit({ type: 'noteOn', id: evId, pc: target.pc, midi: midi });
      }
    }

    function leave(touch) {
      touch.voices.forEach(v => Synth.release(v));
      touch.voices = [];
      if (touch.target && touch.evId) {
        emit({ type: touch.target.kind === 'chord' ? 'chordOff' : 'noteOff', id: touch.evId });
      }
      touch.evId = null;
    }

    function releaseAll() { touches.forEach(t => leave(t)); }

    function xy(e) {
      const r = canvas.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    }

    function onDown(e) {
      e.preventDefault();
      Synth.ensure();
      if (touches.has(e.pointerId)) return;
      const p = xy(e);
      if (opts.holdButton !== false) {
        const r = holdRect(getMetrics());
        if (p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h) { setHold(!theme().holdNumbers); return; }
      }
      try { canvas.setPointerCapture(e.pointerId); } catch (_) {}
      const target = targetAt(p.x, p.y, getMetrics());
      const touch = { target: null, voices: [], hubTap: !!target && target.kind === 'hub', evId: null };
      touches.set(e.pointerId, touch);
      enter(touch, target, 'p' + e.pointerId);
      draw();
    }

    function onMove(e) {
      const touch = touches.get(e.pointerId);
      if (!touch) return;
      const p = xy(e);
      const target = targetAt(p.x, p.y, getMetrics());
      if ((target ? target.key : null) === (touch.target ? touch.target.key : null)) return;
      leave(touch);
      touch.hubTap = false;
      enter(touch, target, 'p' + e.pointerId);
      draw();
    }

    function onUp(e) {
      const touch = touches.get(e.pointerId);
      if (!touch) return;
      touches.delete(e.pointerId);
      leave(touch);
      const tapped = touch.hubTap && e.type === 'pointerup' && touch.target && touch.target.kind === 'hub';
      draw();
      if (tapped && opts.onHubTap) opts.onHubTap();
    }

    function onBlur() { releaseAll(); touches.clear(); draw(); }

    canvas.addEventListener('pointerdown', onDown);
    canvas.addEventListener('pointermove', onMove);
    canvas.addEventListener('pointerup', onUp);
    canvas.addEventListener('pointercancel', onUp);
    canvas.addEventListener('lostpointercapture', onUp);
    root.addEventListener('pointerup', onUp);
    root.addEventListener('blur', onBlur);

    // ---- sizing ----
    function resize() {
      const rect = canvas.getBoundingClientRect();
      const dpr = root.devicePixelRatio || 1;
      canvas.width = rect.width * dpr;
      canvas.height = rect.height * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      draw();
    }
    const onWinResize = () => resize();
    root.addEventListener('resize', onWinResize);
    const offTheme = root.Theme ? root.Theme.subscribe(() => draw()) : null;

    // ---- public ----
    const api = {
      canvas,
      redraw: draw,
      resize,
      releaseAll,

      setKey(r, id) {
        if (r === rootIdx && id === scaleId) return;
        rootIdx = r; scaleId = id;
        selDeg = Math.min(selDeg, chordCount() - 1);   // the blues wheel has only three chords
        draw();
        if (opts.onChord) opts.onChord({ deg: selDeg, parallel: selParallel, chord: currentChord(), reason: 'key' });
      },

      configure(o) {
        if (o.noteNames) names = o.noteNames;
        if (o.order && o.order !== order) { releaseAll(); order = o.order; }
        if (typeof o.chordSound === 'boolean') {
          chordSound = o.chordSound;
          if (!chordSound) releaseAll();
        }
        if (o.size) size = o.size;
        if (typeof o.holdNumbers === 'boolean') setHold(o.holdNumbers);
        draw();
      },

      // per-wheel look overrides (see theme.js for the settings); the shared Theme still applies to the rest
      setTheme(o) { opts.theme = Object.assign({}, opts.theme || {}, o); draw(); },

      getChord: currentChord,
      getSelection: () => ({ deg: selDeg, parallel: selParallel }),
      setSelection(deg, parallel) {
        selDeg = Math.min(deg, chordCount() - 1);
        selParallel = !!parallel;
        draw();
        if (opts.onChord) opts.onChord({ deg: selDeg, parallel: selParallel, chord: currentChord(), reason: 'api' });
      },

      // hold a chord button from code or the keyboard; id pairs it with release(id)
      pressChord(id, deg, parallel) {
        if (deg >= chordCount() || touches.has(id)) return;
        const touch = { target: null, voices: [], hubTap: false, evId: null };
        touches.set(id, touch);
        enter(touch, chordTarget(deg, !!parallel), id);
        draw();
      },
      release(id) {
        const touch = touches.get(id);
        if (!touch) return;
        touches.delete(id);
        leave(touch);
        draw();
      },

      destroy() {
        releaseAll();
        canvas.removeEventListener('pointerdown', onDown);
        canvas.removeEventListener('pointermove', onMove);
        canvas.removeEventListener('pointerup', onUp);
        canvas.removeEventListener('pointercancel', onUp);
        canvas.removeEventListener('lostpointercapture', onUp);
        root.removeEventListener('pointerup', onUp);
        root.removeEventListener('blur', onBlur);
        root.removeEventListener('resize', onWinResize);
        if (offTheme) offTheme();
      }
    };

    resize();
    return api;
  }

  root.ChordWheel = { mount };
})(typeof window !== 'undefined' ? window : this);
