# Task · Brimstone Bass: cut the audio-thread cost while playing

For the Claude Code session in `zhirnovcodes/brimstone-bass`. Lands as its own change and release (`daw-build-<n>`, after `daw-build-12`).

No ivandaw-core change needed. The sound must stay the same: same samples, same effects, same character. Only how much CPU it takes changes.

Axolotl Pad shares this engine (same processor, `ap_` instead of `bb_`) and gets the same task (`axolotl-audio-cost.md`). If a fix lives in shared engine code, land it once and tell Ivan, so both plugins can take it.

## Why

On phones, ivan-daw crackles while the preset `AllInstruments` plays. Its plugins together need more than the phone's audio thread can deliver in time, and Brimstone is the second biggest share of that.

Measured in ivan-daw on 2026-11-29 and 2026-11-30, desktop Chrome, 48 kHz. The metric is the Chrome trace event `AudioWorkletProcessor::Process (author script execution)` (category `disabled-by-default-audio-worklet`) over 5 s. That's all JavaScript and WASM time inside `process()`.

| In the preset | Share of the audio thread |
| --- | --- |
| Brimstone, transport stopped | 3% |
| **Brimstone, playing** (Choko Arpegio feeds it) | **17%** (≈ 0.46 ms per 128-frame block) |
| Axolotl Pad, playing | 25% |
| All plugins, playing | 60% |

A 128-frame block at 48 kHz has 2.67 ms. A phone CPU is about 2–4× slower than this desktop, so 60% here means more than 100% there.

**The cost isn't mostly voices.** Brimstone's meter messages show it playing **0.8 voices on average (max 2)** in this preset. Axolotl plays 6.5 on average with only half again Brimstone's cost. So most of Brimstone's 17% is work that runs while sound is playing whatever the voice count. Most likely suspects, in order (not yet confirmed, finding out is step 1):

1. **The effect chains.** Each of the two oscillators has its own filter → reverb → delay (`fxOrder: [[2,0,1],[2,0,1]]`), so four time-based effects per instance. Reverb is usually the most expensive effect in a synth.
2. **Effects that run at 0% mix.** In this preset, oscillator 1 has `reverbDw1: 0` and `delayDw1: 0`. If those still process every sample, that's pure waste.
3. **Per-sample work that could be per block,** for example LFOs, envelopes or filter coefficients recalculated every sample.
4. **Build flags:** not `-O3`, no `-msimd128`, assertions left on.

The JavaScript in `processor.js` is not the issue: it sorts a few events, calls `bb_process` once and runs a 128-sample peak loop.

## What to do

### 1. Measure where the time goes (before changing anything)

Write a small benchmark that runs the WASM outside the browser (Node, or a native build of the engine) and times `bb_process` over 10 s of 128-frame blocks at 48 kHz. Use the preset's settings below. Report the time per block for:

- the preset as is, with one note held, then with two notes overlapping;
- the same with all effects off (every `*Dw` at 0);
- each effect alone: filter only, reverb only, delay only;
- oscillator 2 off.

Put the table in the PR. That table decides what to change. If the cost isn't where this task guesses, follow the numbers.

### 2. Fix what the numbers point at

Likely fixes, depending on what step 1 shows:

- **Skip an effect whose mix is 0,** and skip a time-based effect once both its input and its tail are silent. Resume without a click when either changes, with a short fade.
- **A cheaper reverb with the same sound,** or one shared reverb per instance fed by both oscillators, if that sounds the same. Check by ear against the current build.
- **Move slow-changing work to block or sub-block rate:** LFOs, envelope curves and filter coefficients every 16–32 samples, with smoothing so nothing zippers.
- **Build:** `-O3`, `-msimd128` where it helps, no assertions in the release build.

### Not this task

- No change to presets, parameter ranges, samples or the UI.
- Don't lower quality by default. A "light" mode is a separate decision for Ivan.

## Targets

1. **Playing:** ≤ 5% of the audio thread in the ivan-daw measurement above, or ≤ 0.13 ms per 128-frame block in the benchmark, desktop. That's down from 17% / ≈ 0.46 ms.
2. **Stopped:** no higher than today's 3%.
3. **Same sound:** a render of the benchmark's 10 s before and after should match closely. Any difference must be inaudible, and Ivan decides by ear.

## Tests

1. **Benchmark in the repo** (a script, not a CI gate): it prints the step-1 table, so before and after can be compared.
2. **Silence skip:** with every effect's mix at 0, a held note's output matches the dry oscillator output (within float error).
3. **Tails still ring:** after a note-off, reverb and delay tails decay as before and stop at silence. No cut-off, no click when the effect wakes up again.
4. **Mix change while playing:** moving a `*Dw` from 0 to 0.5 mid-note fades the effect in without a click.
5. **Existing tests still pass.**

## Settings used in the measurement

Brimstone's state in ivan-daw's preset `AllInstruments` (mobile), from `apps/daw/public/presets/allinstruments.mobile.json`, node `n9`:

```json
{"filterDw1": 0.99375, "filterPos1": 0.7, "reverbDw1": 0, "reverbFeedback1": 0.2, "delayDw1": 0, "delayTime1": 0.6360577,
 "filterDw2": 0.5375, "filterPos2": 0.75625, "reverbDw2": 0.3, "reverbFeedback2": 0.2, "delayDw2": 0.2, "delayTime2": 0.6923077,
 "oscMix": 0.3875, "lfo1Amp": 0.3875, "lfo1Time": 0.6236842, "lfo2Amp": 0, "lfo2Time": 0.4736842,
 "lfo1Type": 3, "lfo1Map": 1, "lfo1Sync": 1, "lfo1Retrig": 0, "lfo1Offset": 0,
 "lfo2Type": 2, "lfo2Map": 7, "lfo2Sync": 1, "lfo2Retrig": 0, "lfo2Offset": 0,
 "osc1On": 1, "osc1Sample": 0, "osc1Vol": 1, "osc1Pan": 0, "osc2On": 1, "osc2Sample": 2, "osc2Vol": 1, "osc2Pan": 0,
 "osc1Attack": 0, "osc1Release": 0, "osc2Attack": 0, "osc2Release": 0,
 "unisonValue": 0.15, "unisonVoices": 0, "mixType": 1,
 "lfo3Amp": 0, "lfo3Time": 0.4736842, "lfo3Type": 2, "lfo3Map": 12, "lfo3Sync": 1, "lfo3Retrig": 0, "lfo3Offset": 0,
 "osc1Oct": -3, "osc2Oct": -2, "osc1Detune": 0, "osc2Detune": 0,
 "osc1Sustain": 0.45446, "osc1Decay": 0.06459, "osc2Sustain": 0.59741, "osc2Decay": 0.1}
```

`fxOrder: [[2, 0, 1], [2, 0, 1]]`, 120 BPM. Notes come from Choko Arpegio: mostly one at a time, sometimes two overlapping.

## Release

1. Ship as the next `daw-build-<n>` release, as usual.
2. Tell Ivan the release number and the before/after benchmark table. ivan-daw moves the pin in its own commit (`brimstone-bass: pin daw-build-<n> (lighter DSP)`), after a localhost check.

## What Ivan should hear

In ivan-daw, open `http://localhost:5173/?mode=dev&preset=AllInstruments`, press Play and compare with the previous build:

1. The bass sounds the same: same tone, same reverb and delay tails.
2. On the phone, `AllInstruments` crackles less. The full fix needs Axolotl's task too.
