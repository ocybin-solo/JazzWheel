/* wheel.js — the chord wheel as a drop-in part: two chord rings (minor and major triads) on a canvas.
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
 *   });
 *
 *   wheel.setKey(root, scaleId)       wheel.configure({ order, chordSound, size, noteNames, holdNumbers, octave })
 *   wheel.setTheme({ ... })           per-wheel look overrides
 *   wheel.getChord()                  the current chord object (the last one touched; it stays after release)
 *   wheel.getSelection()              { deg, parallel }          wheel.setSelection(deg, parallel)
 *   wheel.pressChord(id, deg, parallel)  /  wheel.release(id)    hold a chord from code or the keyboard
 *   wheel.releaseAll()   wheel.resize()   wheel.redraw()   wheel.destroy()
 *   wheel.getOctave() / wheel.setOctave(n)   the octave shift of every chord on the wheel (-2..+2, 0 = chords in C3..B3)
 *
 * The octave radial: a slice at the bottom of the wheel. Its inner button (arrow up) raises the octave of the next
 * chords you play; its outer button (arrow down, with the current shift written in it) lowers it. Tapping it makes
 * no sound; it only changes the chords pressed after it.
 *     opts.onOctave(n) is called whenever the shift changes.
 *
 * Events (onEvent): { type: 'chordOn' | 'chordOff' | 'noteOn' | 'noteOff', id, time, ... }
 *   chordOn  adds deg, parallel, root, name, midis      noteOn  adds pc, midi
 * 'id' pairs an On with its Off. Everything needed to replay a performance is in these events.
 */
