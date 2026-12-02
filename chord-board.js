/* chord-board.js — a chords-only instrument: columns are roots in circle-of-fifths order, rows are chord qualities.
 *
 *   <script src="scales.js"></script>          (the version with Scales.chordOf)
 *   <script src="theme.js"></script>           (optional: the look shared with key-menu.js and wheel.js)
 *   <script src="synth-engine.js"></script>
 *   <script src="chord-board.js"></script>
 *
 *   const board = ChordBoard.mount(canvasEl, {
 *     root: 0, scale: 'ionian',                 // the key
 *     noteNames: ['C','Db',...],                // default: flats
 *     rows: ['maj','min','7','maj7','m7','m7b5','dim','dim7','aug','sus4'],   // all shown at once, bottom to top (Scales.QUALITIES ids)
 *     span: 'auto',                             // 'auto' | 7 | 12 columns ('auto' = 7 when the key's chords fit, else 12)
 *     chordSound: true,                         // false = the board only selects (silent)
 *     bus: 'board',                             // effects bus name for its sound
 *     chordTone: () => tone,  chordSustain: 0.7,
 *     theme: { shading: 'spectrum' },           // look overrides for this board only (see theme.js)
 *     onChord(sel) { },                         // current chord changed: sel = { chord, quality, deg, inversion, reason }
 *                                               // (the four rows under the chords play the SELECTED chord's inversions)
 *     onEvent(ev) { },                          // every press / release: chordOn { id, root, quality, inversion, name, midis, key, degree } / chordOff { id }
 *     onKeyRequest() { }                        // the key button was tapped (open a KeyMenu, say)
 *   });
 *
 *   board.setKey(root, scaleId)   board.configure({ span, noteNames, chordSound, rows })
 *   board.getChord()              the current chord object (the last one touched; it stays after release)
 *   board.pressChord(id, pc, qualityId, inversion?) / board.release(id)    hold a chord from code
 *   board.releaseAll()   board.resize()   board.redraw()   board.setTheme({...})   board.destroy()
 */
