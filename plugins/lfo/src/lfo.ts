// The LFO's logic, free of the browser: the clock and the ticker are injected, so Vitest drives it.
// Design: docs/v1.1-tech-design.md, "5. LFO". Raised cosine, 0..1, sent as `automation` on `out`.
// Controls (params.ts): Shape, Amplitude -1..1, Sync on/off, Freq (period: 1/16..16 beats synced, 0.1..10 s free).
// Synced: phase = beat / period, from the transport anchor, so it stays locked after loops and tempo
// changes. Free: phase accumulates in seconds, so a Freq change never jumps.

import { type Anchor, beatAt, type PluginEvent } from 'ivandaw-core';
import {
  ampOf,
  clamp01,
  DEFAULTS,
  isParam,
  type ParamId,
  periodBeats,
  periodSeconds,
  type Shape,
  shapeOf,
  syncOn,
  type Values,
} from './params';

/** The default synced period: one bar of 4/4. */
export const PERIOD_BEATS = 4;
/** Each value is stamped this far ahead of the tick that makes it, so it lands smoothly. */
export const AHEAD = 0.025;

/** 0 at phase 0, 1 half way, back to 0 at phase 1: a raised cosine. */
export function shape(phase: number): number {
  return 0.5 - 0.5 * Math.cos(2 * Math.PI * phase);
}

const frac = (x: number): number => x - Math.floor(x);

/** Integer hash -> gradient in -1..1 (deterministic, so a synced Random repeats with the song). */
function gradient(cell: number): number {
  let h = (cell | 0) ^ 0x9e3779b9;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  h ^= h >>> 16;
  return ((h >>> 0) / 0xffffffff) * 2 - 1;
}

/** 1D gradient (Perlin) noise, 0..1: 0.5 on every whole phase, smooth in between. */
export function perlin(phase: number): number {
  const i = Math.floor(phase);
  const f = phase - i;
  const fade = f * f * f * (f * (f * 6 - 15) + 10);
  const a = gradient(i) * f;
  const b = gradient(i + 1) * (f - 1);
  return clamp01(0.5 + a + fade * (b - a));
}

/** Every shape is 0..1 over one cycle (phase 0..1). Sine and Triangle start at 0 and peak half way. */
export function shapeAt(kind: Shape, phase: number): number {
  switch (kind) {
    case 'sine':
      return shape(phase);
    case 'triangle': {
      const f = frac(phase);
      return f < 0.5 ? 2 * f : 2 - 2 * f;
    }
    case 'saw':
      return frac(phase);
    case 'revsaw':
      return 1 - frac(phase);
    case 'random':
      return perlin(phase);
  }
}

/** The shape at a beat, for a period in beats (default one bar). */
export function wave(beat: number, period = PERIOD_BEATS): number {
  return shape(beat / period);
}

/** Amplitude around the middle: 1 = the shape itself, 0 = flat 0.5, -1 = upside down. */
export function scaled(value: number, amp: number): number {
  return clamp01(0.5 + amp * (value - 0.5));
}

export type Ticker = { stop(): void };

export interface LfoDeps {
  /** AudioContext seconds. */
  now(): number;
  createTicker(ms: number, tick: () => void): Ticker;
  tickMs: number;
  emit(e: PluginEvent): void;
  /** A parameter changed through `schedule` (host, ARM link) or `set`. */
  onChange?(id: ParamId, value: number): void;
}

export interface Lfo {
  /** Plugin `schedule()` input: transport events and `automation` for amp / sync / freq. */
  schedule(events: PluginEvent[]): void;
  /** Sets one normalized parameter at `time` (the UI). */
  set(id: ParamId, value: number, time: number): void;
  value(id: ParamId): number;
  dispose(): void;
}

export function createLfo(deps: LfoDeps): Lfo {
  const values: Values = { ...DEFAULTS };
  let anchor: Anchor | null = null;
  let ticker: Ticker | null = null;
  /** The time of the last value sent; values never go back in time. */
  let lastTime = Number.NEGATIVE_INFINITY;
  /** Free mode: the phase at `freeTime`, carried forward tick by tick. */
  let freePhase = 0;
  let freeTime = 0;
  /** The phase of the last value sent (held while stopped, carried over a Sync switch). */
  let phase = 0;

  const playing = () => anchor?.state.playing === true;

  const phaseAt = (t: number): number => {
    if (!anchor) return phase;
    if (syncOn(values.sync)) return beatAt(t, anchor) / periodBeats(values.freq);
    const p = freePhase + Math.max(0, t - freeTime) / periodSeconds(values.freq);
    // Kept whole (not mod 1): Random needs the cycle number to pick its next gradient.
    freePhase = p;
    freeTime = t;
    return p;
  };

  const send = (time: number, ph: number) => {
    if (time <= lastTime) return;
    lastTime = time;
    phase = ph;
    const value = scaled(shapeAt(shapeOf(values.shape), ph), ampOf(values.amp));
    deps.emit({ type: 'automation', time, id: 'out', value, port: 'out' });
  };

  const tick = () => {
    if (!playing()) return;
    const t = deps.now() + AHEAD;
    send(t, phaseAt(t));
  };

  const stopTicker = () => {
    ticker?.stop();
    ticker = null;
  };

  const setParam = (id: ParamId, raw: number, time: number) => {
    const v = clamp01(raw);
    const wasSync = syncOn(values.sync);
    values[id] = v;
    deps.onChange?.(id, v);
    // Sync switched: free mode picks up from the phase it was at, so the wave does not jump.
    if (id === 'sync' && wasSync !== syncOn(v)) {
      freePhase = phase;
      freeTime = Math.max(time, lastTime);
    }
    // Stopped: the held value follows Amplitude at once. Playing: the next tick picks it up.
    if (!playing()) send(Math.max(time, lastTime + 1e-6), phase);
  };

  return {
    schedule(events) {
      for (const e of events) {
        if (e.type === 'automation' && isParam(e.id)) {
          setParam(e.id, e.value, e.time);
          continue;
        }
        if (e.type !== 'transport') continue;
        const wasPlaying = playing();
        anchor = { state: e.state, time: e.time };
        if (e.state.playing) {
          // Free mode starts each play at phase 0, like the synced wave on the bar line.
          if (!wasPlaying) {
            freePhase = 0;
            freeTime = e.time;
          }
          if (!ticker) ticker = deps.createTicker(deps.tickMs, tick);
          tick();
        } else {
          stopTicker();
          // Stopped or paused: hold the value. Synced: at that beat; free: where it was.
          const ph = syncOn(values.sync) ? e.state.beat / periodBeats(values.freq) : phase;
          send(Math.max(e.time, lastTime + 1e-6), ph);
        }
      }
    },
    set: (id, value, time) => setParam(id, value, time),
    value: (id) => values[id],
    dispose() {
      stopTicker();
      anchor = null;
    },
  };
}
