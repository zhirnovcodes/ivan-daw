# Task · Axolotl Pad: cut the audio-thread cost while playing

For the Claude Code session in `zhirnovcodes/axolotl-pad`. Lands as its own change and release (`daw-build-<n>`, after `daw-build-18`).

No ivandaw-core change needed. The sound must stay the same: same samples, same effects, same character. Only how much CPU it takes changes.

Brimstone Bass shares this engine (same processor, `bb_` instead of `ap_`) and gets the same task (`brimstone-audio-cost.md`). If a fix lives in shared engine code, land it once and tell Ivan, so both plugins can take it.

## Why

On phones, ivan-daw crackles while the preset `AllInstruments` plays. Its plugins together need more than the phone's audio thread can deliver in time, and **Axolotl is the biggest single share.**

Measured in ivan-daw on 2026-11-29 and 2026-11-30, desktop Chrome, 48 kHz. The metric is the Chrome trace event `AudioWorkletProcessor::Process (author script execution)` (category `disabled-by-default-audio-worklet`) over 5 s. That's all JavaScript and WASM time inside `process()`.

| In the preset | Share of the audio thread |
| --- | --- |
| Axolotl, transport stopped | 3% |
| **Axolotl, playing** (Banana Chords feeds it) | **25%** (≈ 0.66 ms per 128-frame block) |
| Brimstone Bass, playing | 17% |
| All plugins, playing | 60% |

A 128-frame block at 48 kHz has 2.67 ms. A phone CPU is about 2–4× slower than this desktop, so 60% here means more than 100% there.

**Voices and effects both count.** Axolotl's meter messages show **6.5 voices on average (max 8)**: chords from Banana Chords, with releases overlapping. But Brimstone, same engine, costs 17% with only 0.8 voices. So a large part is work that runs while sound plays whatever the voice count, and the rest grows with voices. Most likely suspects (not yet confirmed, finding out is step 1):

1. **The effect chains.** Each of the two oscillators has its own filter → reverb → delay (`fxOrder: [[2,0,1],[2,0,1]]`), so four time-based effects per instance. Reverb is usually the most expensive effect in a synth. In this preset every effect has a mix above 0.
2. **Per-voice work:** with 6–8 voices × 2 oscillators, anything per voice per sample adds up. Check the sample interpolation, a per-voice filter if there is one, and per-voice LFO or envelope maths.
3. **Per-sample work that could be per block,** for example three LFOs, envelopes or filter coefficients recalculated every sample.
4. **Build flags:** not `-O3`, no `-msimd128`, assertions left on.

The JavaScript in `processor.js` is not the issue: it sorts a few events, calls `ap_process` once and runs a 128-sample peak loop.

## What to do

### 1. Measure where the time goes (before changing anything)

Write a small benchmark that runs the WASM outside the browser (Node, or a native build of the engine) and times `ap_process` over 10 s of 128-frame blocks at 48 kHz. Use the preset's settings below. Report the time per block for:

- the preset as is with 1, 4 and 8 notes held (that gives the per-voice cost and the fixed part);
- 4 notes with all effects off (every `*Dw` at 0);
- 4 notes with each effect alone: filter only, reverb only, delay only;
- 4 notes with oscillator 2 off.

Put the table in the PR. That table decides what to change. If the cost isn't where this task guesses, follow the numbers.

### 2. Fix what the numbers point at

Likely fixes, depending on what step 1 shows:

- **A cheaper reverb with the same sound,** or one shared reverb per instance fed by both oscillators, if that sounds the same. Check by ear against the current build.
- **Skip an effect whose mix is 0,** and skip a time-based effect once both its input and its tail are silent. Resume without a click, with a short fade.
- **Cheaper voices:** hoist anything that doesn't change per sample out of the voice loop; free a voice as soon as its release is inaudible (below about −90 dB).
- **Move slow-changing work to block or sub-block rate:** LFOs, envelope curves and filter coefficients every 16–32 samples, with smoothing so nothing zippers.
- **Build:** `-O3`, `-msimd128` where it helps, no assertions in the release build.

