/*!
 * synth-controls.js  -  rebindable keyboard + gamepad controls (no dependencies)
 *
 *   <script src="synth-controls.js"></script>   ->   window.SynthControls
 *
 *   const ctl = SynthControls.create({
 *     id: 'myInstrument',                       // bindings are remembered under this name (localStorage)
 *     actions: [ { id: 'c', label: 'C', group: 'Notes', kb: 'KeyA', pad: 'b0' }, ... ],
 *     isActive: () => true,                     // only react while this returns true
 *     onDown(id, source) { ... },               // an action went down  (source: 'kb' | 'pad')
 *     onUp(id, source)   { ... }                // ...and was released
 *   });
 *   ctl.start();                                // begin listening to keyboard + gamepad
 *   ctl.mountEditor(someDiv);                   // drop-in "click a cell, press a key / button" editor
 *
 * Keyboard bindings use physical key positions (event.code, e.g. 'KeyA'), so any keyboard layout works.
 * Gamepad bindings are 'b<n>' for a button (b0 = A on a standard pad) or 'a<n>-' / 'a<n>+' for a stick direction.
 */
(function (global) {
  'use strict';

  // ---------------------------------------------------------------- labels
  const PAD_BTN = ['A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', 'Back', 'Start', 'L3', 'R3', 'D-Up', 'D-Down', 'D-Left', 'D-Right', 'Home'];
  const PAD_AXIS = { 0: ['L-Stick \u2190', 'L-Stick \u2192'], 1: ['L-Stick \u2191', 'L-Stick \u2193'],
                     2: ['R-Stick \u2190', 'R-Stick \u2192'], 3: ['R-Stick \u2191', 'R-Stick \u2193'] };
  const KB_NAMES = {
    Space: 'Space', Enter: 'Enter', Backspace: 'Bksp', Delete: 'Del', Insert: 'Ins', Home: 'Home', End: 'End',
    PageUp: 'PgUp', PageDown: 'PgDn', ArrowUp: '\u2191', ArrowDown: '\u2193', ArrowLeft: '\u2190', ArrowRight: '\u2192',
    Backquote: '`', Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']', Backslash: '\\', Semicolon: ';',
    Quote: "'", Comma: ',', Period: '.', Slash: '/', ShiftLeft: 'L Shift', ShiftRight: 'R Shift', CapsLock: 'Caps',
    NumpadAdd: 'Num +', NumpadSubtract: 'Num -', NumpadMultiply: 'Num *', NumpadDivide: 'Num /',
    NumpadDecimal: 'Num .', NumpadEnter: 'Num Enter'
  };
  let standardPad = true;   // does the connected pad use the standard button layout? (affects the names shown)

  function kbLabel(code) {
    if (!code) return '';
    if (KB_NAMES[code]) return KB_NAMES[code];
    let m;
    if ((m = /^Key([A-Z])$/.exec(code))) return m[1];
    if ((m = /^Digit(\d)$/.exec(code))) return m[1];
    if ((m = /^Numpad(\d)$/.exec(code))) return 'Num ' + m[1];
    return code;
  }

  function padLabel(id) {
    if (!id) return '';
    let m;
    if ((m = /^b(\d+)$/.exec(id))) {
      const n = +m[1];
      return (standardPad && PAD_BTN[n]) ? PAD_BTN[n] : 'Btn ' + n;
    }
    if ((m = /^a(\d+)([+-])$/.exec(id))) {
      const n = +m[1], pos = m[2] === '+' ? 1 : 0;
      return (standardPad && PAD_AXIS[n]) ? PAD_AXIS[n][pos] : 'Axis ' + n + m[2];
    }
    return id;
  }

  // ---------------------------------------------------------------- shared gamepad poller
  // One animation-frame loop serves every controller set. It sleeps when nothing is listening, and wakes
  // when a pad connects (browsers only reveal a pad after its first button press).
  const sets = new Set();
  const padState = new Map();   // "padIndex:input" -> pressed (with hysteresis, so a stick does not flutter)
  let raf = 0;

  function readPads() {
    try { return Array.from(navigator.getGamepads ? navigator.getGamepads() : []).filter(Boolean); }
    catch (_) { return []; }
  }

  function frame() {
    raf = 0;
    let anyActive = false;
    sets.forEach(s => { if (s._wants()) anyActive = true; });
    if (!anyActive) return;                                   // nothing needs us; wake() restarts the loop
    const pads = readPads();
    const held = new Set();
    pads.forEach(gp => {
      standardPad = gp.mapping === 'standard';
      gp.buttons.forEach((b, i) => {
        const key = gp.index + ':b' + i;
        const v = typeof b === 'object' ? Math.max(b.value || 0, b.pressed ? 1 : 0) : +b;
        const now = padState.get(key) ? v > 0.35 : v > 0.6;
        padState.set(key, now);
        if (now) held.add('b' + i);
      });
      gp.axes.forEach((v, i) => {
        [['-', -v], ['+', v]].forEach(([sign, val]) => {
          const key = gp.index + ':a' + i + sign;
          const now = padState.get(key) ? val > 0.35 : val > 0.6;
          padState.set(key, now);
          if (now) held.add('a' + i + sign);
        });
      });
    });
    sets.forEach(s => s._padTick(held));
    if (pads.length) raf = requestAnimationFrame(frame);       // no pad connected: sleep until 'gamepadconnected'
  }

  function wake() { if (!raf) raf = requestAnimationFrame(frame); }
  window.addEventListener('gamepadconnected', () => { sets.forEach(s => s._padStatus && s._padStatus()); wake(); });
  window.addEventListener('gamepaddisconnected', () => { sets.forEach(s => s._padStatus && s._padStatus()); wake(); });

  // ---------------------------------------------------------------- one controller set
  function create(cfg) {
    const storeKey = 'synthControls.' + (cfg.id || 'default');
    const actions = cfg.actions.map(a => ({ ...a }));
    const byId = {};
    actions.forEach(a => { byId[a.id] = a; });

    const bind = { kb: {}, pad: {} };
    const defaults = { kb: {}, pad: {} };
    actions.forEach(a => {
      defaults.kb[a.id] = a.kb || null;
      defaults.pad[a.id] = a.pad || null;
    });

    function resetToDefaults() {
      ['kb', 'pad'].forEach(d => actions.forEach(a => { bind[d][a.id] = defaults[d][a.id]; }));
    }
    resetToDefaults();

    try {
      const saved = JSON.parse(localStorage.getItem(storeKey) || 'null');
      if (saved) {
        ['kb', 'pad'].forEach(d => {
          if (!saved[d]) return;
          actions.forEach(a => {
            if (Object.prototype.hasOwnProperty.call(saved[d], a.id)) {
              const v = saved[d][a.id];
              bind[d][a.id] = (typeof v === 'string' && v) ? v : null;
            }
          });
        });
      }
    } catch (_) {}

    function save() {
      try { localStorage.setItem(storeKey, JSON.stringify(bind)); } catch (_) {}
    }

    // lookup tables (rebuilt whenever a binding changes)
    let kbIndex = {};
    function rebuild() {
      kbIndex = {};
      actions.forEach(a => { if (bind.kb[a.id]) kbIndex[bind.kb[a.id]] = a.id; });
    }
    rebuild();

    // ---- which actions are down, and from where
    const kbDown = new Set();
    const padDown = new Set();
    const kbHeld = new Map();        // key code -> action id, so releasing works even if you rebind mid-hold
    const isDown = (id) => kbDown.has(id) || padDown.has(id);
    const changeFns = [];
    const liveFns = [];
    const emit = (list, ...a) => list.forEach(fn => { try { fn(...a); } catch (e) { console.error(e); } });

    function press(id, src) {
      const was = isDown(id);
      (src === 'kb' ? kbDown : padDown).add(id);
      if (!was) { if (cfg.onDown) cfg.onDown(id, src); emit(liveFns); }
    }
    function lift(id, src) {
      if (!(src === 'kb' ? kbDown : padDown).delete(id)) return;
      if (!isDown(id)) { if (cfg.onUp) cfg.onUp(id, src); emit(liveFns); }
    }
    function releaseAll() {
      kbHeld.clear();
      [...kbDown].forEach(id => lift(id, 'kb'));
      [...padDown].forEach(id => lift(id, 'pad'));
    }

    const isActive = () => (cfg.isActive ? !!cfg.isActive() : true);

    // ---- learn mode: "press the key / button you want"
    let learning = null;             // { id, device, fresh, done }
    let suppress = new Set();        // pad inputs held when learning began (or just bound): ignored until let go

    function learnKey(e) {
      if (!learning) return;
      if (e.code === 'Escape') { e.preventDefault(); e.stopPropagation(); cancelLearn(); return; }
      if (e.ctrlKey || e.altKey || e.metaKey || e.code === 'Tab') return;
      e.preventDefault();
      e.stopPropagation();
      if (learning.device !== 'kb') return;             // waiting for a gamepad press: swallow keys, ignore them
      const l = learning;
      kbSuppress.add(e.code);                           // the key is still down: do not play it as a note on release
      finishLearn(l, e.code);
    }
    const kbSuppress = new Set();

    function startLearn(id, device, done) {
      cancelLearn();
      learning = { id, device, fresh: true, done };
      window.addEventListener('keydown', learnKey, true);
      emit(changeFns, 'learn');
      wake();
    }
    function stopLearnListeners() { window.removeEventListener('keydown', learnKey, true); }
    function cancelLearn() {
      if (!learning) return;
      learning = null;
      stopLearnListeners();
      emit(changeFns, 'learn');
    }
    function finishLearn(l, value) {
      const moved = setBinding(l.id, l.device, value);
      learning = null;
      stopLearnListeners();
      if (l.done) l.done(moved);
      emit(changeFns, 'learn');
    }

    // ---- bindings
    function setBinding(id, device, value) {
      let moved = null;
      if (value) {
        actions.forEach(a => {
          if (a.id !== id && bind[device][a.id] === value) { bind[device][a.id] = null; moved = a; }
        });
      }
      if (device === 'kb') [...kbHeld.entries()].forEach(([code, aid]) => { if (aid === id || (moved && aid === moved.id)) { kbHeld.delete(code); lift(aid, 'kb'); } });
      if (device === 'pad') { lift(id, 'pad'); if (moved) lift(moved.id, 'pad'); }
      bind[device][id] = value || null;
      rebuild();
      save();
      emit(changeFns, 'change');
      return moved;
    }

    // ---- keyboard
    function onKeyDown(e) {
      if (learning) return;
      if (!isActive()) return;
      if (e.ctrlKey || e.altKey || e.metaKey) return;
      const t = e.target;
      if (t && (/^(TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable || (t.tagName === 'INPUT' && t.type !== 'range'))) return;
      const id = kbIndex[e.code];
      if (!id) return;
      e.preventDefault();
      if (e.repeat || kbSuppress.has(e.code)) return;
      kbHeld.set(e.code, id);
      press(id, 'kb');
    }
    function onKeyUp(e) {
      kbSuppress.delete(e.code);
      const id = kbHeld.get(e.code);
      if (id === undefined) return;
      kbHeld.delete(e.code);
      lift(id, 'kb');
    }

    // ---- gamepad (called once per frame by the shared poller)
    const self = {
      _wants() { return started && (isActive() || !!learning); },
      _padTick(rawHeld) {
        if (!started) return;
        // inputs that were already down when learning began / were just bound stay ignored until released
        if (learning && learning.fresh) { suppress = new Set(rawHeld); learning.fresh = false; return; }
        suppress.forEach(i => { if (!rawHeld.has(i)) suppress.delete(i); });
        const held = new Set([...rawHeld].filter(i => !suppress.has(i)));

        if (learning) {
          if (learning.device === 'pad' && held.size) {
            const picked = [...held].sort((a, b) => (a[0] === 'b' ? 0 : 1) - (b[0] === 'b' ? 0 : 1))[0];
            suppress.add(picked);
            finishLearn(learning, picked);
          }
          return;
        }
        const want = new Set();
        if (isActive()) actions.forEach(a => { const p = bind.pad[a.id]; if (p && held.has(p)) want.add(a.id); });
        [...padDown].forEach(id => { if (!want.has(id)) lift(id, 'pad'); });
        want.forEach(id => { if (!padDown.has(id)) press(id, 'pad'); });
      },
      _padStatus() { emit(changeFns, 'pad'); }
    };

    let started = false;
    function onBlur() { releaseAll(); }

    Object.assign(self, {
      actions,
      start() {
        if (started) return;
        started = true;
        window.addEventListener('keydown', onKeyDown);
        window.addEventListener('keyup', onKeyUp);
        window.addEventListener('blur', onBlur);
        sets.add(self);
        wake();
      },
      stop() {
        if (!started) return;
        started = false;
        cancelLearn();
        releaseAll();
        window.removeEventListener('keydown', onKeyDown);
        window.removeEventListener('keyup', onKeyUp);
        window.removeEventListener('blur', onBlur);
        sets.delete(self);
      },
      destroy() { self.stop(); },
      wake,
      releaseAll,

      get: (id, device) => bind[device][id] || null,
      set: setBinding,
      clear: (id, device) => setBinding(id, device, null),
      reset() { cancelLearn(); releaseAll(); resetToDefaults(); rebuild(); save(); emit(changeFns, 'change'); },
      label: (id, device) => (device === 'kb' ? kbLabel(bind.kb[id]) : padLabel(bind.pad[id])),
      isDown,
      downIds: () => actions.filter(a => isDown(a.id)).map(a => a.id),
      learn: startLearn,
      cancelLearn,
      isLearning: () => learning ? { id: learning.id, device: learning.device } : null,
      onChange(fn) { changeFns.push(fn); return () => { const i = changeFns.indexOf(fn); if (i >= 0) changeFns.splice(i, 1); }; },
      onLive(fn) { liveFns.push(fn); return () => { const i = liveFns.indexOf(fn); if (i >= 0) liveFns.splice(i, 1); }; },
      exportJSON() { return JSON.stringify(bind, null, 2); },
      importJSON(text) {
        const o = typeof text === 'string' ? JSON.parse(text) : text;
        if (!o || typeof o !== 'object') throw new Error('Not a controls file');
        ['kb', 'pad'].forEach(d => {
          if (!o[d]) return;
          actions.forEach(a => { if (Object.prototype.hasOwnProperty.call(o[d], a.id)) bind[d][a.id] = (typeof o[d][a.id] === 'string' && o[d][a.id]) ? o[d][a.id] : null; });
        });
        rebuild(); save(); emit(changeFns, 'change');
      },
      padNames() { return readPads().map(p => p.id); },
      mountEditor(container) { return mountEditor(self, container); }
    });
    return self;
  }

  // ---------------------------------------------------------------- the editor panel
  const CSS = `
.sc-ed{color:#e2e8f0;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;font-size:13px;display:flex;flex-direction:column;gap:10px}
.sc-ed *{box-sizing:border-box}
.sc-ed button{touch-action:manipulation;font-family:inherit}
.sc-top{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap}
.sc-status{font-size:12px;color:#94a3b8}
.sc-status b{color:#4ade80;font-weight:700}
.sc-btn{background:#1c2436;border:1px solid #334155;color:#cbd5e1;padding:6px 11px;border-radius:8px;font-size:12px;font-weight:600;cursor:pointer}
.sc-btn:active{background:#293247}
.sc-msg{min-height:16px;font-size:12px;color:#fbbf24}
.sc-help{font-size:12px;color:#94a3b8;line-height:1.45}
.sc-grid{display:grid;grid-template-columns:minmax(80px,1fr) minmax(110px,1.2fr) minmax(110px,1.2fr);gap:5px 8px;align-items:center}
.sc-h{font-size:11px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:#94a3b8;padding:2px 0}
.sc-group{grid-column:1/-1;font-size:11px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:#38bdf8;margin-top:8px;border-bottom:1px solid #262f42;padding-bottom:3px}
.sc-name{font-weight:600;padding:5px 6px;border-radius:6px;transition:background .08s}
.sc-name.sc-live{background:#fbbf24;color:#0f172a}
.sc-cell{display:flex;gap:4px;align-items:stretch}
.sc-bind{flex:1;min-width:0;background:#111622;border:1px solid #334155;color:#e2e8f0;border-radius:7px;padding:6px 8px;font-size:12px;font-weight:600;cursor:pointer;text-align:center;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.sc-bind.sc-none{color:#64748b;font-weight:500}
.sc-bind:hover{border-color:#38bdf8}
.sc-bind.sc-learning{background:#1d4ed8;border-color:#60a5fa;color:#fff;animation:scPulse .7s ease-in-out infinite alternate}
.sc-x{width:26px;background:#1c2436;border:1px solid #334155;color:#94a3b8;border-radius:7px;cursor:pointer;font-size:14px;line-height:1;padding:0}
.sc-x:hover{color:#f87171;border-color:#f87171}
.sc-x[disabled]{opacity:.25;cursor:default}
@keyframes scPulse{from{opacity:1}to{opacity:.6}}
`;
  function injectCss() {
    if (document.getElementById('synth-controls-css')) return;
    const st = document.createElement('style');
    st.id = 'synth-controls-css';
    st.textContent = CSS;
    document.head.appendChild(st);
  }

  function mountEditor(ctl, container) {
    injectCss();
    const root = document.createElement('div');
    root.className = 'sc-ed';
    root.innerHTML =
      '<div class="sc-top"><span class="sc-status"></span><button type="button" class="sc-btn" data-reset>Reset to defaults</button></div>' +
      '<div class="sc-help">Click a Keyboard or Gamepad cell, then press the key or button you want. Esc cancels. ' +
      'Each input can only do one thing: assigning one that is already used moves it. Rows light up when you press a bound input, so you can test.</div>' +
      '<div class="sc-msg"></div><div class="sc-grid"></div>';
    container.appendChild(root);
    const grid = root.querySelector('.sc-grid');
    const msg = root.querySelector('.sc-msg');
    const status = root.querySelector('.sc-status');
    const nameEls = {};
    const cellEls = {};

    grid.insertAdjacentHTML('beforeend', '<div class="sc-h">Action</div><div class="sc-h">Keyboard</div><div class="sc-h">Gamepad</div>');
    let lastGroup = null;
    ctl.actions.forEach(a => {
      if (a.group && a.group !== lastGroup) {
        lastGroup = a.group;
        const g = document.createElement('div');
        g.className = 'sc-group';
        g.textContent = a.group;
        grid.appendChild(g);
      }
      const name = document.createElement('div');
      name.className = 'sc-name';
      name.textContent = a.label || a.id;
      grid.appendChild(name);
      nameEls[a.id] = name;
      cellEls[a.id] = {};
      ['kb', 'pad'].forEach(dev => {
        const cell = document.createElement('div');
        cell.className = 'sc-cell';
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'sc-bind';
        const x = document.createElement('button');
        x.type = 'button';
        x.className = 'sc-x';
        x.textContent = '\u00d7';
        x.title = 'Clear this binding';
        b.addEventListener('click', () => {
          const l = ctl.isLearning();
          if (l && l.id === a.id && l.device === dev) { ctl.cancelLearn(); return; }
          msg.textContent = '';
          ctl.learn(a.id, dev, (moved) => {
            msg.textContent = moved ? 'Moved from \u201c' + (moved.label || moved.id) + '\u201d.' : '';
          });
        });
        x.addEventListener('click', () => { ctl.cancelLearn(); ctl.clear(a.id, dev); msg.textContent = ''; });
        cell.append(b, x);
        grid.appendChild(cell);
        cellEls[a.id][dev] = { b, x };
      });
    });

    function refresh() {
      const l = ctl.isLearning();
      ctl.actions.forEach(a => {
        ['kb', 'pad'].forEach(dev => {
          const { b, x } = cellEls[a.id][dev];
          const learningHere = l && l.id === a.id && l.device === dev;
          const lab = ctl.label(a.id, dev);
          b.classList.toggle('sc-learning', !!learningHere);
          b.classList.toggle('sc-none', !lab && !learningHere);
          b.textContent = learningHere ? (dev === 'kb' ? 'Press a key\u2026' : 'Press a button\u2026') : (lab || '\u2014');
          x.disabled = !ctl.get(a.id, dev);
        });
      });
      refreshStatus();
    }
    function refreshStatus() {
      const names = ctl.padNames();
      status.innerHTML = names.length
        ? 'Gamepad: <b>connected</b> (' + names[0].replace(/\(.*$/, '').trim().slice(0, 40).replace(/</g, '&lt;') + ')'
        : 'Gamepad: none detected \u2014 press any button on it';
    }
    function refreshLive() {
      ctl.actions.forEach(a => nameEls[a.id].classList.toggle('sc-live', ctl.isDown(a.id)));
    }

    root.querySelector('[data-reset]').addEventListener('click', () => { ctl.reset(); msg.textContent = 'Back to the default controls.'; });
    const offChange = ctl.onChange(refresh);
    const offLive = ctl.onLive(refreshLive);
    refresh();
    return {
      refresh,
      destroy() { offChange(); offLive(); ctl.cancelLearn(); root.remove(); }
    };
  }

  global.SynthControls = { create, kbLabel, padLabel };
})(window);
