/*!
 * synth-engine.js  -  additive "Sine Shaper" synth engine (Web Audio, no dependencies)
 *
 * Drop-in: <script src="synth-engine.js"></script>   ->   window.Synth
 *
 *   Synth.noteOn(midiOrFreq, tone, {velocity, when, bus})   one plucked note (rings out for tone.decay)
 *   Synth.hold(midi, tone, {velocity, sustain, bus})        a held note; returns a voice
 *   Synth.release(voice)                                    let a held note ring out
 *   Synth.presets                                           named tones (harp, piano, crunch, dream ...)
 *   Synth.exportPatch(tone) / Synth.importPatch(json)       tone <-> JSON text
 *   Synth.ensure()                                          create/resume the AudioContext (call from a click/key)
 *   Synth.ctx / Synth.master                                AudioContext and master gain (null until ensure())
 *
 * A "tone" is a plain object, e.g. {attack, decay, harmonics, shimmer, drive, driveType, driveMode, mix, cut,
 * pluck, detune, spread, chorus, trem, tremRate, echo, echoTime, echoFb, reverb, reverbSize}. Missing fields default.
 * "bus" is any name you like: every bus gets its own effects chain (drive/tone/chorus/tremolo/echo/reverb).
 */
(function (global) {
  'use strict';

  function midiToFreq(midi) {
    return 440 * Math.pow(2, (midi - 69) / 12);
  }

    const TONE_PRESETS = {
      harp:  { name: 'Warm Harp', attack: 0.015, decay: 1.6, harmonics: 3, shimmer: 8  },
      sine:  { name: 'Pure Sine', attack: 0.01,  decay: 1.0, harmonics: 1, shimmer: 0  },
      flute: { name: 'Flute',     attack: 0.10,  decay: 0.8, harmonics: 2, shimmer: 0,  trem: 15, tremRate: 70, reverb: 15, reverbSize: 30 },   // slow breathy swell, short, soft vibrato
      piano: { name: 'Piano',     attack: 0.005, decay: 1.8, harmonics: 8, shimmer: 10 },
      bell:  { name: 'Glass Bell',attack: 0.005, decay: 3.5, harmonics: 2, shimmer: 80 },
      // drive / driveType / driveMode / mix (Blend) / cut (Tone) are optional: a preset without them is clean
      crunch: { name: 'Crunch',     attack: 0.005, decay: 1.4, harmonics: 6, shimmer: 0,  drive: 30, driveType: 'soft', driveMode: 'note', mix: 100, cut: 75 },
      heavy:  { name: 'Heavy Dist', attack: 0.005, decay: 2.6, harmonics: 10, shimmer: 0, drive: 70, driveType: 'hard', driveMode: 'note', mix: 100, cut: 80 },   // tight, bright, edgy
      fuzz:   { name: 'Fuzz',       attack: 0.015, decay: 1.4, harmonics: 3, shimmer: 0,  drive: 90, driveType: 'fuzz', driveMode: 'note', mix: 100, cut: 28 },   // dark, woolly, lopsided
      fold:   { name: 'Wavefold',   attack: 0.005, decay: 1.8, harmonics: 2, shimmer: 12, drive: 55, driveType: 'fold', driveMode: 'note', mix: 100, cut: 70 },
      // Movement / Space knobs: chorus, trem, tremRate, echo, echoTime, echoFb, reverb, reverbSize (0-100)
      dream:  { name: 'Dream Pad',  attack: 0.12,  decay: 2.6, harmonics: 4, shimmer: 6,  chorus: 60, reverb: 55, reverbSize: 65 },
      echo:   { name: 'Echo Pluck', attack: 0.008, decay: 1.3, harmonics: 4, shimmer: 5,  echo: 40, echoTime: 40, echoFb: 45, reverb: 15, reverbSize: 35 },
      wobble: { name: 'Wobble Keys',attack: 0.01,  decay: 1.6, harmonics: 5, shimmer: 8,  trem: 60, tremRate: 45, chorus: 25 }
    };

    let audioCtx = null;
    let masterGain = null;
    let pluckNoiseBuf = null;

    function ensureAudio() {
      if (!audioCtx) {
        audioCtx = new (window.AudioContext || window.webkitAudioContext)();
        const nLen = Math.floor(audioCtx.sampleRate * 0.035);
        pluckNoiseBuf = audioCtx.createBuffer(1, nLen, audioCtx.sampleRate);
        const nd = pluckNoiseBuf.getChannelData(0);
        for (let i = 0; i < nLen; i++) nd[i] = (Math.random() * 2 - 1) * (1 - i / nLen);
        masterGain = audioCtx.createGain();
        masterGain.gain.value = 0.32;
        // Safety limiter: invisible at normal levels (below 0.7), but when several loud notes stack up it rounds
        // the peaks off smoothly instead of letting them hard-clip, which sounds like crackle.
        const limiter = audioCtx.createWaveShaper();
        const limN = 2049, limCurve = new Float32Array(limN);
        for (let i = 0; i < limN; i++) {
          const x = (i / (limN - 1)) * 2 - 1, a = Math.abs(x);
          limCurve[i] = Math.sign(x) * (a <= 0.7 ? a : 0.7 + 0.27 * Math.tanh((a - 0.7) / 0.27));
        }
        limiter.curve = limCurve;
        masterGain.connect(limiter);
        limiter.connect(audioCtx.destination);
      }
      if (audioCtx.state === 'suspended') {
        audioCtx.resume();
      }
      return audioCtx;
    }

    function buildPartialsFromTone(toneObj) {
      const harmonics = Math.max(1, Math.round(Number(toneObj.harmonics)));
      const shimmer = Math.max(0, Math.min(1, Number(toneObj.shimmer) / 100));
      const partials = [];

      for (let n = 1; n <= harmonics; n++) {
        partials.push([n, 1 / n]);
      }

      [2.76, 5.40, 8.93].forEach((ratio, i) => {
        if (shimmer > 0) partials.push([ratio, shimmer * 0.6 / (i + 1)]);
      });

      if (shimmer > 0) {
        partials.push([1.004, shimmer * 0.5]);
      }

      return partials;
    }

        // ---------------------------------------------------------
    // FX BUSES: each tone (notes / chords) gets a small effects chain that its voices plug into
    // instead of going straight to the master:
    //   [drive stage] -> low cut -> DC block -> 2x low-pass (Tone) -> level match -> master
    // The drive stage (pre-gain -> wave shaper, blended with the clean signal) can sit in two places:
    //   "Each note": every note gets its own stage BEFORE the notes are added together. Notes can't smear
    //                into each other, so chords keep their harmony.
    //   "Whole mix": one stage for everything. Thicker and crunchier, but the notes intermodulate,
    //                which turns chords into clangy industrial noise at high Drive.
    // After the Tone filter the signal runs through Movement and Space (all optional, all zero = bypassed):
    //   chorus -> tremolo -> [dry + echo + reverb] -> master
    // Drive 0, Tone 100 and every effect at 0 are (almost) exactly the old dry path, so old presets are unchanged.
    // ---------------------------------------------------------
    const FX_TYPES = ['soft', 'hard', 'fuzz', 'fold'];
    const FX_LABELS = { soft: 'Overdrive', hard: 'Distortion', fuzz: 'Fuzz', fold: 'Fold' };
    const FX_CURVE_N = 1025;   // curve resolution (odd, so the centre point is exactly 0)
    const FX_REF_LEVEL = 0.4;  // typical signal level, used to keep loudness steady as Drive rises
    const fxBuses = {};
    // Movement + Space knobs: tone field -> slider id (a tone without them just has them at their defaults)
    const FX_TAIL = {
      pluck: 's-pluck', detune: 's-detune', spread: 's-spread',
      chorus: 's-chorus', trem: 's-trem', tremRate: 's-trem-rate',
      echo: 's-echo', echoTime: 's-echo-time', echoFb: 's-echo-fb',
      reverb: 's-reverb', reverbSize: 's-reverb-size'
    };
    const FX_TAIL_DEFAULT = {
      pluck: 0, detune: 0, spread: 0,
      chorus: 0, trem: 0, tremRate: 40, echo: 0, echoTime: 35, echoFb: 35, reverb: 0, reverbSize: 50
    };
    function fxTailLabel(key, v) {
      v = Number(v);
      if (key === 'detune') return v + ' ct';
      if (key === 'echoTime') return Math.round(60 * Math.pow(14, v / 100)) + ' ms';
      if (key === 'tremRate') return (0.5 * Math.pow(18, v / 100)).toFixed(1) + ' Hz';
      if (key === 'reverbSize') return (0.5 * Math.pow(8, v / 100)).toFixed(1) + ' s';
      return v + '%';
    }
    const fxProfileCache = {};

    function fxOf(tone) {
      const t = tone || {};
      const num = (v, dflt, lo, hi) => {
        const n = (v === undefined || v === null || v === '') ? dflt : Number(v);
        return Math.max(lo, Math.min(hi, isNaN(n) ? dflt : n));
      };
      const fx = {
        drive: num(t.drive, 0, 0, 100),
        type: FX_TYPES.includes(t.driveType) ? t.driveType : 'soft',
        cut: num(t.cut, 100, 0, 100),
        mix: num(t.mix, 100, 0, 100),                       // blend: 0 = clean only, 100 = distorted only
        mode: t.driveMode === 'mix' ? 'mix' : 'note',       // where the drive stage sits (see above)
        harm: Math.round(num(t.harmonics, 3, 1, 12))        // only used to estimate how much the Tone filter takes off
      };
      Object.keys(FX_TAIL_DEFAULT).forEach(k => { fx[k] = num(t[k], FX_TAIL_DEFAULT[k], 0, 100); });
      return fx;
    }

    // The four distortion shapes, defined over -1..1
    function fxShape(type, x) {
      switch (type) {
        case 'hard': return Math.max(-1, Math.min(1, x * 2.2));                       // flat-topped clip
        case 'fuzz': return x >= 0 ? Math.tanh(6 * x) : 0.75 * Math.tanh(3 * x) / Math.tanh(3); // lopsided: gritty even harmonics
        case 'fold': return Math.sin(x * 1.5 * Math.PI);                              // wave folder: loud peaks fold back down
        default:     return Math.tanh(3 * x) / Math.tanh(3);                          // smooth tube-style saturation
      }
    }

    function fxLookup(curve, x) {
      x = Math.max(-1, Math.min(1, x));
      const p = (x + 1) / 2 * (FX_CURVE_N - 1);
      const i = Math.floor(p);
      if (i >= FX_CURVE_N - 1) return curve[FX_CURVE_N - 1];
      const f = p - i;
      return curve[i] * (1 - f) + curve[i + 1] * f;
    }

    // Everything the audio chain and the wave preview need for one type + drive amount (cached)
    function fxProfile(fx) {
      const key = fx.type + '|' + fx.drive;
      if (fxProfileCache[key]) return fxProfileCache[key];
      const d = fx.drive / 100;
      const pre = fx.type === 'fold' ? 1 + 2.5 * d
                : fx.type === 'fuzz' ? 1 + 12 * Math.pow(d, 1.6)
                : 1 + 9 * Math.pow(d, 1.6);
      const curve = new Float32Array(FX_CURVE_N);
      for (let i = 0; i < FX_CURVE_N; i++) curve[i] = fxShape(fx.type, (i / (FX_CURVE_N - 1)) * 2 - 1);
      // Loudness match: run a reference sine through and turn the output down by however much louder it got
      const M = 256;
      let sum = 0;
      for (let i = 0; i < M; i++) {
        const y = fxLookup(curve, FX_REF_LEVEL * pre * Math.sin(2 * Math.PI * i / M));
        sum += y * y;
      }
      const rmsOut = Math.sqrt(sum / M) || 1;
      const trim = Math.max(0.1, Math.min(1.5, (FX_REF_LEVEL / Math.SQRT2) / rmsOut));
      return (fxProfileCache[key] = { pre, curve, trim });
    }

    function fxCutHz(cut) {   // Tone knob 0..100 -> 800 Hz .. 16 kHz (exponential)
      return 800 * Math.pow(20, cut / 100);
    }

    // The Tone filter takes away volume as well as brightness. Estimate how much it removes from a typical
    // note (a stack of harmonics, tried at four pitches) and give that back, so the slider changes the
    // colour of the sound and not just how loud it is.
    function fxFilterMakeup(fx) {
      const hz = fxCutHz(fx.cut);
      const N = fx.drive > 0 ? 16 : fx.harm;     // distorted notes are rich in harmonics
      const pitches = [160, 320, 640, 1280];
      let logSum = 0;
      pitches.forEach(f0 => {
        let before = 0, after = 0;
        for (let n = 1; n <= N; n++) {
          const a = 1 / n;
          const r = 1 / (1 + Math.pow(f0 * n / hz, 4));   // power response of one 2nd-order low-pass
          before += a * a;
          after += a * a * r * r;                         // two of them in a row
        }
        logSum += Math.log(Math.sqrt(before / Math.max(after, 1e-9)));
      });
      return Math.max(1, Math.min(4, Math.exp(logSum / pitches.length)));
    }

    // "Each note" mode: the Tone filter FOLLOWS THE NOTE'S PITCH (cutoff = pitch x K), so dark is always dark
    // relative to that note and low and high notes keep a steady volume and character.
    function fxTrackK(cut) { return 1.8 * Math.pow(30, cut / 100); }      // 1.8x the pitch (dull) .. ~54x (open)

    function fxTrackedMakeup(fx) {   // gives back the energy the filter removed; independent of pitch
      const K = fxTrackK(fx.cut);
      const N = fx.drive > 0 ? 16 : fx.harm;
      let before = 0, after = 0;
      for (let n = 1; n <= N; n++) {
        const a = 1 / n;
        const r = 1 / (1 + Math.pow(n / K, 4));
        before += a * a;
        after += a * a * r * r;
      }
      return Math.max(1, Math.min(4, Math.sqrt(before / Math.max(after, 1e-9))));
    }

    // Drive stage: input -> pre-gain -> shaper -> wet gain -> dest, plus input -> dry gain -> dest
    function buildDriveStage(ctx, dest, track) {
      const vin = ctx.createGain();
      const pre = ctx.createGain();
      const shaper = ctx.createWaveShaper();
      const wet = ctx.createGain();
      const dry = ctx.createGain();
      let out = dest;
      if (track) {   // per-note Tone filter: makeup gain -> 2x low-pass -> dest
        const join = ctx.createGain();
        join.gain.value = track.makeup;
        const lp1 = ctx.createBiquadFilter();
        const lp2 = ctx.createBiquadFilter();
        [lp1, lp2].forEach(f => { f.type = 'lowpass'; f.frequency.value = track.hz; f.Q.value = -3.01; });
        join.connect(lp1); lp1.connect(lp2); lp2.connect(dest);
        out = join;
      }
      vin.connect(pre); pre.connect(shaper); shaper.connect(wet); wet.connect(out);
      vin.connect(dry); dry.connect(out);
      return { vin, pre, shaper, wet, dry };
    }

    // fx = null (or drive 0) means "bypass": straight through
    function setDriveStage(st, fx, oversample, smooth) {
      const t = audioCtx.currentTime;
      const set = (param, v) => { if (smooth) param.setTargetAtTime(v, t, 0.02); else param.value = v; };
      if (fx && fx.drive > 0) {
        const prof = fxProfile(fx);
        const m = fx.mix / 100;
        st.shaper.curve = prof.curve;
        st.shaper.oversample = oversample;
        set(st.pre.gain, prof.pre);
        set(st.wet.gain, prof.trim * m);
        set(st.dry.gain, 1 - m);
      } else {
        st.shaper.curve = null;          // no curve = signal passes straight through
        st.shaper.oversample = 'none';
        set(st.pre.gain, 1);
        set(st.wet.gain, 1);
        set(st.dry.gain, 0);
      }
    }

    // Reverb room: generated noise that fades out (-60 dB at the end) and gets darker as it goes, like a real space
    const fxIRCache = {};
    function fxReverbSecs(size) { return 0.5 * Math.pow(8, size / 100); }   // 0.5 s .. 4 s
    function fxImpulse(ctx, secs) {
      const key = secs.toFixed(2);
      if (fxIRCache[key]) return fxIRCache[key];
      const len = Math.max(64, Math.floor(ctx.sampleRate * secs));
      const buf = ctx.createBuffer(2, len, ctx.sampleRate);
      const fade = Math.min(len, Math.floor(ctx.sampleRate * 0.004));   // 4 ms fade-in so it never clicks
      for (let c = 0; c < 2; c++) {
        const d = buf.getChannelData(c);
        let lp = 0;
        for (let i = 0; i < len; i++) {
          const t = i / len;
          lp += ((Math.random() * 2 - 1) - lp) * (0.9 - 0.78 * t);
          d[i] = lp * Math.exp(-6.9 * t) * (i < fade ? i / fade : 1);
        }
      }
      return (fxIRCache[key] = buf);
    }

    // Movement + Space: chorus -> tremolo -> dry + echo + reverb -> dest. Everything starts silent / bypassed.
    function buildFxTail(ctx, input, dest) {
      const gain = (v) => { const n = ctx.createGain(); n.gain.value = v; return n; };
      const lfo = (hz) => { const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = hz; o.start(); return o; };

      // chorus: two short delays, each slowly wobbled by its own LFO, blended under the dry signal
      const chOut = gain(1);
      input.connect(chOut);
      const chorusWets = [[0.017, 0.55, 0.0028], [0.025, 0.73, 0.0033]].map(([base, hz, depth]) => {
        const d = ctx.createDelay(0.05);
        d.delayTime.value = base;
        const wet = gain(0);
        const o = lfo(hz);
        const og = gain(depth);
        input.connect(d); d.connect(wet); wet.connect(chOut);
        o.connect(og); og.connect(d.delayTime);
        return wet;
      });

      // tremolo: an LFO swings the volume between (1 - depth) and 1
      const trem = gain(1);
      const tremLfo = lfo(2);
      const tremDepth = gain(0);
      chOut.connect(trem);
      tremLfo.connect(tremDepth); tremDepth.connect(trem.gain);
      trem.connect(dest);                                  // the dry signal

      // echo: delay with a darkening feedback loop
      const echoDelay = ctx.createDelay(1.5);
      echoDelay.delayTime.value = 0.25;
      const echoFb = gain(0);
      const echoDamp = ctx.createBiquadFilter();
      echoDamp.type = 'lowpass'; echoDamp.frequency.value = 3500; echoDamp.Q.value = -3.01;
      const echoWet = gain(0);
      trem.connect(echoDelay); echoDelay.connect(echoDamp);
      echoDamp.connect(echoFb); echoFb.connect(echoDelay);
      echoDamp.connect(echoWet); echoWet.connect(dest);

      // reverb: only plugged in while Reverb > 0, so it costs nothing when it is off
      const revSend = gain(1);
      const conv = ctx.createConvolver();
      const revWet = gain(0);
      trem.connect(revSend);
      conv.connect(revWet); revWet.connect(dest);

      return { chorusWets, trem, tremLfo, tremDepth, echoDelay, echoFb, echoWet, revSend, conv, revWet, secs: null, revLinked: false };
    }

    function applyFxTail(tl, fx, set) {
      const amt = fx.chorus / 100;
      tl.chorusWets.forEach(w => set(w.gain, 0.7 * amt));
      const td = fx.trem / 100;
      set(tl.trem.gain, 1 - td * 0.5);
      set(tl.tremDepth.gain, td * 0.5);
      set(tl.tremLfo.frequency, 0.5 * Math.pow(18, fx.tremRate / 100));
      set(tl.echoDelay.delayTime, 0.06 * Math.pow(14, fx.echoTime / 100));
      set(tl.echoFb.gain, fx.echoFb / 100 * 0.85);
      set(tl.echoWet.gain, fx.echo / 100 * 0.8);
      if (fx.reverb > 0) {
        const secs = fxReverbSecs(fx.reverbSize);
        if (tl.secs !== secs) { tl.conv.buffer = fxImpulse(audioCtx, secs); tl.secs = secs; }
        if (!tl.revLinked) { tl.revSend.connect(tl.conv); tl.revLinked = true; }
        set(tl.revWet.gain, fx.reverb / 100);
      } else {
        set(tl.revWet.gain, 0);
        if (tl.revLinked) { try { tl.revSend.disconnect(tl.conv); } catch (_) {} tl.revLinked = false; }
      }
    }

    function buildFxBus(ctx) {
      const mk = (type, freq, q) => {
        const f = ctx.createBiquadFilter();
        f.type = type; f.frequency.value = freq; f.Q.value = q;
        return f;
      };
      const hp = mk('highpass', 10, -3.01);      // tightens the low end (when driven)
      const dc = mk('highpass', 20, -3.01);      // removes any DC offset the lopsided shapes create
      const lp1 = mk('lowpass', 16000, -3.01);
      const lp2 = mk('lowpass', 16000, -3.01);   // two in a row = steeper roll-off, takes the fizz off
      const makeup = ctx.createGain();
      const stage = buildDriveStage(ctx, dc);    // the shared ("Whole mix") drive stage
      hp.connect(stage.vin);
      dc.connect(lp1); lp1.connect(lp2); lp2.connect(makeup);
      const tail = buildFxTail(ctx, makeup, masterGain);
      setDriveStage(stage, null, 'none', false);
      return { input: hp, hp, dc, lp1, lp2, makeup, stage, tail, sig: null, fresh: true };
    }

    function applyFxToBus(bus, fx) {
      const ctx = audioCtx;
      const t = ctx.currentTime;
      const set = (param, v) => { if (bus.fresh) param.value = v; else param.setTargetAtTime(v, t, 0.02); };
      // "Whole mix" uses the shared stage; "Each note" leaves it bypassed (voices bring their own)
      setDriveStage(bus.stage, fx.mode === 'mix' ? fx : null, '4x', !bus.fresh);
      set(bus.hp.frequency, fx.drive > 0 ? 40 : 10);
      // "Whole mix": one fixed Tone filter on the bus. "Each note": voices carry their own pitch-following filter
      const hz = Math.min(fx.mode === 'mix' ? fxCutHz(fx.cut) : 16000, ctx.sampleRate * 0.45);
      set(bus.lp1.frequency, hz);
      set(bus.lp2.frequency, hz);
      set(bus.makeup.gain, fx.mode === 'mix' ? fxFilterMakeup(fx) : 1);
      applyFxTail(bus.tail, fx, set);
      bus.fresh = false;
    }

    // Sync a bus to a tone's FX settings (only re-tunes when they changed) and return the bus
    function fxSync(kind, tone) {
      const ctx = ensureAudio();
      let bus = fxBuses[kind];
      if (!bus) bus = fxBuses[kind] = buildFxBus(ctx);
      const fx = fxOf(tone);
      const sig = JSON.stringify(fx);
      if (bus.sig !== sig) { bus.sig = sig; applyFxToBus(bus, fx); }
      return bus;
    }

    // The node a whole voice (or group of voices) should connect to.
    // kind: 'notes' | 'chords' | 'preview' (the Sine Shaper's test keys)
    function fxBus(kind, tone) {
      return fxSync(kind, tone).input;
    }

    // The node ONE note should connect to. In "Each note" mode it gets its own drive stage and pitch-following
    // Tone filter, feeding `dest` (default: the bus). Otherwise this is just where the voice would normally connect.
    function fxVoice(kind, tone, dest, freq) {
      const bus = fxSync(kind, tone);
      const target = dest || bus.input;
      const fx = fxOf(tone);
      if (fx.mode !== 'note' || (fx.drive === 0 && fx.cut >= 100)) return target;
      const track = fx.cut < 100
        ? { hz: Math.min(16000, audioCtx.sampleRate * 0.45, Math.max(80, (freq || 330) * fxTrackK(fx.cut))),
            makeup: fxTrackedMakeup(fx) }
        : null;
      const st = buildDriveStage(audioCtx, target, track);
      setDriveStage(st, fx, '2x', false);   // 2x oversampling per note keeps a busy strum light on the CPU
      return st.vin;
    }

    // Do two tones have the same FX settings? (Drive 0 ignores the type / blend / mode, since it is bypassed)
    function fxSame(a, b) {
      const x = fxOf(a), y = fxOf(b);
      if (x.cut !== y.cut || x.drive !== y.drive) return false;
      // a speed / time / size knob only matters while its effect is actually on
      const parent = { tremRate: 'trem', echoTime: 'echo', echoFb: 'echo', reverbSize: 'reverb' };
      if (Object.keys(FX_TAIL_DEFAULT).some(k => x[k] !== y[k] && (!parent[k] || x[parent[k]] > 0))) return false;
      return x.drive === 0 || (x.type === y.type && x.mix === y.mix && x.mode === y.mode);
    }

    function fxSummary(tone) {
      const fx = fxOf(tone);
      return (fx.pluck > 0 ? `, Pluck ${fx.pluck}%` : '') +
             (fx.detune > 0 ? `, Detune ${fx.detune}ct` : '') +
             (fx.spread > 0 ? `, Spread ${fx.spread}%` : '') +
             (fx.drive > 0 ? `, Drive ${fx.drive}% (${FX_LABELS[fx.type]}, ${fx.mode === 'note' ? 'each note' : 'whole mix'})` : '') +
             (fx.drive > 0 && fx.mix < 100 ? `, Blend ${fx.mix}%` : '') +
             (fx.cut < 100 ? `, Tone ${fx.cut}%` : '') +
             (fx.chorus > 0 ? `, Chorus ${fx.chorus}%` : '') +
             (fx.trem > 0 ? `, Tremolo ${fx.trem}%` : '') +
             (fx.echo > 0 ? `, Echo ${fx.echo}%` : '') +
             (fx.reverb > 0 ? `, Reverb ${fx.reverb}%` : '');
    }

    // Wave preview: what the drive stage does to a wave (peak scaled to 1 for drawing)
    function fxShow(samples, peak, fx) {
      const prof = fxProfile(fx);
      const m = fx.mix / 100;
      const out = samples.map(v => {
        const vn = v / (peak || 1);
        return m * prof.trim * fxLookup(prof.curve, vn * FX_REF_LEVEL * prof.pre) + (1 - m) * FX_REF_LEVEL * vn;
      });
      const pk = out.reduce((a, v) => Math.max(a, Math.abs(v)), 0) || 1;
      return out.map(v => v / pk);
    }

    function connectWithSpread(ctx, source, dest, freq, spreadPct) {
      if (!spreadPct || spreadPct <= 0 || !ctx.createStereoPanner) {
        source.connect(dest);
        return null;
      }
      const midi = 69 + 12 * Math.log2(Math.max(20, freq) / 440);
      const norm = Math.max(-1, Math.min(1, (midi - 60) / 24));
      const pan = ctx.createStereoPanner();
      pan.pan.value = norm * (spreadPct / 100);
      source.connect(pan);
      pan.connect(dest);
      return pan;
    }

    function triggerPluckTransient(ctx, dest, freq, velocity, pluckPct, now) {
      if (!pluckPct || pluckPct <= 0 || !pluckNoiseBuf) return;
      const src = ctx.createBufferSource();
      src.buffer = pluckNoiseBuf;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = Math.min(14000, Math.max(200, freq * 2.5));
      bp.Q.value = 2.0;
      const pg = ctx.createGain();
      const peak = velocity * (pluckPct / 100) * 0.55;
      pg.gain.setValueAtTime(Math.max(0.0001, peak), now);
      pg.gain.exponentialRampToValueAtTime(0.0001, now + 0.022);
      src.connect(bp);
      bp.connect(pg);
      pg.connect(dest);
      src.start(now);
      src.stop(now + 0.03);
    }

    function playFrequencyWithTone(freq, toneObj, velocity = 0.85, when, busKind = 'notes') {
      const ctx = ensureAudio();
      const now = when ? Math.max(when, ctx.currentTime) : ctx.currentTime;
      const fx = fxOf(toneObj);

      const attack = Math.max(0.005, Number(toneObj.attack));
      const decay = Math.max(0.1, Number(toneObj.decay));
      const partials = buildPartialsFromTone(toneObj);
      if (fx.detune > 0) partials.push([1, 0.45, fx.detune]);
      const total = partials.reduce((sum, p) => sum + p[1], 0) || 1;

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, now);
      env.gain.linearRampToValueAtTime(velocity, now + attack);
      env.gain.exponentialRampToValueAtTime(0.0001, now + attack + decay);

      const voiceDest = fxVoice(busKind, toneObj, undefined, freq);
      const pan = connectWithSpread(ctx, env, voiceDest, freq, fx.spread);
      triggerPluckTransient(ctx, pan || voiceDest, freq, velocity, fx.pluck, now);

      const stopTime = now + attack + decay + 0.05;

      partials.forEach(([mult, level, detuneCents]) => {
        const f = freq * mult;
        if (f > 18000) return;
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.value = f;
        if (detuneCents) osc.detune.value = detuneCents;

        const g = ctx.createGain();
        g.gain.value = level / total;
        osc.connect(g);
        g.connect(env);

        osc.start(now);
        osc.stop(stopTime);
      });
    }


    // ---------------------------------------------------------
    // Held notes ("Sustain while held"): no timer and no pitch glide.
    //   Touch down : the same pluck as always (attack, then a quick settle)...
    //   Finger rests: ...the body of the note holds at the sustain level
    //   Finger lifts / slides to another string: it rings out for the tone's Decay time,
    //                 the same length as a plucked note, so a fast strum sounds the same as before.
    // The inharmonic "shimmer" partials are the bell-strike part of the sound, so they are NOT held:
    // they fade like a pluck, which keeps held notes in the high register from turning shrill.
    // ---------------------------------------------------------
    const HELD_SETTLE = 0.35; // seconds for a note to settle from its peak to the sustain level

    function startHeldNote(midi, velocity = 0.8, tone, sustainLevel = 0.6, busKind = 'notes') {
      const ctx = ensureAudio();
      const now = ctx.currentTime;
      const fx = fxOf(tone);
      const freq = midiToFreq(midi);
      const bus = fxVoice(busKind, tone, undefined, freq);   // this note's own drive stage (or the bus)
      const attack = Math.max(0.005, Number(tone.attack));
      const decay = Math.max(0.1, Number(tone.decay));
      const sus = Math.max(0.05, Math.min(1, sustainLevel));
      const partials = buildPartialsFromTone(tone);
      if (fx.detune > 0) partials.push([1, 0.45, fx.detune]);
      const total = partials.reduce((sum, pt) => sum + pt[1], 0) || 1;

      const body = ctx.createGain();   // whole-number harmonics: held
      const spark = ctx.createGain();  // shimmer partials: pluck decay
      body.gain.setValueAtTime(0.0001, now);
      body.gain.linearRampToValueAtTime(velocity, now + attack);
      body.gain.exponentialRampToValueAtTime(Math.max(0.0001, velocity * sus), now + attack + HELD_SETTLE);
      spark.gain.setValueAtTime(0.0001, now);
      spark.gain.linearRampToValueAtTime(velocity, now + attack);
      spark.gain.exponentialRampToValueAtTime(0.0001, now + attack + decay);

      const panB = connectWithSpread(ctx, body, bus, freq, fx.spread);
      connectWithSpread(ctx, spark, bus, freq, fx.spread);
      triggerPluckTransient(ctx, panB || bus, freq, velocity, fx.pluck, now);

      const oscs = [];
      partials.forEach(([mult, level, detuneCents]) => {
        const f = freq * mult;
        if (f > 18000) return;
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.value = f;
        if (detuneCents) osc.detune.value = detuneCents;
        const g = ctx.createGain();
        g.gain.value = level / total;
        osc.connect(g);
        g.connect(Number.isInteger(mult) ? body : spark);
        osc.start(now);
        oscs.push(osc);
      });
      return { body, spark, oscs, startedAt: now, velocity, attack, decay, sus, released: false };
    }

    // Where the held part of the envelope is at time t (worked out, not read back from the audio engine)
    function heldLevelAt(v, t) {
      const e = Math.max(0, t - v.startedAt);
      if (e < v.attack) return Math.max(0.0001, v.velocity * (e / v.attack));
      const settle = Math.min(1, (e - v.attack) / HELD_SETTLE);
      return Math.max(0.0001, v.velocity * Math.pow(v.sus, settle));
    }

    function releaseHeldNote(v) {
      if (!v || v.released) return;
      v.released = true;
      const t = audioCtx.currentTime;
      const level = heldLevelAt(v, t);
      v.body.gain.cancelScheduledValues(t);
      v.body.gain.setValueAtTime(level, t);
      v.body.gain.exponentialRampToValueAtTime(0.0001, t + v.decay);
      const stopAt = t + v.decay + 0.05;
      v.oscs.forEach(o => { try { o.stop(stopAt); } catch (_) {} });
      setTimeout(() => { try { v.body.disconnect(); v.spark.disconnect(); } catch (_) {} }, (v.decay + 0.3) * 1000);
    }



  // ---------------------------------------------------------
  // Public API
  // ---------------------------------------------------------
  const toFreq = (x) => (x < 200 && x === Math.floor(x)) ? midiToFreq(x) : x;   // 0..199 whole number = MIDI note, else Hz

  const Synth = {
    ensure: ensureAudio,
    get ctx() { return audioCtx; },
    get master() { return masterGain; },
    presets: TONE_PRESETS,
    midiToFreq,
    noteOn(note, tone, opts) {
      opts = opts || {};
      playFrequencyWithTone(toFreq(note), tone || TONE_PRESETS.harp, opts.velocity == null ? 0.85 : opts.velocity, opts.when, opts.bus || 'notes');
    },
    hold(midi, tone, opts) {
      opts = opts || {};
      return startHeldNote(midi, opts.velocity == null ? 0.8 : opts.velocity, tone || TONE_PRESETS.harp,
                           opts.sustain == null ? 0.6 : opts.sustain, opts.bus || 'notes');
    },
    release: releaseHeldNote,
    exportPatch(tone) { return JSON.stringify(tone, null, 2); },
    importPatch(json) {
      const t = typeof json === 'string' ? JSON.parse(json) : json;
      if (!t || typeof t !== 'object') throw new Error('Not a tone patch');
      return t;
    },
    // lower-level pieces (used by the Shaper UI and by hosts that build their own voices)
    internals: {
      buildPartialsFromTone, FX_TAIL, FX_TAIL_DEFAULT, FX_LABELS, fxTailLabel, fxOf, fxBus, fxVoice, fxSame,
      fxSummary, fxShow, connectWithSpread, triggerPluckTransient, playFrequencyWithTone, startHeldNote
    }
  };

  global.Synth = Synth;
})(window);