(function (root) {
  'use strict';

  const POS_STEP = Math.PI / 6;
  const OCT_MIN = -2, OCT_MAX = 2;   // octave shift range of the chords
  const WEDGE = 1.5;                 // width of the octave radial, in note positions (1.5 = 45 degrees)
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
    let octShift = 0;              // octave shift applied to the next chords pressed
    let tid = 0;
    const touches = new Map();     // pointer id (or 'k:Digit1', ...) -> { target, voices, evId }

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
      // Two playable chord rings fill the wheel: inner = parallel/minor quality, outer = major quality.
      return { width: rect.width, height: rect.height, cx, cy, maxR, r1: maxR * 0.48 };
    }

    const wrap12 = (x) => ((x % 12) + 12) % 12;

    // Each slice gets p0..p1 (its share of the note positions) and a0..a1 (where it is drawn).
    //   chromatic: a slice runs halfway to each neighbouring chord root, so it sits under its own root.
    //   fifths:    the chords' roots are bunched on one side of the circle, so "halfway to the neighbour" would
    //              hand almost the whole empty far side to the two end chords (that was the lopsided slices).
    //              Instead every chord gets an equal slice, in circle-of-fifths order, the tonic near the top.
    // The octave radial then takes WEDGE positions at the bottom and the chord slices share what is left.
    function getSlices() {
      const items = chordsOfKey().map((chord, deg) => ({
        deg, chord, pos: posOfRel(wrap12(chord.root - rootIdx))
      }));
      const n = items.length;
      if (order === 'fifths') {
        items.forEach(it => { it.sp = it.pos > 6 ? it.pos - 12 : it.pos; });   // signed: IV is -1, V is +1
        items.sort((a, b) => a.sp - b.sp);
        const w = 12 / n, ti = Math.max(0, items.findIndex(it => it.pos === 0));
        items.forEach((it, i) => { it.p0 = (i - ti) * w - w / 2; it.p1 = (i - ti) * w + w / 2; });
      } else {
        items.sort((a, b) => a.pos - b.pos);
        items.forEach((it, i) => {
          const prev = items[(i + n - 1) % n], next = items[(i + 1) % n];
          const pp = prev.pos < it.pos ? prev.pos : prev.pos - 12;
          const np = next.pos > it.pos ? next.pos : next.pos + 12;
          it.p0 = (pp + it.pos) / 2;   // the slice runs halfway to each neighbouring chord root
          it.p1 = (it.pos + np) / 2;
        });
      }
      // open the gap for the octave radial at the slice boundary nearest the bottom (position 6)
      let cut = items[0].p0;
      items.forEach(it => { if (circDist(it.p0, 6) < circDist(cut, 6)) cut = it.p0; });
      const k = (12 - WEDGE) / 12, start = 6 + WEDGE / 2;
      items.forEach(it => {
        const q0 = cut + wrap12(it.p0 - cut), q1 = q0 + (it.p1 - it.p0);
        it.a0 = start + (q0 - cut) * k;
        it.a1 = start + (q1 - cut) * k;
      });
      return items;
    }

    function chordTarget(deg, parallel) {
      const base = chordsOfKey()[deg];
      const chord = parallel ? Scales.parallelOf(base, names) : base;
      return { kind: 'chord', deg, parallel, chord, key: 'c:' + deg + (parallel ? 'p' : 'd') };
    }

    function octTarget(dir) {
      return { kind: 'oct', dir, key: dir > 0 ? 'o:up' : 'o:dn' };
    }

    function setOctave(n) {
      n = Math.max(OCT_MIN, Math.min(OCT_MAX, Math.round(Number(n) || 0)));
      if (n === octShift) return;
      octShift = n;
      draw();
      if (opts.onOctave) opts.onOctave(octShift);
    }

    function targetAt(x, y, m) {
      const dx = x - m.cx, dy = y - m.cy, dist = Math.hypot(dx, dy);
      if (dist > m.maxR) return null;
      let pos = (Math.atan2(dy, dx) + Math.PI / 2) / POS_STEP;
      pos = wrap12(pos);
      if (circDist(pos, 6) < WEDGE / 2) return octTarget(dist < m.r1 ? 1 : -1);   // the octave radial
      let best = null;
      const slices = getSlices();
      slices.forEach(sl => { if (!best && wrap12(pos - sl.a0) <= sl.a1 - sl.a0) best = sl; });
      if (!best) best = slices[0];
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
      const hue = P.hue;
      const pressed = new Set();
      touches.forEach(tc => { if (tc.target) pressed.add(tc.target.key); });
      const curKey = 'c:' + selDeg + (selParallel ? 'p' : 'd');

      // The two chord rings now occupy the whole wheel: parallel/minor inside, in-key/major outside.
      const ops = [];
      getSlices().forEach(sl => {
        const a0 = posAngle(sl.a0), a1 = posAngle(sl.a1), midA = (a0 + a1) / 2;
        const baseMinor = sl.chord.triad[1] === 3;
        ['minor', 'major'].forEach(ring => {
          const isMinor = ring === 'minor';
          const parallel = isMinor !== baseMinor;
          const key = 'c:' + sl.deg + (parallel ? 'p' : 'd');
          const chord = parallel ? Scales.parallelOf(sl.chord, names) : sl.chord;
          const rIn = isMinor ? 0 : m.r1, rOut = isMinor ? m.r1 : m.maxR;
          const isCur = key === curKey, isDown = pressed.has(key), lit = isCur || isDown;
          const h = P.hueAt(sl.pos);
          const g = (sl.pos === 0 && !parallel) ? 1 : P.bright(sl.pos);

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
      // The octave radial: inner ring = octave up (arrow up), outer ring = octave down (arrow down + the current shift)
      const w0 = posAngle(6 - WEDGE / 2), w1 = posAngle(6 + WEDGE / 2), wMid = posAngle(6);
      [{ dir: -1, key: 'o:dn', rIn: m.r1, rOut: m.maxR }, { dir: 1, key: 'o:up', rIn: 0, rOut: m.r1 }].forEach(b => {
        const atLimit = octShift + b.dir > OCT_MAX || octShift + b.dir < OCT_MIN;
        const lit = pressed.has(b.key) && !atLimit;
        ops.push({ lit, fn() {
          let fill, stroke, lw = 1.4;
          if (lit)          { fill = P.fill(hue, 60, 32); stroke = P.line(hue, 95, 80); lw = 2.4; }
          else if (atLimit) { fill = P.fill(hue, 12, 6); stroke = P.line(hue, 15, 30, 0.3); }
          else              { fill = P.fill(hue, 32, b.dir > 0 ? 12 : 15); stroke = P.line(hue, 55, 55, 0.6); }
          if (lit) glowSlice(m, b.rIn, b.rOut, w0, w1, fill, stroke, lw, P.line(hue, 95, 62, 0.5), 14);
          else annularSlice(m, b.rIn, b.rOut, w0, w1, fill, stroke, lw);
          const midR = b.dir < 0 ? (b.rIn + b.rOut) / 2 : b.rOut * 0.6;
          const tx = m.cx + Math.cos(wMid) * midR, ty = m.cy + Math.sin(wMid) * midR;
          const dim = atLimit ? 0.4 : 1;
          const big = b.dir < 0;   // the outer (bottom) button is the roomy one: it carries the current shift
          ctx.fillStyle = lit ? P.text(hue, 30, 100) : P.text(hue, 40, 78, dim);
          ctx.font = '700 13px sans-serif';
          ctx.fillText(b.dir > 0 ? '\u25B2' : '\u25BC', tx, ty - (big ? 10 : 6));
          ctx.fillStyle = lit ? P.text(hue, 30, 96) : P.text(hue, big ? 45 : 30, big ? 84 : 66, big ? 1 : dim);
          ctx.font = '700 ' + (big ? 17 : 8.5) + 'px sans-serif';
          const shiftTxt = octShift > 0 ? '+' + octShift : (octShift < 0 ? '\u2212' + (-octShift) : '0');
          ctx.fillText(big ? shiftTxt : 'OCT', tx, ty + (big ? 8 : 8));
        } });
      });
      ops.sort((a, b) => (a.lit ? 1 : 0) - (b.lit ? 1 : 0)).forEach(o => o.fn());

      ctx.beginPath();
      ctx.arc(m.cx, m.cy, m.r1, 0, Math.PI * 2);
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = P.line(hue, 45, 38, 0.55);
      ctx.stroke();
      if (opts.holdButton !== false) drawHoldButton(m, P, !!t.holdNumbers);
    }

    // ---- playing ----
    function chordMidis(chord) {
      const base = 48 + octShift * 12 + (((chord.root - 48) % 12) + 12) % 12;   // C3..B3 (+ its tones above), moved by the octave radial
      return chordIntervals(chord).map(iv => base + iv);
    }

    function enter(touch, target, id, fromDown) {
      touch.target = target;
      touch.voices = [];
      touch.evId = null;
      if (!target) return;
      if (target.kind === 'oct') {                     // a tap on the octave radial: no sound, just the shift
        if (fromDown) setOctave(octShift + target.dir);   // sliding across it does not step the octave
        return;
      }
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
      const touch = { target: null, voices: [], evId: null };
      touches.set(e.pointerId, touch);
      enter(touch, target, 'p' + e.pointerId, true);
      draw();
    }

    function onMove(e) {
      const touch = touches.get(e.pointerId);
      if (!touch) return;
      const p = xy(e);
      const target = targetAt(p.x, p.y, getMetrics());
      if ((target ? target.key : null) === (touch.target ? touch.target.key : null)) return;
      leave(touch);
      enter(touch, target, 'p' + e.pointerId);
      draw();
    }

    function onUp(e) {
      const touch = touches.get(e.pointerId);
      if (!touch) return;
      touches.delete(e.pointerId);
      leave(touch);
      draw();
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
        if (typeof o.octave === 'number') octShift = Math.max(OCT_MIN, Math.min(OCT_MAX, Math.round(o.octave)));
        draw();
      },

      // per-wheel look overrides (see theme.js for the settings); the shared Theme still applies to the rest
      setTheme(o) { opts.theme = Object.assign({}, opts.theme || {}, o); draw(); },

      getOctave: () => octShift,
      setOctave,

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
        const touch = { target: null, voices: [], evId: null };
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
