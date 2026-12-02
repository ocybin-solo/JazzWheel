/* key-menu.js — the "cross menu": pick a key (note) and scale/mode by swiping a plus-shaped control.
 *
 *   <script src="scales.js"></script>
 *   <script src="theme.js"></script>        (optional: the look shared with wheel.js and the page)
 *   <script src="key-menu.js"></script>
 *
 *   // 1. as a pop-up (like SynthShaper.open)
 *   KeyMenu.open({ root: 0, scale: 'ionian', noteNames: ['C','Db',...], onChange(key) { ... } });
 *
 *   // 2. docked inside any element
 *   const menu = KeyMenu.mount(el, { root: 0, scale: 'dorian', onChange(key) { ... } });
 *   menu.setKey(7, 'mixolydian');   // move it from outside (does not fire onChange)
 *   menu.getKey();
 *
 * key = { root: 0..11, noteName, scale: 'dorian', scaleName: 'Dorian', scaleIndex: 1 }
 *
 * Gestures: swipe horizontally = notes, swipe vertically = scales (same as cross_menu.html).
 * Also: arrow keys (left/right = note, up/down = scale) and the mouse wheel (shift+wheel = notes).
 * onChange fires live, every time the snapped note or scale changes while you drag.
 *
 * Options: root, scale, scales (default Scales.list), noteNames (default sharps), onChange,
 *          scaleNeighbors / noteNeighbors (how many neighbours show on each arm, default 3),
 *          keys (arrow keys + Esc; default true for open(), false for mount()),
 *          fit() -> { w, h } max CSS size for mount() (default: container width, 60% of window height).
 *          theme: { ... } look overrides for this menu only (settings are listed in theme.js).
 */
