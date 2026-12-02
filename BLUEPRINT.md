# Instrument World: Project Blueprint

**Last reviewed against the code:** 2026-12-01
**Read this first.** It is written for you and for any AI helping you. An AI should read the File Index, pick the files it needs, and ask you for those files. It should not guess at code it has not seen.

## 1. The goal

A set of small, browser-only music instruments (plain HTML/JS, no build step, no dependencies) that all share:

- **one sound engine** (`synth-engine.js`) and **one tone editor** (`synth-shaper.js`)
- **one list of scales** (`scales.js`) and **one key picker** (`key-menu.js`)
- **one look** (`theme.js`)

Later, a single main HTML page ("Instrument World") will load all of these and open any instrument on demand. Instruments are added over time, and each should plug into the same shared parts instead of carrying its own copy.

**How it should behave (decided):** one instrument is open at a time. The main page can also open a **replay tape** of any instrument (even one that is not open), play it while you play a different instrument, and record what you play as a new tape (only when you choose to). Several tapes can then be arranged on a timeline into a song, and the combined result captured as an audio file. The design for this is in section 9.

**The main page has three parts (decided):** (a) a way to open an instrument, one at a time (it also handles the instrument's request to open the key menu); (b) the synth shaper, to shape the open instrument's tone; (c) tape capture and playback. A tape recorded from a chord instrument can also light up the chord's notes in the open instrument while it plays or loops (section 9, "Chord track").

## 2. File index (skim this to decide what to ask for)

Sizes are approximate, so an AI can judge how much a file costs to read.

| File | Size | What it is | Ask for it when working on... |
|---|---|---|---|
| `scales.js` | 7 KB | Scale + chord data (`Scales`) | scales, modes, chord names, anything "which chords are in this key" |
| `theme.js` | 6 KB | Shared look settings (`Theme`) | dark/light, colours, shading of the wheel and key menu |
| `key-menu.js` | 20 KB | Cross-shaped key + scale picker (`KeyMenu`) | the key picker UI or its gestures |
| `wheel.js` | 27 KB | Chord wheel instrument (`ChordWheel`) | the wheel's drawing, touch, chord/note sounds, wheel events |
| `chord-board.js` | 16 KB | Stradella-style chord board (`ChordBoard`), an alternative to the wheel. **First version written, not yet tested on a device** | the board's layout, touch, sound, chord events |
| `example-board.html` | 3 KB | Example: board + key menu + shaper + columns table | how to wire the board |
| `columns.js` | 14 KB | Strum column data (`Columns`): pure functions, no UI | which notes a strum column plays, column labels, number labels |
| `synth-engine.js` | 32 KB | The sound engine (`Synth`) | anything about how notes sound, effects, tones/presets |
| `synth-controls.js` | 20 KB | Rebindable keyboard + gamepad controls (`SynthControls`) | key/gamepad bindings, the binding editor |
| `synth-shaper.js` | 44 KB | The "Sine Shaper" tone editor (`SynthShaper`) | the tone editor UI, sliders, presets, its test keyboard |
| `index.html` | 105 KB | **The current Jazz Wheel & Fret Strum app** (the only full app in this bundle) | the strum pad, chord columns, pattern loop, options menu, keyboard shortcuts |
| `thumbharmonica2.html` | 30 KB | **ThumbsHarp**, the two-thumb harmonica. Fully standalone (shares no code yet) | the harmonica's playing logic, its sound, its controls, plugging it into the synth |
| `example-wheel.html` | 4 KB | Minimal example: wheel + key menu + theme + columns | how to wire the wheel parts into a page |
| `example-host.html` | 3 KB | Minimal example: engine + shaper | how to wire the sound parts into a page |
| `bundle.py` | 1 KB | Makes a single-file `-standalone.html` copy of a page | phone loading problems |
| `hub__1_.html` | 26 KB | Old project overview page | **retired, replaced by this document** (see section 11) |

Not in this bundle but mentioned in your notes: `tonnetz.html`, `test.html` (original chord circle), `jazz-wheel-v7.html` to `v13.html` (older steps), and an **older, different `index.html`** (the first single-file synth). Be careful: two unrelated files have been called `index.html`. In this document, `index.html` always means the Jazz Wheel & Fret Strum app.

## 3. How the files fit together

Who uses whom (an arrow means "needs", `(opt)` means "works without it"):

```
scales.js          (needs nothing)
theme.js           (needs nothing)
synth-engine.js    (needs nothing)
synth-controls.js  (needs nothing)

key-menu.js     -> scales.js,  theme.js (opt)
wheel.js        -> scales.js,  synth-engine.js,  theme.js (opt)
columns.js      -> scales.js
synth-shaper.js -> synth-engine.js, synth-controls.js     (throws an error if either is missing)

index.html (the app) -> scales, key-menu, wheel, columns, synth-engine, synth-controls, synth-shaper
                        (does NOT load theme.js)

thumbharmonica2.html -> nothing. Everything is inline: its own audio, tones, theme and controls.

chord-board.js (planned) -> scales.js, synth-engine.js, theme.js (opt)
```

Important: **`key-menu.js`, `wheel.js` and `columns.js` do not know about each other.** The page that hosts them does the gluing. `example-wheel.html` shows the pattern:

```
KeyMenu.onChange(key)  ->  host stores key  ->  wheel.setKey(key.root, key.scale)
wheel hub tapped       ->  onHubTap        ->  KeyMenu.open(...)
wheel.onChord(sel)     ->  host builds ctx ->  Columns.notes(columnId, ctx)
```

So yes: the key menu picks the scale and the wheel follows it, but only because the host connects them.

### Load order (script tags)

```html
<script src="scales.js"></script>          <!-- first: others read window.Scales -->
<script src="theme.js"></script>           <!-- before key-menu.js and wheel.js, if used -->
<script src="key-menu.js"></script>
<script src="synth-engine.js"></script>
<script src="synth-controls.js"></script>  <!-- before synth-shaper.js -->
<script src="synth-shaper.js"></script>    <!-- after engine AND controls -->
<script src="wheel.js"></script>
<script src="columns.js"></script>         <!-- after scales.js: it reads Scales when it loads -->
```

Rules: `scales.js` before `columns.js`; engine and controls before the shaper; theme before the components that use it. Every file adds one global and uses `(function(root){...})(window)`, so there are no modules or imports.

## 4. Shared data shapes (the "contracts" between files)

These are what pass between files. Changing one means checking everything that touches it.

**Key**: `{ root: 0..11, scale: 'ionian' }`. `KeyMenu`'s `onChange` gives more (`noteName`, `scaleName`, `scaleIndex`), but hosts keep `root` and `scale`. Scale ids come from `Scales.list` (ionian, dorian, phrygian, lydian, mixolydian, aeolian, locrian, harmonic, melodic, blues).

**Chord**: one entry of `Scales.diatonicChords(root, scaleId)`, or `Scales.parallelOf(chord)`:
`{ degree, numeral, root, rootName, quality, fullName, intervals, triad, triadName, blues }`. The wheel hands this to the host in `onChord(sel)` as `sel.chord`; `Columns` takes it as `ctx.chord`.

**Tone**: a plain object, all fields optional (missing ones default):
`{ name, attack, decay, harmonics, shimmer, drive, driveType, driveMode, mix, cut, pluck, detune, spread, chorus, trem, tremRate, echo, echoTime, echoFb, reverb, reverbSize }`.
Starting points are in `Synth.presets` (harp, sine, flute, piano, bell, crunch, heavy, fuzz, fold, dream, echo, wobble). `Synth.exportPatch(tone)` / `Synth.importPatch(json)` turn a tone into JSON text and back.

**Column context (`ctx`)** for `Columns`: `{ root, scaleId, chord, baseOctave, octaves, colorMode, degreeMode, noteNames }`. Documented in the header of `columns.js`.

**Theme settings**: `{ base, hueMode, hue, shading, chordAccent, holdNumbers }`. Documented in the header of `theme.js`.

**Chord sources and followers** (proposed): a *chord source* (the wheel, the planned chord board) reports the current chord through `onChord(sel)`, with `sel.chord` in the chord shape above. A *chord follower* (a strum pad built on `Columns`, a fretboard or piano display, a melody instrument that highlights chord tones) accepts it through `setChord(chord)` and `setKey(root, scale)`. Followers can be display-only or playable. The host connects them, as `example-wheel.html` does with `Columns`: `source.onChord = sel => follower.setChord(sel.chord)`.

**Tape** (proposed): a recorded performance, stored as sound-level events. See section 9.

**Effects buses**: `'notes'` (default), `'chords'`, `'preview'` (the shaper's test keys). Pass `{ bus: 'name' }` to `Synth.noteOn` or `Synth.hold`. Any name works.

**Names for notes**: `Scales.noteNamesFlat` (wheel default) and `Scales.noteNamesSharp` (key menu default). The host should pass one array to both so they agree (the examples pass flats).

## 5. Per-file reference

Each section says what the file is for, what other files can call, what it needs, and what uses it.

### scales.js: `window.Scales`
- **For:** the single source of scale and chord data. Builds seventh chords by stacking thirds on each degree; Blues is a special three-chord case (I7, IV7, V7).
- **Interface:** `Scales.list` (ordered, used by key menus), `Scales.byId.dorian` (one scale), `Scales.noteScales` (pentatonic and blues note-only scales), `Scales.diatonicChords(root, id, names?)`, `Scales.parallelOf(chord)`, `Scales.hue(id)`, `Scales.noteNamesSharp` / `noteNamesFlat`.
- **Needs:** nothing. **Used by:** key-menu, wheel, columns, index.html.

### theme.js: `window.Theme`
- **For:** one look shared by the wheel, the key menu and the host page. Optional; both components fall back to a built-in dark theme without it.
- **Interface:** `Theme.get()`, `Theme.set({...})`, `Theme.subscribe(fn)` (returns an unsubscribe function), `Theme.mountPanel(el)` (ready-made settings panel).
- **Needs:** nothing. **Used by:** key-menu, wheel (they redraw on change). A single component can override with `theme: {...}` in its own options.
- **Note:** `index.html` does not load it, so the app does not use the shared look yet.

### key-menu.js: `window.KeyMenu`
- **For:** pick a key and scale by swiping a plus-shaped control (horizontal = note, vertical = scale; arrow keys and mouse wheel also work).
- **Interface:** `KeyMenu.open({ root, scale, noteNames, title, onChange })` as a pop-up; `KeyMenu.mount(el, opts)` docked, returning `{ setKey, getKey }`; `KeyMenu.close()`, `KeyMenu.isOpen()`.
- **Needs:** `Scales` (always), `Theme` (optional). **Used by:** index.html, example-wheel.html.
- `onChange` fires live while dragging.

### wheel.js: `window.ChordWheel`
- **For:** the chord wheel as a drop-in canvas instrument: inner ring minor triads, middle ring major triads, outer ring the 12 notes. It draws itself, plays its own sound, and reports which chord is current.
- **Interface:** `ChordWheel.mount(canvas, opts)` returns a controller with `setKey`, `configure`, `setTheme`, `getChord`, `getSelection` / `setSelection`, `pressChord(id, deg, parallel)` / `release(id)`, `releaseAll`, `resize`, `redraw`, `destroy`. Options include `root`, `scale`, `noteNames`, `chordTone`, `noteTone`, `noteSustain` (each can be a value or a function returning one), `onChord`, `onEvent`, `onHubTap`, `theme`, `synth` (lets you inject a different engine).
- **Sound:** calls `Synth.hold` and `Synth.release`. Chords go to the `'chords'` bus; notes use the default `'notes'` bus.
- **Events (`onEvent`):** `chordOn`, `chordOff`, `noteOn`, `noteOff`, each with a shared `id` and a `time`. This is the natural source for replay tapes (section 9).
- **Needs:** `Scales`, `Synth`, `Theme` (optional). **Used by:** index.html, example-wheel.html.

### chord-board.js: `window.ChordBoard` (first version written, untested on a device)
- **For:** a chords-only instrument, designed as an alternative to the wheel (the wheel stays as it is, and a host chooses one or the other). It plays chords, shows no notes, and shares the current chord with other instruments that show or play the notes.
- **Layout:** Stradella-style. **Columns are roots in circle-of-fifths order; rows are chord qualities.** The seven chords of any of the seven modes sit in seven neighbouring columns, so a key is a window onto the layout and changing key slides the window.

```
        IV    I     V     II    VI    III   VII     (key of C)
        F     C     G     D     A     E     B
aug     F+    C+    G+    D+    A+    E+    B+
dim     F°    C°    G°    D°    A°    E°    B°
7th     F7    C7    G7    D7    A7    E7    B7
min     Fm    Cm    Gm    Dm    Am    Em    Bm
maj     F     C     G     D     A     E     B
```

- **Which cells light up:** cells that are chords of the current key are lit, the home chord stands out, and shading follows `Theme` (distance, spectrum, flat), as on the wheel. Out-of-key cells stay playable but dim.
- **Columns (open decision):** a 7-wide window gives large touch targets and suits the seven modes and Blues. Harmonic and melodic minor use notes that are *not* seven neighbouring fifths (as far as I can tell from `scales.js`), so they need all 12 columns. Proposed: an option `span: 'auto' | 7 | 12`, with `'auto'` as the default.
- **Rows (decided):** no banks. All ten qualities are on screen at once: maj, min, 7, maj7, m7, m7b5, dim, dim7, aug, sus4 (bottom to top; the order is the `rows` option). Chords that belong to the key, and the held chord, fill their cell; the others are drawn a little smaller. Extensions (9th, 13th) need no rows, because `columns.js` already shows them over the current chord. Open: the best order of the rows.
- **Key:** takes `{ root, scale }` like every key-aware instrument; `setKey(root, scale)` slides the window. Tapping the home label fires `onKeyRequest`, so the host opens `KeyMenu` (the same pattern as the wheel's `onHubTap`). Later option: dragging the strip changes the key by fifths and reports `onKeyChange`.
- **Sound:** plays each chord with `Synth.hold` on its own bus (a `bus` option) with a `chordTone` option that can be a value or a function, exactly like the wheel. The host opens `SynthShaper` for that tone, so you can shape the sound. Because it goes through the engine, its chords are captured on tapes automatically (section 9). Voicing (root position or close voicing, which octave) is an option still to choose.
- **Sharing the chord:** it is a *chord source* (section 4). `onChord(sel)` gives `sel.chord` in the same shape the wheel uses, plus `quality` and `inKey`, so `columns.js` and any follower instrument work with it unchanged.
- **Inversions:** four rows under the chords play the *selected* chord (the last one touched) in root position and the 1st, 2nd and 3rd inversion (a triad has three, so the fourth stays empty). Sliding a finger down from a chord plays that chord's inversions. `chordOn` events and `onChord` carry an `inversion` number (0 = root position).
- **Interface** (same pattern as the wheel: it mounts onto a `<canvas>`): `ChordBoard.mount(canvas, opts)` returning `{ setKey, getChord, pressChord, release, releaseAll, resize, destroy }`. Options: `root`, `scale`, `noteNames`, `chordTone`, `bus`, `rows`, `span`, `theme`, `onChord`, `onKeyRequest`, `onEvent`.
- **Needs:** `Scales` (with the new `Scales.chordOf`, see to-do M), `Synth`, `Theme` (optional). **Used by:** nothing yet.

### columns.js: `window.Columns`
- **For:** the strum columns as pure data: which columns exist and which notes each plays. No drawing, no sound, no page.
- **Interface:** `Columns.catalog`, `Columns.byId`, `Columns.presets` (named layouts like `jazz`), `Columns.notes(id, ctx)`, `Columns.chordRows(id, ctx)`, `Columns.label(col, ctx)`, `Columns.frame(col, ctx)`, `Columns.degreeLabel(midi, col, ctx)`, `Columns.colorOffsets(ctx)`.
- **Add a column:** add an entry to `catalog` and one branch in `notes()`.
- **Needs:** `Scales`. **Used by:** index.html, example-wheel.html.

### synth-engine.js: `window.Synth`
- **For:** the additive "Sine Shaper" sound engine on Web Audio: sine partials, plus drive, tone filter, chorus, tremolo, echo and reverb through a per-bus effects chain. Soft limiter on the master.
- **Interface:** `Synth.ensure()` (create/resume audio; call it from a tap or key), `Synth.noteOn(midiOrHz, tone, { velocity, when, bus })` (a plucked note), `Synth.hold(midi, tone, { velocity, sustain, bus })` returning a voice, `Synth.release(voice)`, `Synth.presets`, `Synth.midiToFreq`, `Synth.exportPatch` / `importPatch`, `Synth.ctx`, `Synth.master`.
- **`Synth.internals`:** lower-level pieces for hosts that build their own voices (`playFrequencyWithTone`, `fxBus`, `fxVoice`, `fxSummary`, `fxOf`, `fxSame`, `fxShow`, `buildPartialsFromTone`, `connectWithSpread`, `triggerPluckTransient`, `startHeldNote`, and the effect-knob tables `FX_TAIL` / `FX_TAIL_DEFAULT` / `FX_LABELS`). `index.html` uses these for its own chord voices.
- **Needs:** nothing. **Used by:** wheel, shaper, index.html, example-host.html.
- A whole number below 200 passed to `noteOn` is a MIDI note; anything else is Hz.

### synth-controls.js: `window.SynthControls`
- **For:** rebindable keyboard and gamepad controls for any instrument, with a "click a cell, press a key or button" editor. Keyboard bindings use physical key positions (`event.code`), so any layout works.
- **Interface:** `SynthControls.create({ id, actions: [{ id, label, group, kb, pad }], isActive, onDown(id, source), onUp(id, source) })` returns a controller with `start`, `stop`, `get` / `set` / `clear`, `reset`, `learn`, `onChange`, `exportJSON` / `importJSON`, `mountEditor(el)`. Also `SynthControls.kbLabel` and `padLabel`.
- **Storage:** bindings are saved in `localStorage` under `synthControls.<id>`.
- **Needs:** nothing. **Used by:** synth-shaper (for its test keyboard).
- **Note:** `index.html` does not use it. The app's own keyboard shortcuts (1-6, `~`, Shift, Space, Esc) are hard-coded there.

### synth-shaper.js: `window.SynthShaper`
- **For:** the tone editor: sliders for attack, decay, harmonics, shimmer, drive (four types, two placements), blend, tone, movement and space effects; a wave preview; presets; and a built-in piano test keyboard.
- **Interface:** `SynthShaper.open({ tone, label, bus, onApply(tone, presetKey), onChange(tone), onClose })` as a pop-up; `SynthShaper.mount(el, opts)` docked, returning `{ getTone, setTone, destroy }`; `SynthShaper.close()`, `SynthShaper.isOpen()`.
- **Styling:** carries its own CSS under `.ss-root`, so it will not clash with the host page.
- **Needs:** `Synth` and `SynthControls`. **Used by:** index.html, example-host.html.
- **Note:** the host owns the tone. The shaper hands a new tone back through `onApply` or `onChange`; the host stores it and passes it to the engine.

### index.html: the Jazz Wheel & Fret Strum app (current, working)
- **For:** the one complete app: the wheel on the left, strum columns on the right, an options menu, tone editing and a pattern looper.
- **What is still inside it (not yet a separate file):**
  - the strum pad drawing and touch handling (section 4 in the file)
  - held-finger chord columns and their voice (4b)
  - the pattern loop / recorder (4d), which stores events as "which string / which chord row", so a loop follows whatever chord is selected
  - the Options modal with Pattern, Display and Tone tabs (5)
  - keyboard shortcuts (6b), responsive scaling and fullscreen (7)
- **Host glue it does:** mounts `ChordWheel` and copies `onChord` into its own `state`, opens `KeyMenu`, opens `SynthShaper` for either the "chords" tone or the "notes" tone, and builds the `Columns` context from its state.
- **Remembered on the device:** display options under `jazzWheel.display`.

### thumbharmonica2.html: ThumbsHarp (standalone, working)
- **For:** a two-thumb virtual harmonica for landscape phones, also playable with mouse, keyboard, gamepad and Steam Controller pads. Left thumb is the breath: draw (up-left) or blow (down-right), with a dead zone in the middle, and sliding toward the centre adds vibrato. Right thumb drags a ribbon of holes; pulling widens to neighbouring holes (up to 5 sounding at once) and the tongue-block moves skip holes.
- **Shape of the file:** 30 KB, one inline `<script>` in an IIFE, no external scripts, no shared parts. Presumably the newer version of the `harmonica.html` that is published on GitHub Pages (not checked).
- **Notes:**
  - `TUN` is a table of tunings: MIDI notes for blow and draw on holes 1-10 in C (Richter, Country, Natural minor, Harmonic minor, Melodic minor). `KEYS` transposes the whole harmonica by -5..+6 semitones (G up to F#).
  - `activeCells()` decides which holes sound from the ribbon position, pull-widening, triggers, keys and tongue-block depth; `notesAt()` turns that into at most 5 MIDI notes, blow or draw depending on the left thumb.
- **Sound (its own, not the Synth engine):**
  - Creates its **own `AudioContext`**. Five permanent voices, each two oscillators sharing a periodic wave built from the tone's harmonic recipe (the second oscillator is detuned a few cents for the two-reed sound), all running all the time.
  - Every animation frame, `step()` sets each voice's frequency (including bend and vibrato as detune) and gain. There are no note-on or note-off events.
  - Master volume is the breath pressure. A low-pass filter opens as pressure rises, looping band-passed noise is added for breath, and a compressor sits at the end.
  - `TONES` = Harmonica, Clarinet, Sax, Flute. Each is a function giving the strength of harmonic *n*, plus breath-noise level, attack smoothing, filter base and range, and second-reed detune. The **Bright** slider scales every harmonic above the first.
- **Input:** pointer and touch, mouse wheel, keys (Q/E/A/D neighbours, S/W/2/3 tongue-block, F/G bends, F1 debug), its own gamepad polling (sticks, bumpers, triggers, D-pad menu navigation) and haptics.
- **Saved on the device:** the theme only (`harmTheme`). It has its own light/dark/auto theme through CSS variables, and its own credits and MIT licence text.
- **Needs:** nothing. **Used by:** nothing.
- **Why it is hard to embed today:** the canvas fills the page; the options bar, start overlay and About screen are fixed page-level elements found by id; key, blur and visibility listeners are attached to the window and never removed; the animation loop never stops; it asks for fullscreen on touch screens; and it reads the gamepad every frame whether or not it is the active instrument.

#### Plugging the harmonica's tones into the synth

`Synth.hold` is not a drop-in replacement, for three reasons:

1. **It needs continuous control.** The harmonica changes pitch every frame (slides, bends, vibrato) and its volume follows the breath. `Synth.hold` plays a plucked note at a fixed pitch, creates new oscillators each time, and has no glide.
2. **Two audio contexts cannot be connected.** The harmonica's own `AudioContext` can never feed the engine's effects.
3. **Its tones are a different kind of thing.** A harmonica tone is a harmonic spectrum plus breath noise plus a breath-opened filter. A Synth tone is harmonics at 1/*n* plus shimmer. The Clarinet (odd harmonics only) cannot be written as a Synth tone today.

What maps across and what does not:

| Harmonica | Synth tone | Verdict |
|---|---|---|
| second-reed detune (`det`) | `detune` (a second copy of the fundamental, detuned in cents) | maps cleanly |
| harmonic strengths, Bright | `harmonics` today; needs a new spectrum field for shapes like Clarinet | partial |
| attack smoothing (`atk`) | `attack` | maps (as the breath smoothing time) |
| breath-opened filter (`fb`, `fr`) | only a fixed `cut` knob | stays in the harmonica |
| breath noise (`nz`) | only a short pluck click | stays in the harmonica |
| any effect (drive, chorus, echo, reverb) | all available through an effects bus | free once it uses the engine's bus |

**Step 1: no engine change (quick win).** The harmonica calls `Synth.ensure()` and uses `Synth.ctx` instead of its own context. Its filter output goes into `Synth.internals.fxBus('harmonica', tone)`. Pass a copy of the tone with `driveMode: 'mix'`: in the default `'note'` mode the bus leaves Drive off because it expects a drive stage per note, and the harmonica's permanent voices do not make one. Build the periodic wave from the tone's `harmonics`. Remove the harmonica's compressor (the engine already has a limiter) and rebalance its level, because the engine's master gain is 0.32. Shimmer cannot go into a periodic wave, so it is ignored. Result: the shaper's effects and harmonics slider work on the harmonica, which keeps its four tones as presets of its own.

**Step 2: the proper fix (changes `synth-engine.js`).** Add a continuous voice to the engine and an optional custom-spectrum field to the tone (see to-do list B). Then the four harmonica tones become real tones that can be saved, opened in the shaper and played by other instruments (the wheel could play a Clarinet). The breath filter and breath noise stay in the harmonica as its own expression layer, placed in front of the bus.

#### Does the harmonica use the key menu?

No, as you suspected. Its **Key** is the harmonica's own key (G to F#, a transposition of a fixed layout), not a key plus scale. Its **Tuning** (Richter, Country, the minors) is the layout, and it already decides which notes exist. The ribbon is fixed holes, so there is nothing for a scale to change. It keeps its own Tuning and Key selects.

If you ever want a global key to transpose it, the host could call a `setKey(root)` on the harmonica that uses `shift = ((root + 5) % 12) - 5`, ignoring the scale. The proposed manifest (end of section 6) lets each instrument say which of these it supports, so the main page shows the key menu only where it makes sense.

### example-wheel.html and example-host.html
Small working pages that show the wiring. Treat them as the reference for "how do I plug this in". If the API changes, these must be updated too.

### bundle.py
`python bundle.py index.html` writes `index-standalone.html` with every local `<script src="...">` inlined, so a page works when opened from a phone's Files app or a chat attachment. It only matches script tags in the exact form `<script src="x.js"></script>`. Re-run it after any change.

## 6. How to add a new instrument (checklist)

Follow the pattern the existing parts already use. This is a proposed convention, based on what `ChordWheel`, `KeyMenu` and `SynthShaper` have in common; no code enforces it yet.

1. **One file, one global.** `my-instrument.js` exposes `window.MyInstrument` using the same `(function (root) { ... })(window)` wrapper.
2. **A `mount(el, opts)` that returns a handle** with at least `destroy()` and `resize()` (and `setKey(root, scaleId)` if it is key-aware). If it also works as a pop-up, add `open(opts)`.
3. **Sound only through `Synth`, and only through its three calls:** `Synth.noteOn` for plucks, `Synth.hold` / `Synth.release` for held notes, and the planned `Synth.voice` for anything that changes pitch or volume while it sounds. Never create your own oscillators or audio context: anything that bypasses these calls cannot be recorded onto a tape (section 9). Call `Synth.ensure()` from the first user tap. Accept a `synth` option so it can be swapped, as `wheel.js` does.
4. **Take tones from the host.** Accept `tone` options as a value or a function returning one (like `chordTone: () => tone`). Do not build a tone editor; the host opens `SynthShaper` and passes the result in.
5. **Use a bus name** for each distinct tone (see gap 6 in section 7).
6. **Key-aware instruments** take `{ root, scale }` and use `Scales` for chords and scale notes. The host connects `KeyMenu` to the instrument; the instrument should not open the key menu itself, but can offer `onHubTap` or similar. **Instruments with their own idea of key or layout** (the harmonica) skip this and say so in their manifest.
7. **Look.** Read `Theme.get()` and `Theme.subscribe(...)` if `Theme` exists; fall back to dark if not.
8. **Controls.** If it needs keyboard or gamepad input, use `SynthControls.create({ id: 'myInstrument', ... })` so bindings are rebindable and saved.
9. **Replay comes for free** if rule 3 is followed: the main page records at the engine, so the instrument needs no recording code. Optionally also report what the player did through an `onEvent(ev)` callback (`{ type, id, time, ... }`, like the wheel's events); that is only needed for the optional second tier in section 9.
10. **Add a row to the File Index and a section in this document**, and a minimal `example-<name>.html` showing the wiring.
11. **Test the standalone build** (`bundle.py`) on the phone.

### Proposed manifest

Each instrument would also describe itself in one small object, so the main page can build its menu and decide what to show without knowing instrument internals. Proposed, not implemented:

```js
MyInstrument.manifest = {
  id: 'harmonica', name: 'ThumbsHarp',
  keyAware: 'none',        // 'none' | 'root' | 'root+scale'  (decides whether the key menu is offered)
  usesTone: true,          // true = the host's "Tone..." button should open the shaper for it
  buses: ['harmonica'],    // effects bus names it uses (one per distinct tone)
  chord: 'none',           // 'source' | 'follower' | 'none'  (does it send or receive the current chord?)
  needs: ['Synth'],        // globals that must be loaded first
  keys: ['KeyQ', 'KeyE']   // default keyboard keys it listens to, so collisions can be spotted
};
```

## 7. Known gaps (things that stand between today and "one HTML opens any instrument")

1. **The Fret Strum is not a separate instrument yet.** Its strum pad, chord voices, loop and options live inside `index.html` (about 2,400 lines). Only the data side, `columns.js`, is separate.
2. **The strum side depends on the wheel.** `index.html` takes the current chord from `ChordWheel`'s `onChord` into its own state. To be self-contained, the strum side needs its own way to choose a chord (or to be handed one).
3. **`index.html` does not load `theme.js`,** so the app does not use the shared look. The examples do.
4. **`SynthControls` is only used by the shaper.** The wheel and the app have hard-coded shortcuts, so only the shaper's keys are rebindable.
5. **The engine knows the shaper's slider ids.** `FX_TAIL` in `synth-engine.js` maps tone fields to shaper control ids like `s-pluck`. That is a coupling between the two files that a new tone parameter must respect.
6. **One effects chain per bus name, shared by every tone played on it.** The engine re-tunes a bus when the tone's effect settings change, so two instruments playing different effect settings on the same bus will keep re-tuning each other. This is from reading the code, not from a test. Rule for now: one bus name per distinct tone.
7. **Two capture formats, and no tape system.** The wheel emits `chordOn/Off` and `noteOn/Off` events; the app's pattern loop stores its own `{ t, k, fretId, idx | row }` events. There is no shared recorder or replay player. The proposed answer is in section 9.
8. **No saved tones.** The code does not save custom tones anywhere (only control bindings and display options are saved), and each host keeps its own tone variable. A tone chosen in one instrument does not carry to another.
9. **The piano test keyboard lives inside the shaper,** not as an instrument.
10. **Duplicated note-name lists.** `index.html` defines its own flat names and `SHAPER_NOTE_NAMES`; `synth-shaper.js` defines `SHAPER_NOTE_NAMES` as well. `Scales.noteNamesFlat` and `noteNamesSharp` already exist.
11. **No instrument contract in code.** Section 6 is a proposal. The main page needs agreed `mount`, `destroy`, `resize` and event shapes before it can open arbitrary instruments.
12. **Phone loading.** Split files did not load from Google Drive on the phone; the `-standalone` copy works. A multi-instrument main page will need the same answer (a bundle step or hosting).
13. **The harmonica shares nothing.** Its own audio context, tones, theme and controls mean it cannot use the shaper, the effects or the shared look yet.
14. **The engine has no continuous voice.** Anything that changes pitch or volume while a note sounds (harmonica, a future slide or glide, vibrato) has to build its own oscillators. This now matters twice over: sound built outside the engine cannot be recorded onto a tape (gap 17).
15. **Keyboard collisions.** Several instruments listen on the whole window. Known defaults: the harmonica uses Q, E, A, D, S, W, F, G, 2, 3, F1; the Jazz Wheel app uses 1-6, `~`, Shift, Space, Esc. The shaper's test keys were not checked here. The digits 2 and 3 already collide. Less urgent now that only one instrument is open at a time, but still needed so the previous instrument stops listening when you switch.
16. **No "active instrument" rule.** Window-level key and gamepad listeners keep running whether or not an instrument is on screen.
17. **Some sound bypasses the engine's public calls.** The Fret Strum's held chords (`startChordVoice` in `index.html`) build their own oscillators and glide, and the harmonica has its own audio context. Neither can be recorded at the engine today. Note that `startChordVoice` is already close to a continuous voice and can be lifted into the engine.
18. **The engine cannot make drums.** It builds pitched sounds from sine partials (plus a short pluck click). A kick, snare or hi-hat needs percussion voices (a falling-pitch sine, shaped noise). This affects the drum kit instrument and the tape format (section 9).
19. **The engine is tied to one live audio context.** Everything inside it uses a single global `AudioContext`, so it cannot be run on an offline context to render a song to audio faster than real time, and the output after its limiter is not exposed for recording.
20. **`scales.js` cannot build a chord from a root and a quality.** It only builds the chords of a key's degrees (`diatonicChords`, `parallelOf`). The chord board needs any root with any quality.
21. **`columns.js` assumes an in-key, four-note chord.** It reads `chord.degree` to find the key's 2nd, 4th and 6th for the 9th, 11th and 13th columns, and expects four chord tones. An out-of-key or triad-only chord would break it.
22. **Chord source plus follower at the same time.** The wheel and the Fret Strum are shown together in `index.html`, but the main page opens one instrument at a time. Not needed for the first version: a **tape** can act as the chord source, so the open instrument can be a follower on its own (section 9, "Chord track"). Showing a *live* chord source and a follower together would need a "combo" entry in the main page; that is a later option.
23. **A tape cannot yet drive a follower.** A tape holds sound only, so a follower instrument cannot show the chords of a tape that is playing. Planned fix: a small `chords` track in the tape (section 9, "Chord track").

## 8. To-do list: getting every part ready to open from a main page

Tick items off as you go (`- [x]`). Gap numbers refer to section 7.

### Suggested order

1. Settle the decisions in **A** and the tape decisions at the end of section 9 (nothing else should start before the instrument contract and the tape format exist).
2. Engine work in **B**: the continuous voice, scheduled playback, the recorder hook and per-tape buses. These four are what make replay possible, so they come first.
3. Plug the **harmonica** in (**H**). It is the hardest case for the engine; if it fits, the simpler instruments will.
4. Small readiness changes to the **wheel** (**F**) and shared parts (**C**, **D**, **E**). Then the **chord board** (**M**), starting with `Scales.chordOf`; it can be built in parallel with the tape work.
5. Write the **tape recorder and player** (**L**, stage 1) and prove it with the wheel and the harmonica; then arranging (stage 2) and audio export (stage 3). Build the **drum kit** when the percussion voices exist.
6. Split the **Fret Strum** out of `index.html` (**G**), moving its chord voice onto the engine. This is the biggest job.
7. Build the **main page** (**J**): one instrument at a time, plus the tape menu.

### A. Decide first
- [ ] **Instrument contract.** Agree on `mount(el, opts)` returning `{ destroy, resize, setActive }`, plus optional `setKey`, `setTone`, and the manifest from section 6. Then copy the result into section 6 as the rule.
- [ ] **Loading.** Does the main page load every script up front, or load an instrument's script when it is opened? (Affects `bundle.py`, item K.)
- [x] **One instrument at a time (decided).** The main page opens one instrument live. Tapes of any instrument can play alongside it and a new tape can be recorded while playing along. This makes per-tape effects buses (gap 6) essential, and makes keyboard and gamepad gating (gaps 15, 16) lower priority.
- [ ] **Where tones live.** One shared tone store the main page owns, or each instrument keeps its own (as today)? And whether custom tones are saved (gap 8).
- [x] **Decided:** each take is its own tape; recording happens only when you press Record; tapes are saved as `.json` files on your own computer first (sharing later).
- [x] **Decided:** tapes are recorded in real time, with an optional tempo and click track per song; audio is recorded in real time; Keep or Discard after every recording (tape or audio).

### B. `synth-engine.js`
- [ ] **Continuous voice** (gap 14): something like `Synth.voice(tone, { bus })` returning `{ setFreq(hz, glide), setLevel, setDetune, stop }`, built from the same partials as a normal note. Needed by the harmonica; also gives glide and vibrato to everything else.
- [ ] **Custom spectrum field** on a tone (for example `spectrum: [1, .4, .1]`), used by `buildPartialsFromTone`. Lets Clarinet-style tones be real tones and sets up the "drawable harmonic spectrum" wish.
- [ ] **Effects bus for continuous sources:** document `Synth.internals.fxBus(name, tone)` and that Drive only applies in `driveMode: 'mix'` on a bus. Decide whether the engine should handle this itself so instruments do not have to patch the tone.
- [ ] **Remove the shaper's slider ids from the engine** (`FX_TAIL`, gap 5): keep the tone-field list in the engine and let the shaper own its control ids.
- [ ] **Bus naming rule** (gap 6): one bus per distinct tone. Either document it, or have the engine key buses by tone identity.
- [ ] A **main volume** control on `Synth.master` the main page can use.
- [ ] **Scheduled playback** (needed by tapes): add an optional `when` to `Synth.hold` and `Synth.release` (only `noteOn` has it today), and the same for `Synth.voice`. Without it, the player has to fire events from a timer, which is slightly less precise.
- [ ] **Recorder hook** (needed by tapes): the engine reports every pluck, hold and voice event (with its tone and bus) to a listener such as `Synth.onEvent(fn)`. It must also see the calls instruments make through `Synth.internals` (`playFrequencyWithTone`, `startHeldNote`), not just the public ones.
- [ ] **Per-tape buses** (needed by tapes): playing tape sound on its own bus names (for example `tape:1`) so a tape's effects never fight the live instrument's (gap 6). Recording must skip those buses and `'preview'`.
- [ ] **Expose the final output** as `Synth.output` (the node after the limiter) so the main page can record the audio without touching engine internals (gap 19).
- [ ] **Percussion voices** (gap 18): something like `Synth.drum(name, { vel, bus, when })` for kick, snare, hats and so on, reported to the recorder hook as a `drum` event. Needed for the drum kit.
- [ ] **Offline rendering** (later, gap 19): let the engine run on an `OfflineAudioContext` so a song can be rendered to an exact WAV faster than real time. A bigger refactor; not needed for the first version of audio export.
- [ ] **Voice extras for breath instruments** (decision): should `Synth.voice` take optional `filterHz` and `noise` controls, so the harmonica's breath filter and breath noise are also captured on tapes? If not, a harmonica tape loses them (see section 9).

### C. `synth-shaper.js`
- [ ] Move the **piano test keyboard** out so it becomes an ordinary instrument (gap 9); the shaper then only needs a way to preview a tone.
- [ ] Check that the shaper **passes through tone fields it does not know** (such as a future `spectrum`) instead of dropping them.
- [ ] **Save custom tones** (and a list of the user's own presets) in `localStorage` (gap 8).
- [ ] Let `bus` default to the calling instrument's bus so the preview sounds the same as the instrument.
- [ ] Use `Scales.noteNamesSharp` instead of its own list (gap 10).

### D. `synth-controls.js`
- [ ] **Decide about analog input.** It only reads buttons and stick directions. Either add an analog value reader, or state that analog (the harmonica's sticks) stays inside the instrument.
- [ ] Build one **table of every instrument's default keys** (see the manifest) and resolve collisions (gap 15).
- [ ] Move the **wheel app's shortcuts** (1-6, `~`, Shift, Space, Esc) onto it so they can be rebound (gap 4).
- [ ] Make `isActive` the standard way an instrument is switched on and off (gap 16). Lower priority with one instrument at a time; `destroy()` on switching may be enough.

### E. `scales.js`, `theme.js`, `key-menu.js`
- [ ] `scales.js`: nothing required for the main page itself. The chord board needs `Scales.chordOf` (to-do M). Optional: make it the only place note names are defined (gap 10).
- [ ] `theme.js`: the **main page loads it and mounts the panel**; each instrument subscribes. Decide whether instruments with their own palette (the harmonica's draw and blow colours) only follow `base` (light or dark).
- [ ] `key-menu.js`: nothing required. Optional: a **root-only mode** (no scale arm) for instruments that only want a note.
- [ ] The main page shows the key menu only for instruments whose manifest says `keyAware` is `'root'` or `'root+scale'`.

### F. `wheel.js`
- [ ] A **`bus` option** so its two buses get per-instance names instead of the fixed `'chords'` and default `'notes'` (gap 6).
- [ ] A **`setActive(bool)`** or equivalent so its keys and pointer handling can be switched off when it is not the active instrument (lower priority: `destroy()` may be enough).
- [ ] Add a **manifest**.
- [ ] Confirm `destroy()` removes everything it added (window listeners, the theme subscription, voices).
- [ ] Move the 1-6 keyboard shortcuts from `index.html` into the wheel or a shared keymap (see D).

### G. Fret Strum (currently inside `index.html`)
- [ ] **Split into `fret-strum.js`** with `mount(el, opts)`: strum pad drawing and touch, chord columns and their chord voice (gap 1).
- [ ] **Move the held-chord voice onto the engine** (`startChordVoice`, gap 17): lift it into `Synth.voice` (it already glides between chords), and make the pattern loop's chord hits use `noteOn` / `hold`, so the Fret Strum can be recorded onto tapes.
- [ ] **Give it its own way to receive a chord**, for example `setChord(chord)` or an `opts.getChord` function, so it does not need the wheel (gap 2).
- [ ] Decide what to do with the **pattern loop** (section 4d in the file): keep it with the Fret Strum, or make it a shared looper that uses the replay format chosen in A (gap 7).
- [ ] Split the **Options modal** into instrument options (columns, display) and host options (key, tone).
- [ ] **Load `theme.js`** in the app (gap 3).
- [ ] **Rename the storage key** `jazzWheel.display` into a scheme such as `instrumentWorld.<id>.<name>`.
- [ ] Leave `index.html` working as a small host that combines the Wheel and the Fret Strum. It becomes the first example of one host opening two instruments.

### H. Harmonica (`thumbharmonica2.html`)
- [ ] **Step 1, plug into the engine** (section 5): `Synth.ensure()` and `Synth.ctx`, output into `fxBus('harmonica', tone)` with `driveMode: 'mix'`, drop its compressor, rebalance level.
- [ ] **Step 2, after B:** use `Synth.voice` and the spectrum field; turn its four tones into real tone presets; keep breath filter and noise as its own expression layer.
- [ ] Replace the **Tone select** with a "Tone..." button that opens the shaper for the harmonica's bus. Decide what happens to the **Bright** slider (keep it as a harmonica-only control, or fold it into `spectrum`).
- [ ] **Make it mountable:** wrap it as `Harmonica.mount(el, opts)` with `destroy`, `resize` and `setActive`. Scope its element ids to its container, use a resize observer on the container, stop the animation loop on destroy, and remove the window listeners (keys, blur, visibility).
- [ ] **Remove the page-level pieces** when embedded: its own start overlay, the automatic fullscreen request, and its theme button (follow `Theme` when present, keep its own theme when standalone).
- [ ] **Keep its credits and MIT licence** in the file header and show them from the main page's credits.
- [ ] Add `setKey(root)` using the mapping in section 5, if you want a global key to transpose it. Otherwise set `keyAware: 'none'`.
- [ ] Move the **digital keys** (neighbours, tongue-block, bends) to `SynthControls` so they can be rebound; leave sticks and triggers in the instrument.
- [ ] **Decide its replay format:** most likely a throttled stream of `{ t, notes, pressure, vibrato, bend }` rather than note on and off.
- [ ] Keep a **standalone build** that still works as the published ThumbsHarp page.

### I. Other instruments (not reviewed here)
- [ ] **Tonnetz Player:** send the file so it can be reviewed and added to section 5, then fit it to the contract.
- [ ] **Piano layout:** becomes a normal instrument after C.
- [ ] **Web Audio Synth (older prototype):** decide whether to retire it, since the shaper and engine have replaced its sound.
- [ ] **Drum kit:** build it to the section 6 checklist from the start. It needs the percussion voices in B. It will usually be the first tape in a song, recorded to the click.
- [ ] **Bass:** a pitched instrument, so the existing engine already suits it. Decide its layout when it is designed.

### J. The main page (new)
- [ ] Create `instrument-world.html` with the shared scripts loaded in the order in section 3.
- [ ] A **registry** listing each instrument's id, name, script, global and manifest.
- [ ] **One tap to start audio** (`Synth.ensure()`), instead of each instrument having its own start screen.
- [ ] **Host controls:** instrument picker, key menu (when the manifest allows), "Tone..." button that opens the shaper, theme panel, master volume.
- [ ] **One instrument at a time** (decided). Switching destroys the old instrument and mounts the new one; a playing tape keeps going.
- [ ] **Per-instrument bus names** and the tone store decided in A.
- [ ] A **credits and licence** page (includes the harmonica's).
- [ ] A **tape menu** per instrument, plus Record / Play / Stop, per-tape volume and mute (see L).
- [ ] **Host layout (decided):** (a) open one instrument, (b) the shaper, (c) tape capture and playback. The key menu opens on the instrument's request (`onKeyRequest`, `onHubTap`).
- [ ] **Follower hookup:** when a tape with a chord track plays and the open instrument's manifest says `chord: 'follower'`, call its `setKey` and `setChord` at each chord event (see L).
- [ ] A **timeline** to place tapes (start time, loop, mute), a tempo and click setting, and an **Export audio** button (see L).

### K. Tooling and documents
- [ ] `bundle.py`: handle the main page and its instruments. It only matches `<script src="x.js"></script>` written exactly like that, so scripts loaded on demand would not be inlined (see A).
- [ ] Add an `example-<name>.html` for each new instrument.
- [ ] Keep this document current (section 12) and delete gaps from section 7 as they are closed.

### M. Chord board (new instrument; design in section 5)
- [x] **Rows decided:** all ten qualities shown at once, chords of the key drawn larger. Open: the best order (the `rows` option).
- [ ] **Decide the columns** (open): 7-wide window, 12, or `'auto'` (proposed).
- [x] **`scales.js`:** (done: `Scales.QUALITIES` and `Scales.chordOf`) add a quality table (maj, min, dim, aug, sus4, 7, maj7, m7, m7b5, dim7, and 6 / m6 if wanted) and `Scales.chordOf(root, qualityId, names?)` returning the same shape as a `diatonicChords` entry, plus `quality` and `inKey`. `degree` is the chord's position in the key, or `null` if it is out of key. Every quality carries both a triad and a four-note form.
- [x] **`columns.js`:** (done: a `null` degree falls back to the fixed offsets; triad-only chords are not needed because every quality carries four notes) handle a `null` degree (fall back to the fixed 9th / 11th / 13th offsets) and triad-only qualities; test every column id with out-of-key chords (gap 21).
- [x] **Write `chord-board.js`** (first version done; no manifest, `destroy` and `resize` included) to the section 6 checklist: `mount` / `destroy` / `resize`, `setKey`, a `bus` option, `chordTone`, `Theme`, `onChord`, `onKeyRequest`, and a manifest of `{ keyAware: 'root+scale', usesTone: true, chord: 'source' }`.
- [ ] **Chord voicing** for its sound: root position or close voicing, and which octave.
- [x] **`example-board.html`:** (done) the board with the key menu, the shaper and a `Columns` table, like `example-wheel.html`.
- [x] **Inversion rows** (done): four rows below the chord grid for the selected chord.
- [ ] **Define the follower contract** (`setChord`, `setKey`). Make the `Columns`-based display the first follower; later a fretboard display and a piano display.
- [ ] **Chord tracks in tapes** (gap 23; see L). Combos of a live source and a follower are optional and later (gap 22).
- [ ] **The wheel:** nothing required. It stays, and the host chooses the wheel or the board as its chord source.

### L. Tapes, arranging and audio export (details in section 9)

Build in these stages, so each one is usable before the next starts:

**Stage 1: record and play over**
- [ ] Write **`tape.js`**: recorder (listens to the engine hook only while recording), player (lookahead scheduler on per-tape buses) and file saving and loading.
- [ ] **Record** and **Stop**, then **Keep** or **Discard** the take, so playing without recording is always the default.
- [ ] **Audio recorder** (independent of tapes): record `Synth.output` for as long as you like, with or without tapes playing, then **Keep** (download) or **Discard**. Needs `Synth.output` (to-do B).
- [ ] **One Record button, two outputs:** a press can capture the tape (`.json`), the audio, or both; after Stop, choose Keep tape, Keep audio, Keep both, or Discard.
- [ ] **Prove it with the wheel**, then the harmonica once it uses `Synth.voice`.
- [ ] **Chord track:** chord sources report `chordOn` / `chordOff` (with root, quality and key) through `onEvent`; the recorder stores them in the tape's `chords` list; the player emits them on schedule, including on every loop, so followers light up (section 9). Decide which tape leads when several have chords.

**Stage 2: arrange**
- [ ] A **song** object: tapes placed on a timeline with a start time, optional loop, gain and mute.
- [ ] A **shared transport** (play, stop, position) so a new take lines up with the tapes playing during it, plus a small latency-offset setting.
- [ ] **Tempo and click track** (new `click.js`, see section 9): BPM and beats per bar, accented beat 1, count-in before recording, played outside the recorded audio. Bars on the timeline and snap when placing clips. Port any features worth keeping from your Android metronome.
- [ ] Save and load the whole **song as one `.json`**.

**Stage 3: audio export**
- [ ] **Export song audio:** one button that plays the song from the start through the audio recorder, adds a short tail so reverb and echo ring out, then offers Keep or Discard.
- [ ] Later: exact offline rendering to WAV (needs the engine change in B).

**Stage 4: sharing (later)**
- [ ] Decide how songs and tapes are shared from the site; see section 9.

## 9. Tapes, arranging and audio export (design, proposed)

### What you want to be able to do
1. Record a tape from one instrument (say, chords and notes from the wheel), **only when you press Record**.
2. Later, play another instrument (a piano) over that tape and record it as a second tape. Later still, add drums.
3. **Arrange** the tapes so they line up in time, and play them together as a song.
4. Capture the combined result as an **audio recording**.

One instrument is open at a time throughout. Tapes of any instrument play alongside it.

### The core idea: record at the engine, not at the instrument

A tape stores **sound-level events**: "play MIDI 64 on this tone at 1.8 s, release it at 2.4 s". It is captured at `synth-engine.js`, because every instrument sends its sound there. Two things follow:

- **A tape plays with no instrument loaded.** The wheel's tape plays while the harmonica is open, with only the engine involved. Layering is just several tapes playing at once.
- **Instruments need no recording code.** They only have to follow section 6, item 3: all sound through `noteOn`, `hold` / `release`, `voice` (and `drum`, once it exists).

Recording each instrument's own events (such as the wheel's `chordOn`) would need every instrument loaded in a hidden mode to play its tapes, so it is kept as an optional later tier (below).

### Tape format (proposed)

```json
{ "format": "instrument-world-tape", "version": 1,
  "name": "Dorian vamp", "instrument": "wheel", "created": "2026-12-01", "length": 12.4,
  "meta": { "root": 2, "scale": "dorian", "bpm": 96 },
  "tones": { "t1": { "name": "Warm Harp", "attack": 0.015, "decay": 1.6, "harmonics": 3, "shimmer": 8 } },
  "events": [
    { "t": 0.00, "type": "pluck",    "midi": 60, "vel": 0.8, "tone": "t1" },
    { "t": 0.52, "type": "holdOn",   "id": 1, "midi": 64, "vel": 0.8, "sustain": 0.6, "tone": "t1" },
    { "t": 1.80, "type": "holdOff",  "id": 1 },
    { "t": 2.00, "type": "voiceOn",  "id": 2, "tone": "t1" },
    { "t": 2.02, "type": "voiceSet", "id": 2, "hz": 440, "level": 0.4, "detune": 0 },
    { "t": 3.10, "type": "voiceOff", "id": 2 },
    { "t": 4.00, "type": "drum",     "name": "kick", "vel": 0.9 }
  ],
  "chords": [
    { "t": 0.00, "type": "chordOn",  "id": 1, "root": 2, "quality": "m7", "key": { "root": 0, "scale": "ionian" } },
    { "t": 1.90, "type": "chordOff", "id": 1 }
  ] }
```

- Times are seconds from the start of the tape. The tone is stored **inside the tape**, so changing your current tone later does not change old tapes.
- Continuous controls (`voiceSet`) are written only when they change, at most about 60 times a second. As a rough estimate, minutes of continuous harmonica playing come to a few hundred KB.
- `chords` is optional and only present when the tape was recorded from a chord instrument (see "Chord track" below).
- `meta` is for display and tempo (`bpm` is filled in when the song had a tempo while recording). Playback does not need it.

### Recording (only when you ask)
- Nothing is recorded unless you press **Record**. The engine's recorder hook is switched on only during a recording, so ordinary playing costs nothing.
- Optional **count-in** (and click, if the song has a tempo) before the take starts.
- While recording, any tapes you chose to hear play on the same clock, so the new take lines up with them automatically.
- Only the live instrument is captured. Tape sound and the shaper's preview keys (`'preview'`) are skipped.
- On Stop, you choose **Keep** or **Discard**. A kept take becomes a new, separate tape tagged with the instrument, and can be downloaded as a `.json` file. The same Keep / Discard step applies to audio recordings (below).

### Playing a tape
`tape.js` (a new file, not written yet) schedules events a fraction of a second ahead of the audio clock (the pattern loop in `index.html` already does this, with a 0.14 s lookahead). Each tape plays on **its own bus names** (for example `tape:1`), so its effects never fight with the live instrument's tone (gap 6). Several tapes play at once, each with its own volume, mute and loop.

### Arranging tapes into a song
A **song** lists tapes placed on a timeline. It is one file that carries its tapes inside it, so a song is a single thing to save and load:

```json
{ "format": "instrument-world-song", "version": 1, "name": "First jam",
  "tempo": { "bpm": 96, "beatsPerBar": 4 },
  "clips": [
    { "tape": "drums-1",  "start": 0.0,  "loopBars": 2, "until": 32.0, "gain": 1.0 },
    { "tape": "chords-1", "start": 0.0,  "gain": 0.8 },
    { "tape": "piano-1",  "start": 20.0, "gain": 1.0, "mute": false }
  ],
  "tapes": { "drums-1": { }, "chords-1": { }, "piano-1": { } } }
```

- A clip's `start` is in seconds; the screen shows bars when the song has a tempo, and can snap placement to bars.
- `loopBars` repeats a short tape (a two-bar drum pattern) until the `until` time.
- Because a tape is events and not audio, it can be **moved, repeated and even tempo-scaled without any loss of quality or change of pitch**.

### Time: does everything need a grid? (recommendation)

**No instrument or tone should be forced onto a grid.** Tapes are always recorded in real time, so a harmonica slide or a loose chord keeps its feel. What a song can have is an **optional tempo**:

- **With a tempo:** the click (and a count-in) guides recording; the timeline shows bars; clips can snap to bars; a short drum pattern can loop. Nothing is changed in what you played.
- **Without a tempo:** everything is free time, and tapes line up by their start times only.
- **Quantizing** (pulling notes onto the grid) is a separate action you choose, applied to a copy of a tape, never done automatically.

How your rhythm-first workflow would run: set a tempo, record the **drum or bass tape to the click**, then play chords or solos over the drum tape. Those later takes do not need the click, because they are played against the drums and lined up on the same clock. The tempo belongs to the **song**, not to each tone.

### Audio recording and export

**Recording audio is independent of tapes.** The audio recorder listens to the engine's final output (`Synth.output`, to-do B), which carries everything that is sounding: the live instrument, any tapes that are playing, or both. So all of these work with the same recorder:
- play an instrument alone and record the audio;
- **play along with tapes and record the mix of both** (what you asked about; it is no harder than recording only while tapes play);
- press play on a song without touching an instrument and record that (this is "export song audio").

It records the sound the page itself makes, not the microphone, so there is no room noise or feedback.

**Tape and audio together:** one Record press can capture the tape (the live instrument only, as `.json`) and the audio (everything you hear) at the same time. When you stop, you choose Keep tape, Keep audio, Keep both, or Discard.

**How it works:** the engine's output also feeds a recording destination (`MediaRecorder` in the browser). **Keep** downloads the file; **Discard** throws it away. It runs in real time, so a 3-minute recording takes 3 minutes. The file format depends on the browser (commonly WebM/Opus in Chrome, and Safari uses MP4/AAC); this is not tested here. For "export song audio" the page adds a short tail after the last event so reverb and echo ring out.

**The click is not recorded.** The click track goes straight to the speakers, bypassing the recorded output, so you hear it but it is not in the audio (an option to include it can be added later).

**Later, exact and fast:** render on an `OfflineAudioContext` to a lossless WAV. This needs the engine change in to-do B (gap 19).

Audio files are large compared with tapes, so they are always **downloaded as files**, never kept inside the browser's small storage.

### Click track (metronome)
- The tempo (BPM) and beats per bar belong to the **song**; the click is optional.
- Proposed as a small separate file, **`click.js`** (`Click`), so any instrument or the main page can use it: start, stop, set tempo, and a **count-in** of a chosen number of bars before a recording starts.
- It schedules each tick slightly ahead of the audio clock on the engine's audio context (the same lookahead method as the pattern loop in `index.html`), so the timing stays steady. Beat 1 of each bar gets an accent. Each tick is a short synthesized sound; no sound files are needed.
- It plays outside the recorded output (see above), and is not part of any tape.
- **About your Android metronome:** that code is not likely to carry over directly, because the timing part (how ticks are scheduled and played) is done differently on the web. Its logic does carry over: tempo to interval, accent on beat 1, and any extras. If it has features you want to keep (accent patterns, subdivisions, tap tempo, particular click sounds), paste it and I will port those features.

### Saving and sharing
Yes, you can save these on your own computer:
- **Save:** the page creates the `.json` and the browser downloads it. This works on a PC and on an Android phone (it lands in the Downloads folder). Songs and single tapes can both be exported.
- **Load:** a file picker opens a `.json` from your computer. Drag and drop on a PC is possible too.
- **Browser storage** (`localStorage` or `IndexedDB`) can hold tapes for convenience, but it is private to that browser and that site, small (about 5 MB for `localStorage`), and wiped when browser data is cleared. Treat exported files as the real copy.
- **Sharing later:** GitHub Pages is static hosting, so it cannot receive uploads from visitors. Options when you get there: put files you choose into the site's repository by hand, a small hosted backend for uploads, or encode a short tape into a shareable link. Nothing in the file format has to change for any of these.

### Chord track: tapes that light up other instruments

Yes: a tape can light up the notes in another instrument. That is what the chord track is for.

- **What it is:** next to its sound events, a tape recorded from a chord instrument (the wheel, the chord board) carries a small `chords` list: which chord was pressed and released, and in which key.
- **Playback:** the tape player already schedules sound events a little ahead of the audio clock. It schedules chord events the same way, and at each one tells the main page. If the open instrument's manifest says `chord: 'follower'`, the main page calls `setKey(root, scale)` and then `setChord(chord)` on it. A strum pad built on `Columns` then lights up that chord's notes. **When a tape loops, its chord events repeat with it.**
- **Rebuilding the chord:** the follower receives a normal chord object, rebuilt from the stored `root` and `quality` with `Scales.chordOf` (to-do M). The key is stored with each chord, so the follower can switch to the tape's key.
- **Press and release:** `chordOff` is recorded too, so "highlight only while the chord is held" (a `Theme` setting) works from a tape as well.
- **How it is recorded:** sound is captured at the engine, but the engine only knows notes, not chords. So chord instruments report their chords through `onEvent`, and the recorder collects them while Record is on. This is the only recording-related duty an instrument has; everything else is still automatic.
- **Why it is separate from the sound events:** sound events let a tape play with *no instrument open*. The chord track lets a tape *drive* the instrument that is open. Both are small.
- **Limits:** only tapes recorded from chord instruments have chords (a drum tape has none). If two playing tapes both have chord tracks, the main page needs a rule for which one drives the follower; the proposal is a "lead tape" that you pick, defaulting to the most recently started.
- **Possible extra:** the main page could show a strip of the current and next chord names.

### Optional later tier: instrument-level events
The wheel's `chordOn` / `noteOn` events (and similar events from other instruments) could be stored alongside a tape. That would allow replaying in a different key or tone, or driving the instrument's display. It is not needed for the first version.

### What this design cannot do (yet)
- **Replay is sound only.** A tape does not show the instrument's picture while it plays.
- **Anything outside the engine is not recorded.** Today that means the Fret Strum's held chords and the harmonica (gap 17). Both are fixed by moving them onto `Synth.voice` (to-do B, G, H).
- **Drums need new engine voices** (gap 18). Until then a drum kit cannot make real drum sounds, and a drum tape cannot exist.
- **The harmonica's breath filter and breath noise live in the instrument,** so a harmonica tape would lose them unless `Synth.voice` also takes `filterHz` and `noise` controls (to-do B).
- **No key or tone changes after recording** unless the optional second tier is added. (Tempo and position changes are fine.)

### Decisions (confirmed)
1. **Timing:** tapes are recorded in real time; a song may have an optional tempo and click.
2. **Audio:** recorded in real time from the engine's output, with or without tapes playing, so you can play along and record the mix. Exact WAV rendering is left for later.
3. **Keep or Discard** after stopping, for both tapes and audio.

## 10. Planned work and ideas

Status below is copied from your earlier hub page and is not re-checked against code.

- **Instrument World** (main page): opens one instrument at a time (decided), with a menu of replay tapes alongside.
- **Tapes, songs and audio export:** designed in section 9, in four stages (record and play over, arrange, audio export, sharing). Later idea: a 2D world to walk around and find instruments and tapes.
- **Instruments:** Jazz Wheel (working), Chord Board (planned, section 5), Fret Strum (working, needs separating), Piano layout (working, inside the shaper), Tonnetz Player (prototype), ThumbsHarp (working and published on GitHub Pages; reviewed in section 5), Web Audio Synth (the older prototype), Drum kit (idea).
- **Shaper wishes:** harmonic decay and filter envelope, drawable harmonic spectrum, vibrato and glide.
- **Wheel wishes:** change mode from the interface, mirror option, portrait play.
- **Fret Strum wishes:** make it self-contained, auto-play / capture-and-loop pattern, blues scale note grid.

## 11. About `hub.html`

The hub was a data-driven overview page. It is replaced by this document, which is plain text you can edit in any editor. Everything useful from the hub (statuses, history, wishes) is carried into sections 2, 7 and 10. Keep the old file if you want its version history (v7 to v13 notes), but this blueprint is now the source of truth.

## 12. How to keep this document up to date

- **Change a file's public interface** (a function, option, event or data shape): update that file's section in 5 and any matching entry in 4. Then update the examples.
- **Add a file:** add a row to the index in 2, a section in 5, and a line in the dependency map in 3.
- **Close a gap:** delete it from 7.
- Update **"Last reviewed"** at the top.
- When asking an AI for help on one part, paste the **File Index (section 2)** plus the section for that file, and attach the real file.
