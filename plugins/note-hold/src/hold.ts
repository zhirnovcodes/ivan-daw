// Note hold's logic, free of the browser: one C1 held while the transport plays and Play is on.
// Design: docs/v1.1-tech-design.md, "3. Note hold".
// 2026-12-05: one Play toggle replaces Note / Stop / Run next bar.
//   Transport stopped: a press flips Off <-> On; On starts the note on the next Play.
//   Added while the song plays: Waiting.
//   Transport playing: Off -> Waiting (until the next bar line, then On); Waiting or On -> Off.

import {
  type Anchor,
  beatsIn,
  isAllOff,
  LOOKAHEAD,
  lookaheadWindow,
  NOTE,
  noteOff,
  noteOn,
  type PluginEvent,
  TICK_MS,
  timeAt,
} from 'ivandaw-core';

export const VELOCITY = 100;
export const NOTE_HELD = NOTE.C1;

export type PlayState = 'off' | 'waiting' | 'on';

export type Ticker = { stop(): void };

export interface HoldDeps {
  emit(e: PluginEvent): void;
  /** The AudioContext clock. */
  now(): number;
  /** `createTicker` from ivandaw-core in the plugin; a fake in tests. */
  createTicker(ms: number, tick: () => void): Ticker;
  /** The toggle changed, by a press or by itself on the bar line or a transport stop. */
  onState?(s: PlayState): void;
  /** True when the plugin is added while the song plays: it starts Waiting for the next bar. */
  addedWhilePlaying?: boolean;
}

export interface Hold {
  /** Plugin `schedule()` input: transport and CC 123 / 120. */
  schedule(events: PluginEvent[]): void;
  /** The Play button, pressed at `time`. */
  press(time: number): void;
  state(): PlayState;
  /** Sets Off / On directly (restoring state). Ignored while the transport plays. */
  setOn(on: boolean): void;
  /** Closes a held note at `time`. */
  dispose(time: number): void;
}

/** Bar lines are every `numerator` beats, as in the transport display. */
const isBarLine = (beat: number, numerator: number): boolean =>
  Math.abs(beat / numerator - Math.round(beat / numerator)) < 1e-9;

export function createHold(deps: HoldDeps): Hold {
  let state: PlayState = deps.addedWhilePlaying ? 'waiting' : 'on';
  let held = false;
  let anchor: Anchor | null = null;
  let ticker: Ticker | null = null;

  const playing = () => anchor?.state.playing === true;

  const on = (time: number) => {
    if (held) return;
    held = true;
    deps.emit({ type: 'midi', time, bytes: noteOn(NOTE_HELD, VELOCITY) });
  };
  const off = (time: number) => {
    if (!held) return;
    deps.emit({ type: 'midi', time, bytes: noteOff(NOTE_HELD) });
    held = false;
  };

  const stopTicker = () => {
    ticker?.stop();
    ticker = null;
  };
  const set = (s: PlayState) => {
    if (state === s) return;
    state = s;
    if (s === 'waiting') {
      if (ticker === null) ticker = deps.createTicker(TICK_MS, tick);
    } else {
      stopTicker();
    }
    deps.onState?.(s);
  };

  /** Books the next bar line once it comes into the lookahead window. */
  function tick() {
    if (state !== 'waiting' || !anchor?.state.playing) return;
    const a = anchor;
    const bar = beatsIn(lookaheadWindow(deps.now(), LOOKAHEAD), a).find((b) =>
      isBarLine(b, a.state.numerator),
    );
    if (bar === undefined) return;
    on(timeAt(bar, a));
    set('on');
  }

  const onTransport = (e: Extract<PluginEvent, { type: 'transport' }>) => {
    anchor = { state: e.state, time: e.time };
    if (e.state.playing) {
      if (state === 'on') on(e.time);
      else if (state === 'waiting' && ticker === null) ticker = deps.createTicker(TICK_MS, tick);
    } else {
      off(e.time);
      // Waiting has no next bar line while stopped: it becomes On, for the next Play.
      if (state === 'waiting') set('on');
    }
  };

  return {
    schedule(events) {
      for (const e of events) {
        if (e.type === 'transport') onTransport(e);
        else if (e.type === 'midi' && isAllOff(e.bytes)) off(e.time);
      }
    },
    press(time) {
      if (state !== 'off') {
        off(time);
        set('off');
      } else {
        set(playing() ? 'waiting' : 'on');
      }
    },
    state: () => state,
    setOn(v) {
      if (!playing()) set(v ? 'on' : 'off');
    },
    dispose(time) {
      stopTicker();
      off(time);
    },
  };
}