(function (root) {
  'use strict';

  const FALLBACK_THEME = { base: 'dark', hueMode: 'key', hue: 210, shading: 'distance', chordAccent: 'amber', holdNumbers: false };
  // every chord quality is on screen at once, listed bottom to top (the most used sit nearest the thumb)
  const DEFAULT_ROWS = ['maj', 'min', '7', 'maj7', 'm7', 'm7b5', 'dim', 'dim7', 'aug', 'sus4'];
  const mod12 = (n) => ((n % 12) + 12) % 12;
  const fp = (pc) => (pc * 7) % 12;          // position of a note on the circle of fifths (C = 0, G = 1, ... F = 11)
  const pcAt = (f) => (f * 7) % 12;          // and back (7 x 7 = 49 = 1 mod 12)
  const val = (x) => (typeof x === 'function' ? x() : x);

  function mount(canvas, opts) {
    opts = opts || {};
    const Synth = opts.synth || root.Synth;
    const Scales = root.Scales;
    const ctx = canvas.getContext('2d');
    canvas.style.touchAction = 'none';
    canvas.style.userSelect = canvas.style.webkitUserSelect = 'none';     // holding a chord must not select text or open a cut/paste menu
    canvas.style.webkitTouchCallout = 'none';
    const noMenu = (e) => e.preventDefault();
    canvas.addEventListener('contextmenu', noMenu);
    canvas.addEventListener('selectstart', noMenu);
    let locks = 0;
    function lockSelect(on) {                                              // while a finger is down, nothing on the page can be selected
      const st = root.document.documentElement.style;
      locks = on ? locks + 1 : Math.max(0, locks - 1);
      st.userSelect = st.webkitUserSelect = locks ? 'none' : '';
      if (locks && root.getSelection) root.getSelection().removeAllRanges();
    }

    let names = opts.noteNames || Scales.noteNamesFlat;
    let rootIdx = opts.root || 0, scaleId = opts.scale || 'ionian';
    let rows = (opts.rows || DEFAULT_ROWS).filter(q => Scales.QUALITIES[q]);
    let span = opts.span || 'auto';
    let chordSound = opts.chordSound !== false;
    let tid = 0;
    const touches = new Map();     // pointer id (or a code id) -> { target, voices, evId }

    const keyCtx = () => ({ root: rootIdx, scale: scaleId });
    const chordsOfKey = () => Scales.diatonicChords(rootIdx, scaleId, names);
    const chordOf = (pc, qid) => Scales.chordOf(pc, qid, names, keyCtx());
    const Q = Scales.QUALITIES;
    const makeTarget = (pc, qid) => ({ kind: 'chord', pc, qid, chord: chordOf(pc, qid), key: pc + ':' + qid });
    const home = () => { const c = chordsOfKey()[0]; return { pc: c.root, qid: rows.find(q => Q[q].iv.slice(0, 3).join() === c.triad.join()) || rows[0], inv: 0 }; };
    let sel = home();

    function emit(ev) { ev.time = (root.performance || Date).now(); if (opts.onEvent) opts.onEvent(ev); }
    function emitChord(reason) {
      if (!opts.onChord) return;
      const chord = chordOf(sel.pc, sel.qid);
      opts.onChord({ chord, quality: sel.qid, deg: chord.degree, inversion: sel.inv || 0, reason });
    }

    // ---- which columns show: a window of 7 neighbouring fifths holding all the key's chord roots, else all 12 ----
    function getWindow() {
      const homeFp = fp(rootIdx), roots = chordsOfKey().map(c => fp(c.root));
      if (span !== 12) {
        let best = null;
        for (let s = 0; s < 12; s++) {
          if (!roots.every(f => mod12(f - s) < 7)) continue;
          const dd = mod12(homeFp - (s + 3)), d = Math.min(dd, 12 - dd);   // how far home is from the window's middle
          if (!best || d < best.d) best = { s, d };
        }
        if (best) return { start: best.s, n: 7 };
      }
      return { start: mod12(homeFp - 5), n: 12 };
    }

    // ---- layout ----
    function getMetrics() {
      const r = canvas.getBoundingClientRect();
      const W = r.width, H = r.height, gx = 6, gy = 6, top = 34, hdr = 18, invGap = 18, invCount = 4;
      const win = getWindow(), n = rows.length, gridTop = top + hdr;
      const ch = (H - gy - gridTop - invGap) / (n + invCount);            // chord rows, a label strip, then four inversion rows
      return {
        W, H, gx, gy, top, hdr, win, n, invGap, invCount, gridTop, ch,
        cw: (W - 2 * gx) / win.n, invTop: gridTop + n * ch + invGap,
        keyBtn: { x: 8, y: 6, w: 92, h: 22 }
      };
    }
    const inRect = (p, r) => p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h;

    function targetAt(x, y, m) {
      const p = { x, y };
      if (inRect(p, m.keyBtn)) return { kind: 'key', key: 'key' };
      if (x < m.gx || x >= m.W - m.gx || y < m.gridTop || y >= m.H - m.gy) return null;
      if (y >= m.invTop) {                                                // inversions of the selected chord
        const k = Math.floor((y - m.invTop) / m.ch), chord = chordOf(sel.pc, sel.qid);
        return k < (chord.seventh ? 4 : 3) ? { kind: 'inv', k, chord, key: 'inv:' + k } : null;
      }
      if (y >= m.gridTop + m.n * m.ch) return null;                       // the label strip
      const i = Math.floor((x - m.gx) / m.cw), r = m.n - 1 - Math.floor((y - m.gridTop) / m.ch);
      return makeTarget(pcAt((m.win.start + i) % 12), rows[r]);
    }

    // ---- theme ----
    function theme() { return Object.assign({}, root.Theme ? root.Theme.get() : FALLBACK_THEME, opts.theme || {}); }
    function makePalette(t, keyHue) {
      const light = t.base === 'light', hue = t.hueMode === 'fixed' ? t.hue : keyHue;
      const hsl = (h, s, l, a) => 'hsla(' + (((h % 360) + 360) % 360).toFixed(1) + ',' + Math.round(s) + '%,' + l.toFixed(1) + '%,' + (a == null ? 1 : a) + ')';
      return {
        light, hue,
        fill: (h, s, l, a) => hsl(h, s, light ? 100 - 0.6 * l : l, a),
        line: (h, s, l, a) => hsl(h, s, light ? 100 - 0.8 * l : l, a),
        text: (h, s, l, a) => hsl(h, s, light ? 100 - l : l, a),
        hueAt: (off) => (t.shading === 'spectrum' ? hue + off * 30 : hue),    // off = steps of a fifth from home
        bright: (d) => {
          const near = 1 - Math.min(d, 6) / 6;
          return t.shading === 'distance' ? near : (t.shading === 'spectrum' ? 0.55 + 0.45 * near : 0.6);
        }
      };
    }

    // ---- drawing ----
    function pill(x, y, w, h, r) {
      ctx.beginPath();
      ctx.moveTo(x + r, y);
      ctx.arcTo(x + w, y, x + w, y + h, r);
      ctx.arcTo(x + w, y + h, x, y + h, r);
      ctx.arcTo(x, y + h, x, y, r);
      ctx.arcTo(x, y, x + w, y, r);
      ctx.closePath();
    }

    function button(P, r, label, on) {
      pill(r.x, r.y, r.w, r.h, 11);
      ctx.fillStyle = on ? P.fill(P.hue, 64, 22) : P.fill(P.hue, 30, 10, 0.7);
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = on ? P.line(P.hue, 95, 76, 0.9) : P.line(P.hue, 40, 45, 0.5);
      ctx.stroke();
      ctx.fillStyle = on ? P.text(P.hue, 95, 88) : P.text(P.hue, 30, 70);
      ctx.font = '700 11px sans-serif';
      ctx.fillText(label, r.x + r.w / 2, r.y + r.h / 2 + 0.5);
    }

    function draw() {
      const m = getMetrics(), t = theme(), P = makePalette(t, Scales.hue(scaleId));
      ctx.clearRect(0, 0, m.W, m.H);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      const pressed = new Set();
      touches.forEach(tc => { if (tc.target) pressed.add(tc.target.key); });
      const curKey = sel.pc + ':' + sel.qid;
      const kc = chordsOfKey(), homeFp = fp(rootIdx), ops = [];

      for (let i = 0; i < m.win.n; i++) {
        const f = (m.win.start + i) % 12, pc = pcAt(f);
        const d = mod12(f - homeFp), off = d > 6 ? d - 12 : d, dist = Math.abs(off);
        const h = P.hueAt(off), x = m.gx + i * m.cw + 2, w = m.cw - 4;
        const keyChord = kc.find(c => c.root === pc);
        if (keyChord) {                                     // the numeral of each chord of the key above its column
          ctx.fillStyle = P.text(h, 45, 74);
          ctx.font = '600 10px sans-serif';
          ctx.fillText(keyChord.numeral, x + w / 2, m.top + m.hdr / 2);
        }
        rows.forEach((qid, r) => {
          const chord = chordOf(pc, qid), key = pc + ':' + qid;
          const y = m.gridTop + (m.n - 1 - r) * m.ch + 2, hh = m.ch - 4;
          const isCur = key === curKey, isDown = pressed.has(key), lit = isCur || isDown;
          const isHome = chord.inKey && chord.degree === 0;
          const g = isHome ? 1 : P.bright(dist);
          const sh = (chord.inKey || lit) ? 0 : Math.min(w, hh) * 0.1;     // chords of the key (and the held one) fill their cell; the rest are a little smaller
          const cx = x + sh, cy = y + sh, cw2 = w - 2 * sh, ch2 = hh - 2 * sh;
          ops.push({ lit, fn() {
            ctx.save();
            if (lit) { ctx.shadowColor = P.line(h, 95, 58, 0.5); ctx.shadowBlur = 14; }
            pill(cx, cy, cw2, ch2, 7);
            let fill, stroke, lw = 1.4;
            if (isDown)         { fill = P.fill(h, 78, 40); stroke = P.line(h, 100, 88); lw = 2.4; }
            else if (isCur)     { fill = P.fill(h, 70, 30); stroke = P.line(h, 95, 76, 0.95); lw = 2.4; }
            else if (chord.inKey) { fill = P.fill(h, 40 + 24 * g, 13 + 13 * g); stroke = P.line(h, 75, 56 + 14 * g, 0.28 + 0.5 * g); }
            else                { fill = P.fill(P.hue, 24, 8); stroke = P.line(P.hue, 35, 40, 0.3); }
            ctx.fillStyle = fill; ctx.fill();
            ctx.lineWidth = lw; ctx.strokeStyle = stroke; ctx.stroke();
            ctx.restore();
            const label = chord.triadName;
            ctx.fillStyle = lit ? P.text(h, 30, 100) : (chord.inKey ? P.text(h, 55, 90) : P.text(P.hue, 22, 58));
            ctx.font = '700 ' + Math.max(8, Math.min(15, ch2 * 0.6, (cw2 - 4) / (Math.max(3, label.length) * 0.62))).toFixed(1) + 'px sans-serif';
            ctx.fillText(label, cx + cw2 / 2, cy + ch2 / 2 + 0.5);
          } });
        });
      }
      ops.sort((a, b) => (a.lit ? 1 : 0) - (b.lit ? 1 : 0)).forEach(o => o.fn());

      // the inversions of the selected chord, below the chord grid
      const sc = chordOf(sel.pc, sel.qid), sv = sc.seventh ? sc.intervals : sc.triad;
      const sd = mod12(fp(sc.root) - homeFp), sh = P.hueAt(sd > 6 ? sd - 12 : sd);
      ctx.fillStyle = P.text(sh, 40, 72);
      ctx.font = '600 10px sans-serif';
      ctx.fillText('Inversions of ' + sc.triadName, m.W / 2, m.gridTop + m.n * m.ch + m.invGap / 2);
      for (let k = 0; k < m.invCount; k++) {
        const ok = k < sv.length, down = pressed.has('inv:' + k), cur = ok && k === (sel.inv || 0);
        const x = m.gx + 2, y = m.invTop + k * m.ch + 2, w = m.W - 2 * m.gx - 4, hh = m.ch - 4;
        pill(x, y, w, hh, 7);
        ctx.fillStyle = down ? P.fill(sh, 78, 40) : cur ? P.fill(sh, 70, 30) : ok ? P.fill(sh, sc.inKey ? 52 : 30, sc.inKey ? 22 : 12) : P.fill(P.hue, 24, 8, 0.5);
        ctx.fill();
        ctx.lineWidth = down || cur ? 2.4 : 1.4;
        ctx.strokeStyle = down ? P.line(sh, 100, 88) : cur ? P.line(sh, 95, 76, 0.95) : ok ? P.line(sh, 75, 60, 0.5) : P.line(P.hue, 35, 40, 0.2);
        ctx.stroke();
        if (!ok) continue;                                   // a triad has three inversions; the fourth row stays empty
        const order = sv.slice(k).concat(sv.slice(0, k)).map(v => names[mod12(sc.root + v)]).join('  ');
        ctx.fillStyle = down || cur ? P.text(sh, 30, 100) : P.text(sh, 55, 88);
        ctx.font = '700 ' + Math.max(8, Math.min(15, hh * 0.55)).toFixed(1) + 'px sans-serif';
        ctx.fillText((k ? ['1st', '2nd', '3rd'][k - 1] : 'Root') + '   ' + order, x + w / 2, y + hh / 2 + 0.5);
      }

      button(P, m.keyBtn, names[rootIdx] + ' ' + Scales.byId[scaleId].short, pressed.has('key'));
    }

    // ---- sound ----
    function chordMidis(chord, inv) {
      const base = 48 + mod12(chord.root - 48);                 // the chord sits in C3..B3 (+ its tones above)
      const iv = chord.seventh ? chord.intervals : chord.triad, k = inv || 0;
      return iv.slice(k).concat(iv.slice(0, k).map(v => v + 12)).map(v => base + v);   // inversion k: the lowest k notes go up an octave
    }

    function enter(touch, target, id) {
      touch.target = target; touch.voices = []; touch.evId = null;
      if (!target || (target.kind !== 'chord' && target.kind !== 'inv')) return;
      const inv = target.kind === 'inv' ? target.k : 0, chord = target.chord;
      const evId = id + '#' + (++tid), midis = chordMidis(chord, inv);
      sel = { pc: chord.root, qid: chord.qualityId, inv };
      if (chordSound) {
        const vel = 0.55 / Math.sqrt(midis.length / 2);
        midis.forEach(mi => touch.voices.push(
          Synth.hold(mi, val(opts.chordTone) || Synth.presets.harp,
                     { velocity: vel, sustain: val(opts.chordSustain) || 0.7, bus: opts.bus || 'board' })));
      }
      touch.evId = evId;
      emit({ type: 'chordOn', id: evId, root: chord.root, quality: chord.qualityId, inversion: inv, name: chord.triadName,
             midis, key: keyCtx(), degree: chord.degree, sounding: chordSound });
      emitChord(inv ? 'inversion' : 'touch');
    }

    function leave(touch) {
      touch.voices.forEach(v => Synth.release(v));
      touch.voices = [];
      if (touch.evId) emit({ type: 'chordOff', id: touch.evId });
      touch.evId = null;
    }
    function releaseAll() { touches.forEach(t => leave(t)); }

    // ---- pointers ----
    function xy(e) { const r = canvas.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; }

    function onDown(e) {
      e.preventDefault();
      Synth.ensure();
      if (touches.has(e.pointerId)) return;
      try { canvas.setPointerCapture(e.pointerId); } catch (_) {}
      const p = xy(e), target = targetAt(p.x, p.y, getMetrics());
      const touch = { id: 'p' + e.pointerId, target: null, voices: [], evId: null, button: !!target && target.kind === 'key' };
      touches.set(e.pointerId, touch);
      lockSelect(true);
      enter(touch, target, touch.id);
      if (touch.button) touch.target = target;
      draw();
    }

    function onMove(e) {
      const touch = touches.get(e.pointerId);
      if (!touch) return;
      const p = xy(e), target = targetAt(p.x, p.y, getMetrics());
      if ((target ? target.key : null) === (touch.target ? touch.target.key : null)) return;
      leave(touch);
      touch.button = false;
      enter(touch, target, touch.id);
      draw();
    }

    function onUp(e) {
      const touch = touches.get(e.pointerId);
      if (!touch) return;
      touches.delete(e.pointerId);
      lockSelect(false);
      leave(touch);
      const tapped = touch.button && e.type === 'pointerup' && touch.target;
      draw();
      if (tapped && touch.target.kind === 'key' && opts.onKeyRequest) opts.onKeyRequest();
    }

    function onBlur() { releaseAll(); touches.clear(); locks = 0; lockSelect(false); draw(); }

    canvas.addEventListener('pointerdown', onDown);
    canvas.addEventListener('pointermove', onMove);
    canvas.addEventListener('pointerup', onUp);
    canvas.addEventListener('pointercancel', onUp);
    canvas.addEventListener('lostpointercapture', onUp);
    root.addEventListener('pointerup', onUp);
    root.addEventListener('blur', onBlur);

    function resize() {
      const rect = canvas.getBoundingClientRect(), dpr = root.devicePixelRatio || 1;
      canvas.width = rect.width * dpr;
      canvas.height = rect.height * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      draw();
    }
    const onWinResize = () => resize();
    root.addEventListener('resize', onWinResize);
    const offTheme = root.Theme ? root.Theme.subscribe(() => draw()) : null;

    const api = {
      canvas, redraw: draw, resize, releaseAll,

      setKey(r, id) {
        if (r === rootIdx && id === scaleId) return;
        releaseAll();
        rootIdx = r; scaleId = id;
        sel = home();                                          // a new key starts on its home chord
        draw();
        emitChord('key');
      },

      configure(o) {
        if (o.noteNames) names = o.noteNames;
        if (o.span) span = o.span;
        if (typeof o.chordSound === 'boolean') { chordSound = o.chordSound; if (!chordSound) releaseAll(); }
        if (o.rows) rows = o.rows.filter(q => Q[q]);
        draw();
      },

      setTheme(o) { opts.theme = Object.assign({}, opts.theme || {}, o); draw(); },

      getChord: () => chordOf(sel.pc, sel.qid),

      pressChord(id, pc, qid, inversion) {
        if (!Q[qid] || touches.has(id)) return;
        const touch = { id: String(id), target: null, voices: [], evId: null, button: false };
        touches.set(id, touch);
        enter(touch, inversion ? { kind: 'inv', k: inversion, chord: chordOf(pc, qid), key: 'inv:' + inversion } : makeTarget(pc, qid), String(id));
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
        canvas.removeEventListener('contextmenu', noMenu);
        canvas.removeEventListener('selectstart', noMenu);
        locks = 0; lockSelect(false);
        if (offTheme) offTheme();
      }
    };

    resize();
    return api;
  }

  root.ChordBoard = { mount, rows: DEFAULT_ROWS };
})(typeof window !== 'undefined' ? window : this);
