/*!
 * synth-shaper.js  -  the "Sine Shaper" tone editor as a drop-in widget (needs synth-engine.js and synth-controls.js first)
 *
 *   <script src="synth-engine.js"></script>
 *   <script src="synth-controls.js"></script>
 *   <script src="synth-shaper.js"></script>
 *
 *   // As a pop-up:
 *   SynthShaper.open({ tone: myTone, label: 'NOTE tone', bus: 'preview',
 *                      onApply(tone, presetKey) { myTone = tone; },   // "Use Tone & Back"
 *                      onClose() { ... } });      // runs after Close, Apply or a backdrop click
 *   SynthShaper.close();  SynthShaper.isOpen();
 *
 *   // Or inline, docked inside any element:
 *   const ed = SynthShaper.mount(document.getElementById('editor'), { tone, bus: 'preview',
 *                                 onChange(tone) { ... }, onApply(tone) { ... } });
 *   ed.getTone();  ed.setTone(tone);  ed.destroy();
 *
 * The editor carries its own CSS (every class is under .ss-root), so it will not clash with the host page.
 */
(function (global) {
  'use strict';
  if (!global.Synth) throw new Error('synth-shaper.js needs synth-engine.js loaded first');
  if (!global.SynthControls) throw new Error('synth-shaper.js needs synth-controls.js loaded first');

  const TONE_PRESETS = Synth.presets;
  const midiToFreq = Synth.midiToFreq;
  const { buildPartialsFromTone, FX_TAIL, fxTailLabel, fxOf, fxSame, fxShow, playFrequencyWithTone } = Synth.internals;
  const SHAPER_NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

  const CSS = `
.ss-backdrop{display:none;position:fixed;inset:0;background:rgba(7,10,17,.78);backdrop-filter:blur(4px);z-index:100;align-items:center;justify-content:center;padding:12px;touch-action:auto}
.ss-backdrop.open{display:flex}
.ss-root{color:#f1f5f9;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;font-size:14px;box-sizing:border-box}
.ss-root *{box-sizing:border-box;touch-action:pan-y}
.ss-root .ss-pill,.ss-root .ss-close{touch-action:manipulation}
.ss-root .ss-help-btn{touch-action:none}
.ss-card{background:#161b26;border:1px solid #334155;border-radius:14px;width:min(740px,96vw);max-height:92vh;display:flex;flex-direction:column;overflow:hidden;box-shadow:0 20px 50px rgba(0,0,0,.65)}
.ss-root.ss-inline .ss-card{width:100%;max-height:none;box-shadow:none}
.ss-header{display:flex;align-items:center;justify-content:space-between;padding:12px 16px;border-bottom:1px solid #262f42;background:#121722;flex-shrink:0}
.ss-header h2{font-size:15px;font-weight:700;color:#f8fafc;margin:0}
.ss-close{background:#1e293b;border:1px solid #334155;color:#cbd5e1;border-radius:8px;padding:5px 11px;font-size:12px;font-weight:700;cursor:pointer}
.ss-close:active{background:#334155}
.ss-body{padding:14px 20px 14px 14px;overflow-y:auto;display:flex;flex-direction:column;gap:14px;scrollbar-width:auto;scrollbar-color:#475569 #111622}
.ss-body::-webkit-scrollbar{width:26px}
.ss-body::-webkit-scrollbar-track{background:#111622;border-left:1px solid #252e42}
.ss-body::-webkit-scrollbar-thumb{background:#475569;border-radius:9px;border:4px solid #111622}
.ss-body::-webkit-scrollbar-thumb:hover,.ss-body::-webkit-scrollbar-thumb:active{background:#38bdf8}
.ss-group{background:#111622;border:1px solid #252e42;border-radius:10px;padding:12px;display:flex;flex-direction:column;gap:10px}
.ss-pill-row{display:flex;flex-wrap:wrap;gap:7px}
.ss-pill{white-space:nowrap;background:#1c2436;border:1px solid #334155;color:#cbd5e1;padding:7px 12px;border-radius:8px;font-size:12px;font-weight:600;cursor:pointer}
.ss-pill.active{background:#0f2942;border-color:#38bdf8;color:#38bdf8}
.ss-pill.accent{background:#1d4ed8;border-color:#60a5fa;color:#fff}
.ss-zone{font-size:11px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:#94a3b8;margin:8px 0 5px}
.ss-hint{font-size:12px;color:#94a3b8;line-height:1.45}
.shaper-stage{position:sticky;top:0;z-index:6;flex-shrink:0;box-shadow:0 6px 14px rgba(0,0,0,.45);background:#0f1420;border:1px solid #262f42;border-radius:10px;padding:10px;display:flex;flex-direction:column;gap:8px}
.shaper-oct-row{display:flex;align-items:center;justify-content:space-between;gap:8px}
.shaper-oct-controls{display:flex;align-items:center;gap:8px}
.shaper-oct-controls output{min-width:68px;text-align:center;font-size:12px;font-weight:700;color:#f8fafc}
.shaper-keys{display:grid;grid-template-columns:repeat(13,1fr);gap:4px}
.s-key{height:64px;display:flex;flex-direction:column;justify-content:space-between;align-items:center;padding:4px 0 5px;background:#f1f5f9;color:#0f172a;border:1px solid #94a3b8;border-radius:6px;font-size:11px;font-weight:700;cursor:pointer}
.s-key.sharp{background:#1e293b;color:#f8fafc;border-color:#475569;height:50px}
.s-bind{font-size:10px;font-weight:600;opacity:.7;line-height:1}
.s-key.down{background:#fbbf24;color:#0f172a;transform:translateY(1px)}
.ss-wave{position:absolute;inset:6px;width:calc(100% - 12px);height:calc(100% - 12px);background:rgba(15,20,32,.96);border:1px solid #334155;border-radius:8px;opacity:0;pointer-events:none;transition:opacity .2s}
.ss-wave.show{opacity:1}
.shaper-sliders{display:grid;grid-template-columns:1fr 1fr;gap:10px 16px}
@media (max-width:560px){.shaper-sliders{grid-template-columns:1fr}}
.s-slider-row{display:flex;flex-direction:column;gap:4px}
.s-slider-head{display:flex;justify-content:space-between;font-size:12px;font-weight:600;color:#cbd5e1}
.s-slider-head output{color:#38bdf8;font-variant-numeric:tabular-nums}
.s-label-wrap{display:inline-flex;align-items:center;gap:6px}
.s-help-btn{width:18px;height:18px;border-radius:50%;border:1px solid #475569;background:#1e293b;color:#94a3b8;font-size:11px;font-weight:800;line-height:1;display:inline-flex;align-items:center;justify-content:center;cursor:pointer;padding:0;transition:transform .08s ease,background-color .12s ease,border-color .12s ease,color .12s ease}
.s-help-btn:hover{border-color:#38bdf8;color:#e2e8f0}
.s-help-btn.armed{background:#1d4ed8;border-color:#60a5fa;color:#fff;transform:scale(.9) translateY(1px);box-shadow:inset 0 2px 4px rgba(0,0,0,.45),0 0 0 2px rgba(56,189,248,.35)}
.ss-help{display:none;position:fixed;inset:0;background:rgba(7,10,17,.78);backdrop-filter:blur(4px);z-index:250;align-items:center;justify-content:center;padding:12px}
.ss-help.open{display:flex}
.ss-help-card{width:min(440px,92vw)}
#ss-controls-panel{display:none}
.ss-body.ss-controls-mode>*:not(.shaper-stage):not(#ss-controls-panel){display:none}
.ss-body.ss-controls-mode #ss-controls-panel{display:flex}
.shaper-oct-row{flex-wrap:wrap}
.shaper-keys{grid-template-columns:repeat(13,minmax(0,1fr))}
.s-key{min-width:0;overflow:hidden}
.ss-body.ss-controls-mode .ss-wave{display:none}
@media (max-width:560px){
  .shaper-keys{gap:2px}
  .s-key{height:58px;font-size:10px;padding:3px 0 4px}
  .s-key.sharp{height:44px}
  .s-bind{font-size:8px;letter-spacing:-.3px}
  .s-pad{font-size:7px}
  .shaper-stage{padding:8px 6px}
}
@media (max-height:480px){
  .s-key{height:44px}
  .s-key.sharp{height:34px}
  .shaper-stage{padding:6px 8px;gap:4px}
}
.s-key.learning,.ss-pill.learning{outline:2px solid #60a5fa;outline-offset:2px;animation:ssPulse .7s ease-in-out infinite alternate}
@keyframes ssPulse{from{box-shadow:0 0 0 0 rgba(96,165,250,.0)}to{box-shadow:0 0 12px 2px rgba(96,165,250,.8)}}
.s-pad{font-size:9px;font-weight:600;opacity:.65;line-height:1;max-width:100%;padding:0 2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.ss-help-copy{font-size:13.5px;line-height:1.55;color:#e2e8f0;margin:0}
.s-slider-row input[type=range]{-webkit-appearance:none;appearance:none;width:100%;height:30px;background:transparent}
.s-slider-row input[type=range]::-webkit-slider-runnable-track{height:6px;background:#334155;border-radius:4px}
.s-slider-row input[type=range]::-webkit-slider-thumb{-webkit-appearance:none;width:22px;height:22px;margin-top:-8px;border-radius:50%;background:#38bdf8;border:2px solid #0f172a}
.s-slider-row input[type=range]::-moz-range-track{height:6px;background:#334155;border-radius:4px}
.s-slider-row input[type=range]::-moz-range-thumb{width:20px;height:20px;border-radius:50%;background:#38bdf8;border:2px solid #0f172a}
`;
  const TEMPLATE = `    <div class="ss-card">
      <div class="ss-header">
        <h2>Sine Shaper <span id="shaper-target-label" style="font-size:12px; font-weight:600; color:#38bdf8;"></span></h2>
        <div style="display:flex; gap:8px;">
          <button id="apply-shaper-btn" class="ss-pill accent" style="padding:5px 12px;" type="button">Use Tone &amp; Back</button>
          <button id="close-shaper-btn" class="ss-close" type="button">Close</button>
        </div>
      </div>

      <div class="ss-body" id="ss-main-body">
        <div class="shaper-stage">
          <div class="shaper-oct-row">
            <div class="shaper-oct-controls">
              <button id="shaper-oct-down" class="ss-pill" style="padding:4px 10px;" type="button">&minus;</button>
              <output id="shaper-oct-label">Octave 4</output>
              <button id="shaper-oct-up" class="ss-pill" style="padding:4px 10px;" type="button">+</button>
              <span id="shaper-held" class="ss-hint" style="font-size:11px; min-width:78px;">keys down: 0</span>
              <button id="ss-controls-btn" class="ss-pill" style="padding:4px 10px;" type="button">&#9881; Controls</button>
            </div>
            <span class="ss-hint" style="font-size:11px;">Rebind keys and gamepad buttons in Controls &bull; hold several keys for chords</span>
          </div>
          <div id="shaper-keys" class="shaper-keys"></div>
          <canvas id="wave-canvas" class="ss-wave" aria-hidden="true"></canvas>
        </div>
        <div id="ss-controls-panel" class="ss-group">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
            <strong style="font-size:13px;">Controls <span class="ss-hint" style="font-weight:400;">&mdash; the keys above show what is bound where</span></strong>
            <button id="close-controls-btn" class="ss-pill accent" type="button">Done</button>
          </div>
          <div id="ss-controls-body"></div>
        </div>

        <div class="ss-group">
          <div class="shaper-sliders">
            <div class="s-slider-row">
              <div class="s-slider-head">
                <label for="s-attack">Attack</label>
                <output id="s-attack-val"></output>
              </div>
              <input type="range" id="s-attack" min="0.005" max="1" step="0.005" value="0.015">
            </div>

            <div class="s-slider-row">
              <div class="s-slider-head">
                <label for="s-decay">Decay</label>
                <output id="s-decay-val"></output>
              </div>
              <input type="range" id="s-decay" min="0.1" max="4" step="0.05" value="1.6">
            </div>

            <div class="s-slider-row">
              <div class="s-slider-head">
                <label for="s-harmonics">Harmonics</label>
                <output id="s-harmonics-val"></output>
              </div>
              <input type="range" id="s-harmonics" min="1" max="12" step="1" value="3">
            </div>

            <div class="s-slider-row">
              <div class="s-slider-head">
                <label for="s-shimmer">Overtone / Shimmer</label>
                <output id="s-shimmer-val"></output>
              </div>
              <input type="range" id="s-shimmer" min="0" max="100" step="1" value="8">
            </div>

            <div class="s-slider-row">
              <div class="s-slider-head">
                <label for="s-pluck">Pluck Transient</label>
                <output id="s-pluck-val"></output>
              </div>
              <input type="range" id="s-pluck" min="0" max="100" step="1" value="0">
            </div>
          </div>

          <div class="ss-zone">Distortion</div>
          <div class="ss-pill-row" id="s-drive-type-row">
            <button class="ss-pill" data-drive-type="soft" type="button">Overdrive</button>
            <button class="ss-pill" data-drive-type="hard" type="button">Distortion</button>
            <button class="ss-pill" data-drive-type="fuzz" type="button">Fuzz</button>
            <button class="ss-pill" data-drive-type="fold" type="button">Fold</button>
          </div>
          <div class="ss-pill-row" id="s-drive-mode-row">
            <button class="ss-pill" data-drive-mode="note" type="button">Each note (clear chords)</button>
            <button class="ss-pill" data-drive-mode="mix" type="button">Whole mix (thick, smeary)</button>
          </div>
          <p class="ss-hint" style="font-size:11px;"><strong>Each note</strong> distorts every note on its own, so chords keep their harmony, and Tone follows each note's pitch. <strong>Whole mix</strong> distorts everything together: crunchier, but notes smear into each other. <strong>Blend</strong> mixes some clean sound back in.</p>
          <div class="shaper-sliders">
            <div class="s-slider-row">
              <div class="s-slider-head">
                <label for="s-drive">Drive</label>
                <output id="s-drive-val"></output>
              </div>
              <input type="range" id="s-drive" min="0" max="100" step="1" value="0">
            </div>

            <div class="s-slider-row">
              <div class="s-slider-head">
                <label for="s-mix">Blend (clean &harr; distorted)</label>
                <output id="s-mix-val"></output>
              </div>
              <input type="range" id="s-mix" min="0" max="100" step="1" value="100">
            </div>

            <div class="s-slider-row">
              <div class="s-slider-head">
                <label for="s-cut">Tone (dark &harr; bright)</label>
                <output id="s-cut-val"></output>
              </div>
              <input type="range" id="s-cut" min="0" max="100" step="1" value="100">
            </div>
          </div>

                    <div class="ss-zone">Movement</div>
          <div class="shaper-sliders">
            <div class="s-slider-row">
              <div class="s-slider-head">
                <label for="s-chorus">Chorus</label>
                <output id="s-chorus-val"></output>
              </div>
              <input type="range" id="s-chorus" min="0" max="100" step="1" value="0">
            </div>
            <div class="s-slider-row">
              <div class="s-slider-head">
                <label for="s-trem">Tremolo</label>
                <output id="s-trem-val"></output>
              </div>
              <input type="range" id="s-trem" min="0" max="100" step="1" value="0">
            </div>
            <div class="s-slider-row">
              <div class="s-slider-head">
                <label for="s-trem-rate">Tremolo speed</label>
                <output id="s-trem-rate-val"></output>
              </div>
              <input type="range" id="s-trem-rate" min="0" max="100" step="1" value="0">
            </div>
            <div class="s-slider-row">
              <div class="s-slider-head">
                <label for="s-detune">Detune</label>
                <output id="s-detune-val"></output>
              </div>
              <input type="range" id="s-detune" min="0" max="50" step="1" value="0">
            </div>
            <div class="s-slider-row">
              <div class="s-slider-head">
                <label for="s-spread">Stereo spread</label>
                <output id="s-spread-val"></output>
              </div>
              <input type="range" id="s-spread" min="0" max="100" step="1" value="0">
            </div>
          </div>
          <div class="ss-zone">Space</div>
          <div class="shaper-sliders">
            <div class="s-slider-row">
              <div class="s-slider-head">
                <label for="s-echo">Echo</label>
                <output id="s-echo-val"></output>
              </div>
              <input type="range" id="s-echo" min="0" max="100" step="1" value="0">
            </div>
            <div class="s-slider-row">
              <div class="s-slider-head">
                <label for="s-echo-time">Echo time</label>
                <output id="s-echo-time-val"></output>
              </div>
              <input type="range" id="s-echo-time" min="0" max="100" step="1" value="0">
            </div>
            <div class="s-slider-row">
              <div class="s-slider-head">
                <label for="s-echo-fb">Echo repeats</label>
                <output id="s-echo-fb-val"></output>
              </div>
              <input type="range" id="s-echo-fb" min="0" max="100" step="1" value="0">
            </div>
            <div class="s-slider-row">
              <div class="s-slider-head">
                <label for="s-reverb">Reverb</label>
                <output id="s-reverb-val"></output>
              </div>
              <input type="range" id="s-reverb" min="0" max="100" step="1" value="0">
            </div>
            <div class="s-slider-row">
              <div class="s-slider-head">
                <label for="s-reverb-size">Reverb size</label>
                <output id="s-reverb-size-val"></output>
              </div>
              <input type="range" id="s-reverb-size" min="0" max="100" step="1" value="0">
            </div>
          </div>

          <div class="ss-pill-row" style="margin-top:4px;">
            <button class="ss-pill" data-shaper-preset="harp" type="button">Warm Harp</button>
            <button class="ss-pill" data-shaper-preset="sine" type="button">Sine</button>
            <button class="ss-pill" data-shaper-preset="flute" type="button">Flute</button>
            <button class="ss-pill" data-shaper-preset="piano" type="button">Piano</button>
            <button class="ss-pill" data-shaper-preset="bell" type="button">Bell</button>
            <button class="ss-pill" data-shaper-preset="crunch" type="button">Crunch</button>
            <button class="ss-pill" data-shaper-preset="heavy" type="button">Heavy</button>
            <button class="ss-pill" data-shaper-preset="fuzz" type="button">Fuzz</button>
            <button class="ss-pill" data-shaper-preset="fold" type="button">Wavefold</button>
            <button class="ss-pill" data-shaper-preset="dream" type="button">Dream Pad</button>
            <button class="ss-pill" data-shaper-preset="echo" type="button">Echo Pluck</button>
            <button class="ss-pill" data-shaper-preset="wobble" type="button">Wobble Keys</button>
          </div>
          <div class="ss-pill-row" style="margin-top:2px;">
            <button class="ss-pill" id="ss-copy-patch" type="button">Copy patch (JSON)</button>
            <button class="ss-pill" id="ss-paste-patch" type="button">Paste patch</button>
            <span id="ss-patch-msg" class="ss-hint" style="align-self:center;"></span>
          </div>
        </div>
      </div>
    </div>
<div class="ss-help" id="ss-help" role="dialog" aria-modal="true">
  <div class="ss-card ss-help-card">
    <div class="ss-header"><h2 id="slider-help-title">Slider Info</h2>
      <button id="close-slider-help-btn" class="ss-close" type="button">Close</button></div>
    <div class="ss-body"><div class="ss-group"><p id="slider-help-text" class="ss-help-copy"></p></div></div>
  </div>
</div>`;

  function injectCss() {
    if (document.getElementById('synth-shaper-css')) return;
    const st = document.createElement('style');
    st.id = 'synth-shaper-css';
    st.textContent = CSS;
    document.head.appendChild(st);
  }

  // Which preset (if any) does this tone exactly match?
  function matchPreset(t) {
    return Object.keys(TONE_PRESETS).find(k => {
      const p = TONE_PRESETS[k];
      return p.attack === t.attack && p.decay === t.decay && p.harmonics === t.harmonics &&
             p.shimmer === t.shimmer && fxSame(p, t);
    }) || null;
  }

  // Build one editor inside `root` (a .ss-root element). `opts` may be changed later by the host.
  function createEditor(root, opts, hooks) {
    const $ = (id) => root.querySelector('#' + id);
    const cleanups = [];
    const listen = (target, type, fn, o) => { target.addEventListener(type, fn, o); cleanups.push(() => target.removeEventListener(type, fn, o)); };
    let busName = opts.bus || 'preview';
    const isActive = () => hooks.isActive();
    const changed = () => { if (opts.onChange) opts.onChange({ ...draftTone }); };

    const sSliders = {
      attack:    $('s-attack'),
      decay:     $('s-decay'),
      harmonics: $('s-harmonics'),
      shimmer:   $('s-shimmer'),
      drive:     $('s-drive'),
      mix:       $('s-mix'),
      cut:       $('s-cut')
    };

    Object.keys(FX_TAIL).forEach(k => { sSliders[k] = $(FX_TAIL[k]); });   // Movement + Space knobs
    let shaperOctave = 4;
    let draftTone = { ...(opts.tone || TONE_PRESETS.harp) };

    function updateShaperLabels() {
      $('s-attack-val').textContent    = Number(sSliders.attack.value).toFixed(3) + ' s';
      $('s-decay-val').textContent     = Number(sSliders.decay.value).toFixed(2) + ' s';
      $('s-harmonics-val').textContent = sSliders.harmonics.value;
      $('s-shimmer-val').textContent   = sSliders.shimmer.value + '%';
      $('s-drive-val').textContent     = sSliders.drive.value + '%';
      $('s-mix-val').textContent       = sSliders.mix.value + '%';
      $('s-cut-val').textContent       = sSliders.cut.value + '%';
      fxTailLabels();
    }

    function readDraftFromSliders(customName = 'Custom Tone') {
      draftTone = {
        name: customName,
        attack: Number(sSliders.attack.value),
        decay: Number(sSliders.decay.value),
        harmonics: Number(sSliders.harmonics.value),
        shimmer: Number(sSliders.shimmer.value),
        drive: Number(sSliders.drive.value),
        driveType: draftTone.driveType || 'soft',
        driveMode: draftTone.driveMode || 'note',
        mix: Number(sSliders.mix.value),
        cut: Number(sSliders.cut.value),
        ...fxTailRead()
      };
    }

    function loadToneIntoShaper(toneObj) {
      sSliders.attack.value = toneObj.attack;
      sSliders.decay.value = toneObj.decay;
      sSliders.harmonics.value = toneObj.harmonics;
      sSliders.shimmer.value = toneObj.shimmer;
      const fxs = fxOf(toneObj);
      sSliders.drive.value = fxs.drive;
      sSliders.mix.value = fxs.mix;
      sSliders.cut.value = fxs.cut;
      Object.keys(FX_TAIL).forEach(k => { sSliders[k].value = fxs[k]; });
      draftTone = { ...toneObj, drive: fxs.drive, driveType: fxs.type, driveMode: fxs.mode, mix: fxs.mix, cut: fxs.cut, ...fxTailFields(fxs) };
      syncDriveTypePills();
      updateShaperLabels();
    }

    // Wave preview canvas
    const waveCanvas = $('wave-canvas');
    const wctx = waveCanvas.getContext('2d');
    let waveTimer = null;
    let waveHolding = false;

    function showWave() {
      waveCanvas.classList.add('show');
      drawWave();
      clearTimeout(waveTimer);
      if (!waveHolding) {
        waveTimer = setTimeout(() => waveCanvas.classList.remove('show'), 1200);
      }
    }

    function drawWave() {
      const dpr = window.devicePixelRatio || 1;
      const W = waveCanvas.clientWidth;
      const H = waveCanvas.clientHeight;
      if (!W || !H) return;
      waveCanvas.width = W * dpr;
      waveCanvas.height = H * dpr;
      wctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      wctx.clearRect(0, 0, W, H);

      const pad = 10, gap = 14;
      const top = 24, bottom = H - pad;
      const midY = (top + bottom) / 2;
      const halfH = (bottom - top) / 2;
      const leftX = pad, leftW = W / 2 - pad - gap / 2;
      const rightX = W / 2 + gap / 2, rightW = W / 2 - pad - gap / 2;

      wctx.font = '11px sans-serif';
      wctx.fillStyle = '#94a3b8';
      wctx.fillText('Wave shape', leftX, 15);
      wctx.fillText('Volume envelope (5 s)', rightX, 15);

      const fxd = fxOf(draftTone);   // the wave preview shows the distorted shape
      const partials = buildPartialsFromTone(draftTone);
      if (fxd.detune > 0) partials.push([Math.pow(2, fxd.detune / 1200), 0.45]);
      const N = 360, cycles = 2;
      const samples = [];
      let peak = 0;
      for (let i = 0; i <= N; i++) {
        const t = (i / N) * cycles;
        let y = 0;
        partials.forEach(([mult, level]) => { y += level * Math.sin(2 * Math.PI * mult * t); });
        samples.push(y);
        peak = Math.max(peak, Math.abs(y));
      }

      wctx.strokeStyle = '#334155';
      wctx.lineWidth = 1;
      wctx.beginPath(); wctx.moveTo(leftX, midY); wctx.lineTo(leftX + leftW, midY); wctx.stroke();

      wctx.setLineDash([4, 4]);
      wctx.beginPath();
      for (let i = 0; i <= N; i++) {
        const x = leftX + (i / N) * leftW;
        const y = midY - Math.sin(2 * Math.PI * (i / N) * cycles) * halfH * 0.88;
        i ? wctx.lineTo(x, y) : wctx.moveTo(x, y);
      }
      wctx.stroke();
      wctx.setLineDash([]);

      wctx.strokeStyle = '#38bdf8';
      wctx.lineWidth = 2.2;
      wctx.beginPath();
      const shown = fxd.drive > 0 ? fxShow(samples, peak, fxd) : samples.map(v => v / (peak || 1));
      shown.forEach((vn, i) => {
        const x = leftX + (i / N) * leftW;
        const y = midY - vn * halfH * 0.88;
        i ? wctx.lineTo(x, y) : wctx.moveTo(x, y);
      });
      wctx.stroke();

      const attack = Math.max(0.005, Number(draftTone.attack));
      const decay = Number(draftTone.decay);
      const pluckSpike = (fxd.pluck / 100) * 0.45;
      const T = 5;
      const env = t => {
        const bodyEnv = t < attack ? t / attack
                      : t < attack + decay ? Math.pow(0.0001, (t - attack) / decay)
                      : 0;
        const transient = (pluckSpike > 0 && t < 0.09) ? pluckSpike * (1 - t / 0.09) : 0;
        return Math.min(1.15, bodyEnv + transient);
      };
      const M = 260;
      wctx.strokeStyle = '#334155';
      wctx.lineWidth = 1;
      wctx.beginPath(); wctx.moveTo(rightX, midY); wctx.lineTo(rightX + rightW, midY); wctx.stroke();

      wctx.beginPath();
      for (let i = 0; i <= M; i++) {
        const x = rightX + (i / M) * rightW;
        const y = midY - env((i / M) * T) * halfH * 0.88;
        i ? wctx.lineTo(x, y) : wctx.moveTo(x, y);
      }
      for (let i = M; i >= 0; i--) {
        wctx.lineTo(rightX + (i / M) * rightW, midY + env((i / M) * T) * halfH * 0.88);
      }
      wctx.closePath();
      wctx.globalAlpha = 0.25;
      wctx.fillStyle = '#38bdf8';
      wctx.fill();
      wctx.globalAlpha = 1;
      wctx.strokeStyle = '#38bdf8';
      wctx.lineWidth = 2;
      wctx.stroke();
    }

    Object.values(sSliders).forEach(s => {
      s.addEventListener('input', () => {
        readDraftFromSliders('Custom Tone');
        updateShaperLabels();
        showWave();
        changed();
      });
      s.addEventListener('pointerdown', () => {
        waveHolding = true;
        showWave();
      });
    });

    ['pointerup', 'pointercancel'].forEach(ev => {
      listen(window, ev, () => {
        if (waveHolding) {
          waveHolding = false;
          showWave();
        }
      });
    });

    // Distortion type + mode pills
    function syncDriveTypePills() {
      const fxs = fxOf(draftTone);
      root.querySelectorAll('[data-drive-type]').forEach(b => {
        b.classList.toggle('active', b.dataset.driveType === fxs.type);
      });
      root.querySelectorAll('[data-drive-mode]').forEach(b => {
        b.classList.toggle('active', b.dataset.driveMode === fxs.mode);
      });
    }
    function fxTailLabels() {
      Object.keys(FX_TAIL).forEach(k => {
        $(FX_TAIL[k] + '-val').textContent = fxTailLabel(k, sSliders[k].value);
      });
    }
    function fxTailRead() {
      const o = {};
      Object.keys(FX_TAIL).forEach(k => { o[k] = Number(sSliders[k].value); });
      return o;
    }
    function fxTailFields(fxs) {
      const o = {};
      Object.keys(FX_TAIL).forEach(k => { o[k] = fxs[k]; });
      return o;
    }
    function previewDraftNote() {
      playFrequencyWithTone(midiToFreq(12 * (shaperOctave + 1)), draftTone, 0.85, undefined, busName);
    }
    root.querySelectorAll('[data-drive-type]').forEach(btn => {
      btn.addEventListener('click', () => {
        draftTone = { ...draftTone, driveType: btn.dataset.driveType, name: 'Custom Tone' };
        syncDriveTypePills();
        showWave();
        previewDraftNote();
      });
    });
    root.querySelectorAll('[data-drive-mode]').forEach(btn => {
      btn.addEventListener('click', () => {
        draftTone = { ...draftTone, driveMode: btn.dataset.driveMode, name: 'Custom Tone' };
        syncDriveTypePills();
        previewDraftNote();
      });
    });


    // ---- test keyboard + controls --------------------------------------------------
    // Every key / gamepad binding lives in SynthControls (editable in the Controls panel and remembered
    // between visits). Defaults: left-hand keys laid out by scale degree  (A W E F = C E G B  /  Z S D V = D F A C').
    const shaperKeysBox = $('shaper-keys');
    const SHAPER_KEY_NAMES = [...SHAPER_NOTE_NAMES, "C'"];
    const DEFAULT_KB  = ['KeyA', 'KeyQ', 'KeyZ', 'Digit2', 'KeyW', 'KeyS', 'Digit3', 'KeyE', 'KeyR', 'KeyD', 'KeyT', 'KeyF', 'KeyV'];
    const DEFAULT_PAD = ['b0',   'b6',   'b1',   'b7',     'b2',   'b3',   'b8',     'b12',  'b9',   'b13',  'b10',  'b14',  'b15'];
    const controlActions = SHAPER_KEY_NAMES.map((name, i) => ({ id: 'n' + i, label: name, group: 'Test keys (notes)', kb: DEFAULT_KB[i], pad: DEFAULT_PAD[i] }));
    controlActions.push({ id: 'octDown', label: 'Octave down', group: 'Octave', kb: 'KeyX', pad: 'b4' });
    controlActions.push({ id: 'octUp',   label: 'Octave up',   group: 'Octave', kb: 'KeyC', pad: 'b5' });

    const shaperKeyEls = [];
    function triggerShaperKey(idx) {
      const midi = 12 * (shaperOctave + 1) + idx;
      playFrequencyWithTone(midiToFreq(midi), draftTone, 0.85, undefined, busName);
    }
    SHAPER_KEY_NAMES.forEach((name, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 's-key' + (name.includes('#') ? ' sharp' : '');
      const bindSpan = document.createElement('span');
      bindSpan.className = 's-bind';
      const padSpan = document.createElement('span');
      padSpan.className = 's-pad';
      const label = document.createElement('span');
      label.textContent = name;
      btn.append(bindSpan, padSpan, label);
      btn.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        triggerShaperKey(idx);
        btn.classList.add('down');
        setTimeout(() => btn.classList.remove('down'), 150);
      });
      shaperKeysBox.appendChild(btn);
      shaperKeyEls.push(btn);
    });

    const shaperOctLabel = $('shaper-oct-label');
    function setShaperOctave(oct) {
      shaperOctave = Math.min(7, Math.max(1, oct));
      shaperOctLabel.textContent = 'Octave ' + shaperOctave;
    }
    $('shaper-oct-down').addEventListener('click', () => setShaperOctave(shaperOctave - 1));
    $('shaper-oct-up').addEventListener('click', () => setShaperOctave(shaperOctave + 1));

    const shaperHeldOut = $('shaper-held');
    function showShaperHeld() {
      shaperHeldOut.textContent = 'keys down: ' + ctl.downIds().filter(id => id[0] === 'n').length;
    }

    const ctl = SynthControls.create({
      id: 'sineShaper',
      actions: controlActions,
      isActive,
      onDown(id) {
        if (id === 'octDown') setShaperOctave(shaperOctave - 1);
        else if (id === 'octUp') setShaperOctave(shaperOctave + 1);
        else {
          const idx = +id.slice(1);
          triggerShaperKey(idx);
          shaperKeyEls[idx].classList.add('down');
          showShaperHeld();
        }
      },
      onUp(id) {
        if (id[0] !== 'n') return;
        shaperKeyEls[+id.slice(1)].classList.remove('down');
        showShaperHeld();
      }
    });
    function refreshKeyLabels() {
      const learning = ctl.isLearning();
      shaperKeyEls.forEach((btn, idx) => {
        const kb = ctl.label('n' + idx, 'kb');
        btn.querySelector('.s-bind').textContent = kb ? '(' + kb + ')' : '';
        btn.querySelector('.s-pad').textContent = ctl.label('n' + idx, 'pad');
        btn.classList.toggle('learning', !!(learning && learning.id === 'n' + idx));
      });
      $('shaper-oct-down').classList.toggle('learning', !!(learning && learning.id === 'octDown'));
      $('shaper-oct-up').classList.toggle('learning', !!(learning && learning.id === 'octUp'));
    }
    ctl.onChange(refreshKeyLabels);
    refreshKeyLabels();
    ctl.start();
    cleanups.push(() => ctl.destroy());

    // Controls panel: shown inside the editor, under the pinned keyboard, so the keys stay in view while you bind
    const mainBody = $('ss-main-body');
    let controlsEditor = null;
    function setControlsView(on) {
      if (on && !controlsEditor) controlsEditor = ctl.mountEditor($('ss-controls-body'));
      if (on) controlsEditor.refresh();
      mainBody.classList.toggle('ss-controls-mode', on);
      mainBody.scrollTop = 0;
      if (on) ctl.wake(); else ctl.cancelLearn();
    }
    $('ss-controls-btn').addEventListener('click', () => setControlsView(!mainBody.classList.contains('ss-controls-mode')));
    $('close-controls-btn').addEventListener('click', () => setControlsView(false));


    // Shaper presets
    root.querySelectorAll('[data-shaper-preset]').forEach(btn => {
      btn.addEventListener('click', () => {
        const key = btn.dataset.shaperPreset;
        const preset = TONE_PRESETS[key];
        loadToneIntoShaper(preset);
        showWave();
        changed();
      });
    });

    const SLIDER_DESCRIPTIONS = {
      's-attack': 'Controls how quickly each note or chord swells from silence up to its peak volume. Short values feel snappy and plucked; longer values swell softly like a pad or bowed wind.',
      's-decay': 'Sets how long a plucked note or overtone tail fades out after reaching peak level. For sustained held notes, this also sets how long a note rings out after you lift your finger.',
      's-harmonics': 'Adds whole-number sine overtones (2x, 3x, 4x... up to 12x) above the fundamental pitch, moving from a pure sine wave toward warmer, richer, or brighter harmonic textures.',
      's-shimmer': 'Blends inharmonic bell-like partials and a subtle micro-detuned layer for metallic sparkle, air, and chime character.',
      's-pluck': 'Adds a brief, pitch-tracked attack transient right at the start of a note or chord so string plucks and strikes cut cleanly through a mix.',
      's-drive': 'Increases input gain into the selected distortion curve for extra grit, saturation, or harmonic crunch while automatically compensating output level.',
      's-mix': 'Crossfades between the clean signal (0%) and the distorted signal (100%), letting you layer grit underneath a clear core tone.',
      's-cut': 'Shapes brightness with a low-pass filter—lower values roll off high frequencies for a darker, rounder tone; higher values keep the top end open.',
      's-chorus': 'Blends two subtly modulated short delays to thicken single voices and chords with gentle stereo width and movement.',
      's-trem': 'Modulates overall volume up and down rhythmically using a low-frequency oscillator.',
      's-trem-rate': 'Sets the speed of the tremolo pulse, from slow, lazy swells (0.5 Hz) up to fast flutter (9 Hz).',
      's-detune': 'Adds a second fundamental oscillator detuned up to +50 cents for natural chorus beating and wider harmonic thickness.',
      's-spread': 'Pans notes across the stereo field based on pitch relative to middle C, giving chords and arpeggios more room from left to right.',
      's-echo': 'Sets the wet level of the tempo-free feedback delay echo.',
      's-echo-time': 'Adjusts the delay gap between echo repeats from tight slapback (60 ms) up to spacious echoes (840 ms).',
      's-echo-fb': 'Controls how many times echoes repeat and circulate before fading out.',
      's-reverb': 'Blends in algorithmic room reflections to place your sound in a natural space.',
      's-reverb-size': 'Adjusts the decay length of the reverb tail from a small room (0.5 s) to a large hall (4.0 s).'
    };
    const sliderHelpModal = $('ss-help');
    const sliderHelpTitle = $('slider-help-title');
    const sliderHelpText = $('slider-help-text');
    const closeSliderHelpBtn = $('close-slider-help-btn');

    function openSliderHelp(sliderId, titleText) {
      sliderHelpTitle.textContent = titleText || 'Slider Info';
      sliderHelpText.textContent = SLIDER_DESCRIPTIONS[sliderId] || 'Adjusts this parameter of the active tone.';
      sliderHelpModal.classList.add('open');
    }

    function closeSliderHelp() {
      sliderHelpModal.classList.remove('open');
    }

    closeSliderHelpBtn.addEventListener('click', closeSliderHelp);

    root.querySelectorAll('.s-slider-row').forEach(row => {
      const input = row.querySelector('input[type="range"]');
      const head = row.querySelector('.s-slider-head');
      const label = head ? head.querySelector('label') : null;
      if (!input || !head || !label) return;

      const wrap = document.createElement('span');
      wrap.className = 's-label-wrap';
      label.parentNode.insertBefore(wrap, label);
      wrap.appendChild(label);

      const qBtn = document.createElement('button');
      qBtn.type = 'button';
      qBtn.className = 's-help-btn';
      qBtn.textContent = '?';
      const labelText = label.textContent.trim();
      qBtn.setAttribute('aria-label', `About ${labelText}`);
      wrap.appendChild(qBtn);

      let activePointerId = null;
      let armed = false;

      function isInsideBtn(clientX, clientY) {
        const rect = qBtn.getBoundingClientRect();
        return clientX >= rect.left && clientX <= rect.right && clientY >= rect.top && clientY <= rect.bottom;
      }

      function disarm() {
        armed = false;
        qBtn.classList.remove('armed');
      }

      qBtn.addEventListener('pointerdown', (e) => {
        if (sliderHelpModal.classList.contains('open')) return;
        e.preventDefault();
        e.stopPropagation();
        activePointerId = e.pointerId;
        armed = true;
        qBtn.classList.add('armed');
        try { qBtn.setPointerCapture(e.pointerId); } catch (_) {}
      });

      qBtn.addEventListener('pointermove', (e) => {
        if (e.pointerId !== activePointerId || !armed) return;
        if (!isInsideBtn(e.clientX, e.clientY)) {
          disarm();
        }
      });

      qBtn.addEventListener('pointerup', (e) => {
        if (e.pointerId !== activePointerId) return;
        const shouldOpen = armed && isInsideBtn(e.clientX, e.clientY);
        activePointerId = null;
        disarm();
        try { qBtn.releasePointerCapture(e.pointerId); } catch (_) {}
        if (shouldOpen) {
          openSliderHelp(input.id, labelText);
        }
      });

      qBtn.addEventListener('pointercancel', (e) => {
        if (e.pointerId !== activePointerId) return;
        activePointerId = null;
        disarm();
      });

      qBtn.addEventListener('keydown', (e) => {
        if (sliderHelpModal.classList.contains('open')) return;
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          openSliderHelp(input.id, labelText);
        }
      });
    });

    // ---- patch export / import ----
    const patchMsg = $('ss-patch-msg');
    const say = (m) => { patchMsg.textContent = m; setTimeout(() => { patchMsg.textContent = ''; }, 2500); };
    $('ss-copy-patch').addEventListener('click', async () => {
      const text = Synth.exportPatch(draftTone);
      try { await navigator.clipboard.writeText(text); say('Copied'); }
      catch (_) { window.prompt('Copy this patch:', text); }
    });
    $('ss-paste-patch').addEventListener('click', async () => {
      let text = '';
      try { text = await navigator.clipboard.readText(); } catch (_) {}
      if (!text) text = window.prompt('Paste a patch (JSON):') || '';
      if (!text) return;
      try {
        loadToneIntoShaper(Synth.importPatch(text));
        draftTone = { ...draftTone, name: 'Custom Tone' };
        showWave(); changed(); say('Loaded');
      } catch (_) { say('Not a valid patch'); }
    });

    // ---- apply / close ----
    $('apply-shaper-btn').addEventListener('click', () => hooks.apply({ ...draftTone }, matchPreset(draftTone)));
    $('close-shaper-btn').addEventListener('click', () => hooks.close());

    loadToneIntoShaper(draftTone);

    return {
      getTone: () => ({ ...draftTone }),
      setTone: (t) => { loadToneIntoShaper(t); showWave(); },
      setLabel: (txt) => { $('shaper-target-label').textContent = txt ? '\u2014 editing ' + txt : ''; },
      setBus: (b) => { busName = b || 'preview'; },
      showWave,
      releaseKeys: () => { setControlsView(false); ctl.releaseAll(); showShaperHeld(); shaperKeyEls.forEach(b => b.classList.remove('down')); },
      wake: () => ctl.wake(),
      destroy: () => { cleanups.forEach(fn => fn()); }
    };
  }

  let modal = null;   // { wrap, root, ed, opts }

  const SynthShaper = {
    open(opts) {
      opts = opts || {};
      injectCss();
      if (!modal) {
        const wrap = document.createElement('div');
        wrap.className = 'ss-backdrop';
        wrap.setAttribute('role', 'dialog'); wrap.setAttribute('aria-modal', 'true'); wrap.setAttribute('aria-label', 'Sine Shaper');
        const root = document.createElement('div');
        root.className = 'ss-root';
        root.innerHTML = TEMPLATE;
        wrap.appendChild(root);
        document.body.appendChild(wrap);
        modal = { wrap, root, opts: {} };
        modal.ed = createEditor(root, { tone: opts.tone, bus: opts.bus, onChange: (t) => modal.opts.onChange && modal.opts.onChange(t) }, {
          isActive: () => wrap.classList.contains('open'),
          apply: (tone, key) => { const o = modal.opts; SynthShaper.close(true); if (o.onApply) o.onApply(tone, key); if (o.onClose) o.onClose(); },
          close: () => { const o = modal.opts; SynthShaper.close(true); if (o.onClose) o.onClose(); }
        });
        wrap.addEventListener('click', (e) => { if (e.target === wrap) modal.ed && (() => { const o = modal.opts; SynthShaper.close(true); if (o.onClose) o.onClose(); })(); });
      }
      modal.opts = opts;
      modal.ed.setBus(opts.bus);
      modal.ed.setTone(opts.tone || TONE_PRESETS.harp);
      modal.ed.setLabel(opts.label || '');
      modal.wrap.classList.add('open');
      modal.ed.wake();
      setTimeout(modal.ed.showWave, 40);
    },
    close(silent) {
      if (!modal) return;
      modal.wrap.classList.remove('open');
      modal.ed.releaseKeys();
    },
    isOpen() { return !!(modal && modal.wrap.classList.contains('open')); },

    mount(el, opts) {
      opts = opts || {};
      injectCss();
      const root = document.createElement('div');
      root.className = 'ss-root ss-inline';
      root.innerHTML = TEMPLATE;
      el.appendChild(root);
      if (opts.hideClose !== false) root.querySelector('#close-shaper-btn').style.display = 'none';
      root.querySelector('#apply-shaper-btn').textContent = opts.applyLabel || 'Use Tone';
      const ed = createEditor(root, opts, {
        isActive: () => opts.keys !== false && document.body.contains(root) && !SynthShaper.isOpen(),
        apply: (tone, key) => { if (opts.onApply) opts.onApply(tone, key); },
        close: () => { if (opts.onClose) opts.onClose(); }
      });
      return {
        getTone: ed.getTone, setTone: ed.setTone,
        destroy() { ed.destroy(); root.remove(); }
      };
    }
  };

  global.SynthShaper = SynthShaper;
})(window);
