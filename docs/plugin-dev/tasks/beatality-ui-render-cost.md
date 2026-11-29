# Task · Beatality: cut the UI's main-thread cost while playing

For the Claude Code session in `zhirnovcodes/Beatality`. Lands as its own change and release (`daw-build-<n>`, after `daw-build-12`).

No ivandaw-core change needed. Only Beatality's web UI layer changes, not the core, the WASM, the processor's audio or any timing maths.

## Why

On phones, ivan-daw stutters while it plays: panning the canvas drops to about 7 fps and notes land late. Beatality's UI causes most of it.

Measured in ivan-daw on 2026-11-29 with the preset `AllInstruments` in mobile mode. Chrome with phone emulation and the CPU slowed 6×, finger-panning while recording a trace:

| | Frame time while panning | Main-thread JavaScript |
| --- | --- | --- |
| Stopped | 16.7 ms (60 fps) | ~10 s |
| Playing | 150 ms (~7 fps) | ~100 s |

While playing, about 85% of that JavaScript is Beatality's UI: Preact's render queue, the microtasks it schedules, and `node.port.onmessage`. The synths' meters, ivan-daw's canvas and its scheduler are each under a few percent.

The preset has two Beatality instances. Each one's processor posts a `snapshot` about 30 times a second (`blocksPerSnapshot = round(sampleRate / 128 / 30)`), so the page gets about 58 a second. Each one:

1. builds a fresh snapshot object with new `names` and `missing` arrays (`registry.list()`, `registry.missingList()`), even when no track changed;
2. calls the UI's `show()`. Its check skips the update only when the tracks *and* the playhead are unchanged. While playing, the playhead moves on almost every snapshot, so it falls through to `notify()`;
3. `notify()` calls every listener, so the whole UI tree re-renders. Only the playhead actually moved.

It costs more than the numbers above suggest. ivan-daw schedules notes on the same main thread with a 100 ms lookahead. A 150 ms frame means the next notes are booked too late, so the whole mix goes out of time, not just Beatality.

On mobile ivan-daw covers Beatality's window (`mobileCover: true`), so that work goes into a UI nobody can see or touch.

## What to change

### 1. A playhead move re-renders only the playhead

Split what moves every frame from what changes rarely:

- **Fast state:** `playhead`, `playSlot`, `playTrack`, `peak`. Give these their own small store or signal. Only the components that draw them (the playhead line, the highlighted slot or track, a meter if there is one) subscribe to it.
- **Slow state:** tracks (names, missing), `playing`, `sliceExp`, `loopBeats`, `bpm`. These go through the current store and `notify()`, and only when one of them really changes.

The current `show()` merges both. Keep its comparison for the slow state. A playhead-only change must not call the full `notify()`.

### 2. No new arrays when nothing changed

Don't rebuild `names` and `missing` on every snapshot. Keep the arrays from the last time the registry changed and reuse them, so identity checks (`===`, `memo`) work. A new array only when a track is added, removed, renamed or goes missing.

### 3. At most one UI update per animation frame

Snapshots arrive off-beat with the screen. Keep only the latest one and apply it in `requestAnimationFrame`, so two snapshots inside one frame cost one update.

`requestAnimationFrame` doesn't run while the page is hidden, so this also stops UI work on a locked phone. On a hidden page, keep only the latest snapshot and apply it when the page shows again.

### 4. Skip work when the UI can't be seen

When the plugin's root element is off-screen, skip the fast-state updates, and apply the latest one when it comes back. Use an `IntersectionObserver` on the root element. It accounts for ivan-daw's camera transforms.

Don't depend on ivan-daw's DOM or class names (`ivd-covered` and the like). A covered window counts as visible. Items 1–3 make that case cheap.

### Not this task

- The snapshot *rate* from the processor stays as it is. The playhead must stay smooth. The fix is making each update cheap, not sending fewer.
- Don't touch `controls` messages. They already only go out when `bt_controls_changed` is set, and none came in during the measurement.

## Targets

On a desktop Chrome with the CPU slowed 6× (DevTools → Performance → CPU: 6× slowdown), playing with the UI untouched:

1. **Fewer full renders:** at most one full UI render per slow-state change. Zero while only the playhead moves.
2. **Cheap playhead updates:** each frame's Beatality script under 2 ms (Performance panel, Bottom-Up, grouped by URL).
3. **No new arrays:** the `names` and `missing` arrays passed to the UI keep the same identity between snapshots when no track changed.

## Tests (Vitest)

1. **Playhead-only snapshots don't notify the slow listeners.** Feed the UI store 30 snapshots that differ only in `playhead`: the full-UI listener fires 0 times, the playhead listener fires.
2. **A track change notifies once.** One snapshot with a renamed track: the full-UI listener fires once.
3. **Stable arrays.** Two snapshots with the registry unchanged hand the UI the same `names` and `missing` arrays (`toBe`, not `toEqual`).
4. **One update per frame.** With a fake `requestAnimationFrame`, three snapshots before one frame apply only the last one, once.
5. **Hidden page.** While hidden, snapshots are kept, not applied. On show, the latest one is applied once.
6. **Existing UI tests still pass.**

## Check in the plugin's own dev page

Open Beatality's dev page, load a few samples and press Play. Then:

1. Record 5 s in the Performance panel with 6× CPU slowdown. Expect: Beatality's script per frame well under the 2 ms target, and no long tasks from it.
2. Expect the playhead to move as smoothly as before, and the highlighted slot and track to change on time.
3. Expect randomise, chaos, add and remove sample to update the UI as before.

## Release

1. Ship as the next `daw-build-<n>` release, as usual.
2. Tell Ivan the release number. ivan-daw moves the pin in its own commit (`beatality: pin daw-build-<n> (cheap UI updates while playing)`), after a localhost check.

## What Ivan should hear and see

In ivan-daw, open `http://localhost:5173/?mode=dev&preset=AllInstruments&mobile=true`, press Play and pan around with the mouse. Then on the phone:

1. While playing, panning should be about as smooth as when stopped.
2. While panning, notes should no longer land late.
3. The Beatality playhead and highlights should look the same as before.
