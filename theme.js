/* theme.js — one shared look for the wheel, the key menu, and the page that hosts them.
 *
 *   <script src="theme.js"></script>          (load it BEFORE key-menu.js and wheel.js)
 *
 *   Theme.get()                  the current settings (base is always resolved to 'dark' or 'light')
 *   Theme.set({ shading: 'spectrum' })   change one or more settings; every listening component redraws
 *   Theme.subscribe(fn)          fn(theme) on every change; returns an unsubscribe function
 *   Theme.mountPanel(el)         drops a ready-made settings panel into any element
 *
 * Settings
 *   base         'dark' | 'light' | 'auto'          page style. Light flips every surface; out-of-key notes go white.
 *   hueMode      'key' | 'fixed'                    'key'  = colour follows the chosen scale, exactly like the key menu
 *                                                   'fixed' = one colour (see hue) whatever the key
 *   hue          0..360                             used when hueMode is 'fixed'
 *   shading      'distance' | 'spectrum' | 'flat'   how the wheel colours its in-key notes and chords
 *                  distance: the home note/chord is the active-key colour, and each step away is a darker shade
 *                  spectrum: hue turns a little at every step around the wheel, home stays the active-key colour
 *                  flat:     every in-key cell the same shade, home still stands out
 *   chordAccent  'amber' | 'complement'             colour of chord-tone highlights on the note ring
 *   holdNumbers  true | false                       true = chord highlights on the notes show only while a chord is held
 *
 * Everything is optional: wheel.js and key-menu.js fall back to the dark / follow-the-key / distance look
 * when theme.js is not loaded, and a single component can override any setting with its own `theme: {...}` option.
 */
(function (root) {
  'use strict';

  const DEFAULTS = { base: 'dark', hueMode: 'key', hue: 210, shading: 'distance', chordAccent: 'amber', holdNumbers: false };
  const CHOICES = {
    base: ['dark', 'light', 'auto'],
    hueMode: ['key', 'fixed'],
    shading: ['distance', 'spectrum', 'flat'],
    chordAccent: ['amber', 'complement']
  };

  let state = Object.assign({}, DEFAULTS);
  const subs = new Set();
  const mq = root.matchMedia ? root.matchMedia('(prefers-color-scheme: light)') : null;

  function get() {
    const s = Object.assign({}, state);
    if (s.base === 'auto') s.base = mq && mq.matches ? 'light' : 'dark';
    return s;
  }

  function notify() {
    const t = get();
    subs.forEach(fn => { try { fn(t); } catch (e) { if (root.console) console.error(e); } });
  }

  function set(patch) {
    let changed = false;
    Object.keys(patch || {}).forEach(k => {
      if (!(k in DEFAULTS)) return;
      let v = patch[k];
      if (CHOICES[k] && CHOICES[k].indexOf(v) < 0) return;
      if (k === 'hue') v = ((Number(v) % 360) + 360) % 360;
      if (k === 'holdNumbers') v = !!v;
      if (state[k] !== v) { state[k] = v; changed = true; }
    });
    if (changed) notify();
  }

  function subscribe(fn) {
    subs.add(fn);
    return function () { subs.delete(fn); };
  }

  if (mq && mq.addEventListener) mq.addEventListener('change', () => { if (state.base === 'auto') notify(); });

  // ---- ready-made settings panel ----
  function injectStyle() {
    if (document.getElementById('th-style')) return;
    const st = document.createElement('style');
    st.id = 'th-style';
    st.textContent = `
      .th-panel { display: flex; flex-wrap: wrap; gap: 8px 14px; align-items: center; font: 12px/1.2 Inter, system-ui, sans-serif; }
      .th-panel label { display: flex; align-items: center; gap: 6px; }
      .th-panel .th-name { opacity: .7; text-transform: uppercase; letter-spacing: .06em; font-size: 10px; }
      .th-panel select, .th-panel input[type=range] { font: inherit; }
      .th-panel select { padding: 4px 6px; border-radius: 6px; border: 1px solid rgba(128,150,190,.45); background: rgba(128,150,190,.14); color: inherit; }
      .th-panel input[type=range] { width: 90px; }
    `;
    document.head.appendChild(st);
  }

  function mountPanel(el, opts) {
    opts = opts || {};
    injectStyle();
    const wrap = document.createElement('div');
    wrap.className = 'th-panel';
    const choice = (label, key, options) =>
      '<label><span class="th-name">' + label + '</span><select data-k="' + key + '">' +
      options.map(o => '<option value="' + o[0] + '">' + o[1] + '</option>').join('') + '</select></label>';
    wrap.innerHTML =
      choice('Page', 'base', [['dark', 'Dark'], ['light', 'Light'], ['auto', 'Auto']]) +
      choice('Colour', 'hueMode', [['key', 'Follows the key'], ['fixed', 'One fixed colour']]) +
      '<label data-for="hue"><span class="th-name">Hue</span><input type="range" min="0" max="359" data-k="hue"></label>' +
      choice('Shading', 'shading', [['distance', 'Darker away from home'], ['spectrum', 'Spectrum'], ['flat', 'Flat']]) +
      choice('Chord tones', 'chordAccent', [['amber', 'Amber'], ['complement', 'Complement of key']]) +
      '<label><input type="checkbox" data-k="holdNumbers"><span>Chord highlights only while held</span></label>';
    el.appendChild(wrap);

    function sync(t) {
      const cur = Object.assign({}, state);
      wrap.querySelectorAll('[data-k]').forEach(c => {
        const k = c.getAttribute('data-k');
        if (c.type === 'checkbox') c.checked = !!cur[k]; else c.value = cur[k];
      });
      wrap.querySelector('[data-for="hue"]').style.display = cur.hueMode === 'fixed' ? '' : 'none';
    }
    wrap.addEventListener('input', (e) => {
      const c = e.target, k = c.getAttribute && c.getAttribute('data-k');
      if (!k) return;
      set({ [k]: c.type === 'checkbox' ? c.checked : (k === 'hue' ? Number(c.value) : c.value) });
    });
    const off = subscribe(sync);
    sync();
    return { el: wrap, destroy() { off(); wrap.remove(); } };
  }

  root.Theme = { get, set, subscribe, mountPanel, defaults: Object.assign({}, DEFAULTS) };
})(typeof window !== 'undefined' ? window : this);