### Not this task

- No change to presets, parameter ranges, samples or the UI.
- No voice limit below what the plugin allows today, and no lower quality by default. A "light" mode is a separate decision for Ivan.

## Targets

1. **Playing:** ≤ 8% of the audio thread in the ivan-daw measurement above, or ≤ 0.2 ms per 128-frame block in the benchmark with 6–8 voices, desktop. That's down from 25% / ≈ 0.66 ms.
2. **Stopped:** no higher than today's 3%.
3. **Same sound:** a render of the benchmark's 10 s before and after should match closely. Any difference must be inaudible, and Ivan decides by ear.

## Tests

1. **Benchmark in the repo** (a script, not a CI gate): it prints the step-1 table, so before and after can be compared.
2. **Silence skip:** with every effect's mix at 0, held notes' output matches the dry oscillator output (within float error).
3. **Tails still ring:** after the last note-off, reverb and delay tails decay as before and stop at silence. No cut-off, no click when the effect wakes up again.
4. **Voice freeing:** a released voice stops being processed once inaudible, and the active voice count drops to 0 after the tail.
5. **Existing tests still pass.**

## Settings used in the measurement

Axolotl's state in ivan-daw's preset `AllInstruments` (mobile), from `apps/daw/public/presets/allinstruments.mobile.json`, node `n7`:

```json
{"filterDw1": 0.5875, "filterPos1": 0.7125, "reverbDw1": 0.74375, "reverbFeedback1": 0.375, "delayDw1": 0.2, "delayTime1": 0.6923077,
 "filterDw2": 0.68125, "filterPos2": 0.275, "reverbDw2": 0.51875, "reverbFeedback2": 0.2, "delayDw2": 0.875, "delayTime2": 0.6485577,
 "oscMix": 0.5, "lfo1Amp": 0.65, "lfo1Time": 0.8236842, "lfo2Amp": 0.35, "lfo2Time": 0.9424342,
 "lfo1Type": 2, "lfo1Map": 1, "lfo1Sync": 1, "lfo1Retrig": 0, "lfo1Offset": 0,
 "lfo2Type": 2, "lfo2Map": 7, "lfo2Sync": 1, "lfo2Retrig": 0, "lfo2Offset": 0,
 "osc1On": 1, "osc1Sample": 0, "osc1Vol": 1, "osc1Pan": 0, "osc2On": 1, "osc2Sample": 3, "osc2Vol": 1, "osc2Pan": 0,
 "osc1Attack": 0.3, "osc1Release": 0.3, "osc2Attack": 0.3, "osc2Release": 0.3,
 "unisonValue": 0.15, "unisonVoices": 0, "mixType": 1,
 "lfo3Amp": 0.78125, "lfo3Time": 1, "lfo3Type": 2, "lfo3Map": 12, "lfo3Sync": 1, "lfo3Retrig": 0, "lfo3Offset": 0,
 "osc1Oct": 0, "osc2Oct": 0, "osc1Detune": 0, "osc2Detune": 0}
```

`fxOrder: [[2, 0, 1], [2, 0, 1]]`, 120 BPM. Notes come from Banana Chords: 3–4-note chords with overlapping releases.

## Release

1. Ship as the next `daw-build-<n>` release, as usual.
2. Tell Ivan the release number and the before/after benchmark table. ivan-daw moves the pin in its own commit (`axolotl-pad: pin daw-build-<n> (lighter DSP)`), after a localhost check.

## What Ivan should hear

In ivan-daw, open `http://localhost:5173/?mode=dev&preset=AllInstruments`, press Play and compare with the previous build:

1. The pad sounds the same: same tone, same reverb and delay tails, chords releasing as before.
2. On the phone, `AllInstruments` crackles less. The full fix needs Brimstone's task too.