(function (root) {
  'use strict';

  const CENTER_W = 196, CENTER_H = 112;
  const ROW_STEP = 54, COL_STEP = 74, GROOVE_STEP = 14, PAD = 22;
  const SS = 2; // canvas backing-store supersampling

  const mod = (n, m) => ((n % m) + m) % m;
  const FALLBACK_THEME = { base: 'dark', hueMode: 'key', hue: 210, shading: 'distance', chordAccent: 'amber', holdNumbers: false };

  function scalesOf(opts) { return (opts && opts.scales) || root.Scales.list; }
  function hueFor(index, count) { return (mod(index, count) / count) * 360; }

  function roundRectPath(ctx, x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function mount(container, opts) {
    opts = opts || {};
    const scales = scalesOf(opts);
    const names = opts.noteNames || root.Scales.noteNamesSharp;
    const N = names.length, M = scales.length;
    const SN = opts.scaleNeighbors != null ? opts.scaleNeighbors : 3;
    const NN = opts.noteNeighbors != null ? opts.noteNeighbors : 3;

    const W = CENTER_W + 2 * NN * COL_STEP + 2 * PAD;
    const H = CENTER_H + 2 * SN * ROW_STEP + 2 * PAD;
    const cx = W / 2, cy = H / 2;

    const canvas = document.createElement('canvas');
    canvas.className = 'km-canvas';
    canvas.width = W * SS;
    canvas.height = H * SS;
    canvas.setAttribute('aria-label', 'Key menu: swipe sideways for the note, up and down for the scale');
    canvas.style.touchAction = 'none';
    canvas.style.display = 'block';
    canvas.style.cursor = 'grab';
    container.appendChild(canvas);
    const ctx = canvas.getContext('2d');

    let rowOffset = 0;   // horizontal = notes
    let colOffset = 0;   // vertical = scales
    let pointerDown = false, dragAxis = null, moved = false;
    let startX = 0, startY = 0, startRow = 0, startCol = 0;
    let wheelAcc = 0;
    let last = null;     // last key reported / set

    const activeIndexes = () => ({ col: mod(Math.round(colOffset), M), row: mod(Math.round(rowOffset), N) });

    function getKey() {
      const a = activeIndexes();
      const sc = scales[a.col];
      return { root: a.row, noteName: names[a.row], scale: sc.id, scaleName: sc.name, scaleIndex: a.col };
    }

    function setKey(rootIdx, scaleId, fire) {
      if (rootIdx != null) rowOffset = mod(rootIdx, N);
      if (scaleId != null) {
        const i = scales.findIndex(s => s.id === scaleId);
        if (i >= 0) colOffset = i;
      }
      draw();
      if (fire) emit(); else last = getKey();
    }

    function emit() {
      const k = getKey();
      if (last && last.root === k.root && last.scale === k.scale) return;
      last = k;
      if (opts.onChange) opts.onChange(k);
    }

    // ---- sizing ----
    function maxSize() {
      if (opts.fit) return opts.fit();
      return { w: container.clientWidth || W, h: window.innerHeight * 0.6 };
    }
    function refit() {
      const m = maxSize();
      const s = Math.max(0.2, Math.min(m.w / W, m.h / H, 1.25));
      canvas.style.width = Math.round(W * s) + 'px';
      canvas.style.height = Math.round(H * s) + 'px';
    }

    function pointerPosition(e) {
      const r = canvas.getBoundingClientRect();
      return { x: (e.clientX - r.left) * (W / r.width), y: (e.clientY - r.top) * (H / r.height) };
    }

    function onDown(e) {
      e.preventDefault();
      const p = pointerPosition(e);
      startX = p.x; startY = p.y;
      startRow = rowOffset; startCol = colOffset;
      dragAxis = null; pointerDown = true; moved = false;
      if (canvas.setPointerCapture && e.pointerId !== undefined) {
        try { canvas.setPointerCapture(e.pointerId); } catch (_) {}
      }
    }

    function onMove(e) {
      if (!pointerDown) return;
      e.preventDefault();
      const p = pointerPosition(e);
      const dx = p.x - startX, dy = p.y - startY;
      if (Math.hypot(dx, dy) > 5) moved = true;
      if (dragAxis === null && moved) dragAxis = Math.abs(dx) >= Math.abs(dy) ? 'row' : 'column';
      if (!dragAxis) return;
      if (dragAxis === 'row') rowOffset = mod(startRow + dx * 0.018, N);      // swipe right = next note
      else colOffset = mod(startCol - dy * 0.014, M);                         // swipe up = next scale
      draw();
      emit();
    }

    function onUp() {
      if (!pointerDown) return;
      if (dragAxis === 'row') rowOffset = mod(Math.round(rowOffset), N);
      if (dragAxis === 'column') colOffset = mod(Math.round(colOffset), M);
      pointerDown = false; dragAxis = null;
      draw();
      emit();
    }

    function step(axis, dir) {
      if (axis === 'note') rowOffset = mod(Math.round(rowOffset) + dir, N);
      else colOffset = mod(Math.round(colOffset) + dir, M);
      draw();
      emit();
    }

    function onWheel(e) {
      e.preventDefault();
      const horiz = e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY);
      wheelAcc += horiz ? (e.deltaX || e.deltaY) : e.deltaY;
      while (Math.abs(wheelAcc) >= 60) {
        const s = Math.sign(wheelAcc);
        wheelAcc -= s * 60;
        step(horiz ? 'note' : 'scale', s);
      }
    }

    function onKey(e) {
      if (e.ctrlKey || e.altKey || e.metaKey) return;
      if (e.key === 'ArrowRight') step('note', 1);
      else if (e.key === 'ArrowLeft') step('note', -1);
      else if (e.key === 'ArrowDown') step('scale', 1);
      else if (e.key === 'ArrowUp') step('scale', -1);
      else if (e.key === 'Escape' && opts.onEscape) opts.onEscape();
      else return;
      e.preventDefault();
    }

    // ---- drawing (ported from cross_menu.html) ----
    // Colours come from the shared Theme (theme.js): hueMode 'key' = each scale has its own hue (the original look),
    // 'fixed' = one hue; base 'light' mirrors the lightness; shading 'spectrum' turns the note hues like the wheel does,
    // 'flat' fades the far cells less.
    function draw() {
      const t = Object.assign({}, root.Theme ? root.Theme.get() : FALLBACK_THEME, opts.theme || {});
      const light = t.base === 'light';
      const hueOf = (idx) => (t.hueMode === 'fixed' ? t.hue : hueFor(idx, M));
      const hsl = (h, s, l, a) => 'hsla(' + mod(h, 360).toFixed(1) + ',' + s + '%,' + l.toFixed(1) + '%,' + (a == null ? 1 : a) + ')';
      const F = (h, s, l, a) => hsl(h, s, light ? 100 - 0.6 * l : l, a);   // surfaces
      const L = (h, s, l, a) => hsl(h, s, light ? 100 - 0.8 * l : l, a);   // lines
      const T = (h, s, l, a) => hsl(h, s, light ? 100 - l : l, a);         // text
      const fade = t.shading === 'flat' ? 0.4 : 1;

      ctx.setTransform(SS, 0, 0, SS, 0, 0);
      ctx.clearRect(0, 0, W, H);

      const a = activeIndexes();
      const activeCol = a.col, activeRow = a.row;
      const colFraction = colOffset - Math.round(colOffset);
      const rowFraction = rowOffset - Math.round(rowOffset);
      const activeHue = hueOf(activeCol);

      const bg = ctx.createRadialGradient(cx, cy, 40, cx, cy, Math.hypot(W, H) / 2);
      bg.addColorStop(0, F(activeHue, 46, 14, .75));
      bg.addColorStop(.7, light ? 'rgba(236, 241, 249, .6)' : 'rgba(10, 16, 27, .45)');
      bg.addColorStop(1, light ? 'rgba(236, 241, 249, 0)' : 'rgba(5, 8, 14, 0)');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, W, H);

      const vArmTop = cy - CENTER_H / 2 - SN * ROW_STEP;
      const vArmHeight = CENTER_H + SN * ROW_STEP * 2;
      const hArmLeft = cx - CENTER_W / 2 - NN * COL_STEP;
      const hArmWidth = CENTER_W + NN * COL_STEP * 2;

      // Plus-sign base silhouette
      ctx.save();
      ctx.shadowColor = hsl(activeHue, 92, 58, .22);
      ctx.shadowBlur = 28;
      ctx.fillStyle = light ? 'rgba(255, 255, 255, .92)' : 'rgba(14, 23, 38, .88)';
      roundRectPath(ctx, cx - CENTER_W / 2, vArmTop, CENTER_W, vArmHeight, 18);
      ctx.fill();
      roundRectPath(ctx, hArmLeft, cy - CENTER_H / 2, hArmWidth, CENTER_H, 18);
      ctx.fill();
      ctx.restore();

      // Vertical arm: scales
      ctx.save();
      roundRectPath(ctx, cx - CENTER_W / 2, vArmTop, CENTER_W, vArmHeight, 18);
      ctx.clip();

      const vGroovePhase = mod(-colOffset * GROOVE_STEP, GROOVE_STEP);
      for (let y = vArmTop + vGroovePhase; y < vArmTop + vArmHeight; y += GROOVE_STEP) {
        ctx.beginPath();
        ctx.moveTo(cx - CENTER_W / 2 + 6, y);
        ctx.lineTo(cx + CENTER_W / 2 - 6, y);
        ctx.strokeStyle = L(activeHue, 90, 78, .07);
        ctx.lineWidth = 1;
        ctx.stroke();
      }

      for (let k = -SN - 1; k <= SN + 1; k++) {
        const scaleIdx = mod(activeCol + k, M);
        const relPos = k - colFraction;
        const dist = Math.abs(relPos);
        if (dist > SN + 0.85) continue;
        const sHue = hueOf(scaleIdx);
        const yCenter = cy + relPos * ROW_STEP;
        const isCenter = dist < 0.5;
        const cellH = ROW_STEP - 6;
        const alpha = Math.max(0.25, 0.96 - dist * 0.17 * fade);
        if (isCenter) continue;

        roundRectPath(ctx, cx - CENTER_W / 2 + 8, yCenter - cellH / 2, CENTER_W - 16, cellH, 10);
        ctx.fillStyle = F(sHue, 54, 20, alpha * 0.65);
        ctx.fill();
        ctx.strokeStyle = L(sHue, 75, 65, alpha * 0.35);
        ctx.lineWidth = 1.2;
        ctx.stroke();

        ctx.save();
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        const fontSize = Math.round(Math.max(13, 17 - dist * 0.8));
        ctx.font = `600 ${fontSize}px Inter, system-ui, sans-serif`;
        ctx.fillStyle = T(sHue, 88, 85, alpha);
        ctx.fillText(scales[scaleIdx].name, cx, yCenter, CENTER_W - 24);
        ctx.restore();
      }
      ctx.restore();

      // Horizontal arm: notes
      ctx.save();
      roundRectPath(ctx, hArmLeft, cy - CENTER_H / 2, hArmWidth, CENTER_H, 18);
      ctx.clip();

      const hGroovePhase = mod(rowOffset * GROOVE_STEP, GROOVE_STEP);
      for (let x = hArmLeft + hGroovePhase; x < hArmLeft + hArmWidth; x += GROOVE_STEP) {
        ctx.beginPath();
        ctx.moveTo(x, cy - CENTER_H / 2 + 6);
        ctx.lineTo(x, cy + CENTER_H / 2 - 6);
        ctx.strokeStyle = L(activeHue, 90, 78, .07);
        ctx.lineWidth = 1;
        ctx.stroke();
      }

      for (let j = -NN - 1; j <= NN + 1; j++) {
        const noteIdx = mod(activeRow + j, N);
        const relPos = j - rowFraction;
        const dist = Math.abs(relPos);
        if (dist > NN + 0.85) continue;
        const xCenter = cx + relPos * COL_STEP;
        const alpha = Math.max(0.28, 0.94 - dist * 0.18 * fade);
        if (dist < 0.5) continue;
        const nHue = t.shading === 'spectrum' ? activeHue + j * 30 : activeHue;   // same turn per step as the wheel

        const sepX = cx + (relPos - 0.5) * COL_STEP;
        ctx.beginPath();
        ctx.moveTo(sepX, cy - CENTER_H / 2 + 14);
        ctx.lineTo(sepX, cy + CENTER_H / 2 - 14);
        ctx.strokeStyle = L(activeHue, 65, 70, .22);
        ctx.lineWidth = 1.2;
        ctx.stroke();

        ctx.save();
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        const fontSize = Math.round(Math.max(15, 22 - dist * 1.4));
        ctx.font = `650 ${fontSize}px Inter, system-ui, sans-serif`;
        ctx.fillStyle = T(nHue, 82, 90, alpha);
        ctx.fillText(names[noteIdx], xCenter, cy);
        ctx.restore();
      }
      ctx.restore();

      // Outlines
      ctx.strokeStyle = L(activeHue, 75, 66, .34);
      ctx.lineWidth = 1.6;
      roundRectPath(ctx, cx - CENTER_W / 2, vArmTop, CENTER_W, vArmHeight, 18);
      ctx.stroke();
      roundRectPath(ctx, hArmLeft, cy - CENTER_H / 2, hArmWidth, CENTER_H, 18);
      ctx.stroke();

      // Center cell: active scale (top) + active note (bottom): this is the "active key" colour the wheel borrows
      const cLeft = cx - CENTER_W / 2, cTop = cy - CENTER_H / 2;
      ctx.save();
      ctx.shadowColor = hsl(activeHue, 95, 58, .55);
      ctx.shadowBlur = 22;
      roundRectPath(ctx, cLeft, cTop, CENTER_W, CENTER_H, 16);
      ctx.fillStyle = F(activeHue, 64, 22);
      ctx.fill();
      ctx.strokeStyle = L(activeHue, 95, 76, .9);
      ctx.lineWidth = 2.5;
      ctx.stroke();
      ctx.restore();

      ctx.beginPath();
      ctx.moveTo(cLeft + 18, cy - 4);
      ctx.lineTo(cLeft + CENTER_W - 18, cy - 4);
      ctx.strokeStyle = L(activeHue, 90, 78, .28);
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.save();
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.shadowColor = hsl(activeHue, 95, 55, .75);
      ctx.shadowBlur = light ? 0 : 10;
      ctx.font = '650 17px Inter, system-ui, sans-serif';
      ctx.fillStyle = T(activeHue, 95, 84);
      ctx.fillText(scales[activeCol].name, cx, cy - 23, CENTER_W - 20);
      ctx.shadowBlur = light ? 0 : 16;
      ctx.font = '750 34px Inter, system-ui, sans-serif';
      ctx.fillStyle = light ? '#0b1220' : '#ffffff';
      ctx.fillText(names[activeRow], cx, cy + 21);
      ctx.restore();
    }

    canvas.addEventListener('pointerdown', onDown);
    canvas.addEventListener('pointermove', onMove);
    canvas.addEventListener('pointerup', onUp);
    canvas.addEventListener('pointercancel', onUp);
    canvas.addEventListener('lostpointercapture', onUp);
    canvas.addEventListener('wheel', onWheel, { passive: false });
    if (opts.keys) window.addEventListener('keydown', onKey);
    window.addEventListener('resize', refit);
    const offTheme = root.Theme ? root.Theme.subscribe(() => draw()) : null;

    setKey(opts.root || 0, opts.scale || scales[0].id, false);
    refit();

    return {
      el: canvas,
      getKey,
      setKey: (r, s) => setKey(r, s, false),
      refit,
      redraw: draw,
      setTheme(o) { opts.theme = Object.assign({}, opts.theme || {}, o); draw(); },
      destroy() {
        window.removeEventListener('keydown', onKey);
        window.removeEventListener('resize', refit);
        if (offTheme) offTheme();
        canvas.remove();
      }
    };
  }

  // ---- pop-up ----
  let popup = null;

  function injectStyle() {
    if (document.getElementById('km-style')) return;
    const st = document.createElement('style');
    st.id = 'km-style';
    st.textContent = `
      .km-backdrop { position: fixed; top: 0; right: 0; bottom: 0; left: 0; z-index: 9999; display: flex; align-items: center; justify-content: center;
        background: rgba(3, 6, 12, .74); -webkit-user-select: none; user-select: none; }
      .km-card { display: flex; flex-direction: column; align-items: center; gap: 6px; padding: 8px 10px 10px;
        background: radial-gradient(ellipse at 50% 45%, #111a2a 0%, #080c14 70%); color: #dcecff;
        border: 1px solid rgba(116, 164, 220, .25); border-radius: 18px; box-shadow: 0 18px 48px rgba(0, 0, 0, .6);
        font-family: Inter, ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif; }
      .km-head { width: 100%; display: flex; align-items: center; justify-content: space-between; gap: 12px; min-height: 30px; }
      .km-title { font-size: 12px; letter-spacing: .09em; text-transform: uppercase; color: #91a8c9; padding-left: 4px; }
      .km-close { background: rgba(19, 29, 46, .85); color: #8bdcff; border: 1px solid rgba(116, 164, 220, .3);
        border-radius: 999px; padding: 6px 14px; font-size: 12px; cursor: pointer; touch-action: manipulation; }
      .km-hint { display: flex; flex-wrap: wrap; justify-content: center; gap: 6px; color: #91a8c9;
        font-size: 10.5px; letter-spacing: .06em; text-transform: uppercase; }
      .km-hint span { border: 1px solid rgba(116, 164, 220, .2); background: rgba(19, 29, 46, .75);
        border-radius: 999px; padding: 5px 10px; }
      .km-hint b { color: #8bdcff; font-weight: 650; }
      @media (max-height: 420px) { .km-hint { display: none; } }
      .km-card.km-light { background: radial-gradient(ellipse at 50% 45%, #ffffff 0%, #e6ecf6 70%); color: #1e293b;
        border-color: rgba(60, 90, 140, .3); box-shadow: 0 18px 48px rgba(30, 50, 90, .25); }
      .km-card.km-light .km-title, .km-card.km-light .km-hint { color: #475569; }
      .km-card.km-light .km-close { background: rgba(255, 255, 255, .9); color: #0c4a6e; border-color: rgba(60, 90, 140, .35); }
      .km-card.km-light .km-hint span { background: rgba(255, 255, 255, .8); border-color: rgba(60, 90, 140, .25); }
      .km-card.km-light .km-hint b { color: #0369a1; }
    `;
    document.head.appendChild(st);
  }

  function open(opts) {
    opts = opts || {};
    if (popup) close();
    injectStyle();

    const back = document.createElement('div');
    back.className = 'km-backdrop';
    const card = document.createElement('div');
    card.className = 'km-card';
    card.innerHTML =
      '<div class="km-head"><span class="km-title"></span><button type="button" class="km-close">Done</button></div>' +
      '<div class="km-holder"></div>' +
      '<div class="km-hint"><span><b>\u2190 / \u2192</b> swipe sideways: note</span><span><b>\u2191 / \u2193</b> swipe up or down: scale</span></div>';
    card.querySelector('.km-title').textContent = opts.title || 'Key';
    const paintCard = () => {
      const t = Object.assign({}, root.Theme ? root.Theme.get() : FALLBACK_THEME, opts.theme || {});
      card.classList.toggle('km-light', t.base === 'light');
    };
    paintCard();
    const offCard = root.Theme ? root.Theme.subscribe(paintCard) : null;
    back.appendChild(card);
    document.body.appendChild(back);

    const holder = card.querySelector('.km-holder');
    const fit = () => {
      const short = window.innerHeight < 420;
      return {
        w: Math.min(window.innerWidth - 40, 760),
        h: window.innerHeight - (short ? 84 : 128)
      };
    };
    const menu = mount(holder, Object.assign({}, opts, { keys: opts.keys !== false, fit, onEscape: close }));

    function close() {
      if (!popup) return;
      const p = popup;
      popup = null;
      p.menu.destroy();
      if (offCard) offCard();
      p.back.remove();
      if (opts.onClose) opts.onClose(p.menu.getKey());
    }

    back.addEventListener('pointerdown', (e) => { if (e.target === back) close(); });
    card.querySelector('.km-close').addEventListener('click', close);
    popup = { back, menu, close };
    return { close, setKey: menu.setKey, getKey: menu.getKey };
  }

  function close() { if (popup) popup.close(); }
  function isOpen() { return !!popup; }

  root.KeyMenu = { mount, open, close, isOpen,
                   hueFor: (scaleId, scales) => { const l = scales || root.Scales.list; return hueFor(l.findIndex(s => s.id === scaleId), l.length); } };
})(typeof window !== 'undefined' ? window : this);
