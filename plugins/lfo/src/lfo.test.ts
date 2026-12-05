import type { PluginEvent, TransportState } from 'ivandaw-core';
import { describe, expect, it } from 'vitest';
import { AHEAD, createLfo, PERIOD_BEATS, perlin, shape, shapeAt, wave } from './lfo';

const state = (playing: boolean, beat: number, bpm = 120): TransportState => ({
  playing,
  bpm,
  beat,
  numerator: 4,
  denominator: 4,
  loop: null,
});

function setup() {
  let now = 0;
  let tick: (() => void) | null = null;
  let tickers = 0;
  const out: Extract<PluginEvent, { type: 'automation' }>[] = [];
  const lfo = createLfo({
    now: () => now,
    tickMs: 25,
    createTicker(_ms, t) {
      tick = t;
      tickers++;
      return {
        stop: () => {
          tick = null;
        },
      };
    },
    emit: (e) => {
      if (e.type === 'automation') out.push(e);
    },
  });
  return {
    lfo,
    out,
    tickers: () => tickers,
    /** Advances the clock in 25 ms ticks. */
    run(seconds: number) {
      const steps = Math.round(seconds / 0.025);
      for (let i = 0; i < steps; i++) {
        now += 0.025;
        tick?.();
      }
    },
  };
}

describe('wave', () => {
  it('is 0 on the bar line, 1 half way, with a period of 4 beats', () => {
    expect(wave(0)).toBeCloseTo(0, 12);
    expect(wave(2)).toBeCloseTo(1, 12);
    expect(wave(1)).toBeCloseTo(0.5, 12);
    expect(wave(PERIOD_BEATS)).toBeCloseTo(0, 12);
    expect(wave(5)).toBeCloseTo(wave(1), 12);
  });
});

describe('LFO', () => {
  it('sends one value per tick while playing, stamped ahead, times strictly increasing', () => {
    const s = setup();
    s.lfo.schedule([{ type: 'transport', time: 0, state: state(true, 0) }]);
    s.run(1);
    expect(s.out.length).toBe(41);
    for (let i = 1; i < s.out.length; i++) {
      expect((s.out[i]?.time ?? 0) > (s.out[i - 1]?.time ?? 0)).toBe(true);
    }
    // At 120 BPM, 1 s is 2 beats: the value at t follows wave(2t).
    const last = s.out.at(-1);
    expect(last?.time).toBeCloseTo(1 + AHEAD, 9);
    expect(last?.value).toBeCloseTo(wave((1 + AHEAD) * 2), 9);
    expect(last?.port).toBe('out');
  });

  it('follows a BPM change without a jump in phase', () => {
    const s = setup();
    s.lfo.schedule([{ type: 'transport', time: 0, state: state(true, 0, 120) }]);
    s.run(0.5); // now = 0.5 s, beat 1
    const before = s.out.at(-1)?.value ?? 0;
    // New anchor at now: the beat continues, the speed doubles.
    s.lfo.schedule([{ type: 'transport', time: 0.5, state: state(true, 1, 240) }]);
    s.run(0.025);
    // The first value after the change continues from beat 1 at the new speed (4 beats / s).
    expect(before).toBeCloseTo(wave((0.5 + AHEAD) * 2), 9);
    expect(s.out.at(-1)?.value).toBeCloseTo(wave(1 + (0.525 + AHEAD - 0.5) * 4), 9);
    s.run(0.475); // now = 1 s: 0.5 s at 240 BPM is 2 more beats
    expect(s.out.at(-1)?.value).toBeCloseTo(wave(3 + AHEAD * 4), 9);
    expect(s.tickers()).toBe(1);
  });

  it('holds still while stopped: one value at the stop beat, then nothing', () => {
    const s = setup();
    s.lfo.schedule([{ type: 'transport', time: 0, state: state(true, 0) }]);
    s.run(0.5);
    s.lfo.schedule([{ type: 'transport', time: 0.5, state: state(false, 0) }]);
    const n = s.out.length;
    expect(s.out.at(-1)?.value).toBeCloseTo(wave(0), 12);
    s.run(1);
    expect(s.out.length).toBe(n);
  });
});

const auto = (id: string, value: number, time: number): PluginEvent => ({
  type: 'automation',
  time,
  id,
  value,
});

describe('LFO controls', () => {
  it('amplitude scales around the middle: 0 is flat 0.5, -1 is upside down', () => {
    const s = setup();
    s.lfo.schedule([auto('amp', 0.5, 0), { type: 'transport', time: 0, state: state(true, 0) }]);
    s.run(1);
    for (const e of s.out) expect(e.value).toBeCloseTo(0.5, 12);

    const u = setup();
    u.lfo.schedule([auto('amp', 0, 0), { type: 'transport', time: 0, state: state(true, 0) }]);
    u.run(1);
    const last = u.out.at(-1);
    expect(last?.value).toBeCloseTo(1 - wave((1 + AHEAD) * 2), 9);
  });

  it('synced Freq sets the period in beats: 1 beat at 120 BPM is 0.5 s', () => {
    const s = setup();
    // Index 8 of the rates is "1" beat.
    s.lfo.schedule([
      auto('freq', 8 / 16, 0),
      { type: 'transport', time: 0, state: state(true, 0) },
    ]);
    s.run(1);
    expect(s.out.at(-1)?.value).toBeCloseTo(wave((1 + AHEAD) * 2, 1), 9);
  });

  it('free Freq sets the period in seconds, ignoring BPM, and does not jump on a change', () => {
    const s = setup();
    // sync off, freq 0.5 -> 1 s period.
    s.lfo.schedule([
      auto('sync', 0, 0),
      auto('freq', 0.5, 0),
      { type: 'transport', time: 0, state: state(true, 0, 60) },
    ]);
    s.run(0.25);
    expect(s.out.at(-1)?.value).toBeCloseTo(shape(0.25 + AHEAD), 9);
    const before = s.out.at(-1)?.value ?? 0;
    // 0.0 -> 0.1 s period: much faster, but the next value continues from the same phase.
    s.lfo.schedule([auto('freq', 0, 0.25)]);
    s.run(0.025);
    expect(s.out.at(-1)?.value).toBeCloseTo(shape(0.25 + AHEAD + 0.025 / 0.1), 9);
    expect(Number.isFinite(before)).toBe(true);
  });

  it('while stopped, an amplitude change re-sends the held value', () => {
    const s = setup();
    s.lfo.schedule([{ type: 'transport', time: 0, state: state(false, 2) }]);
    expect(s.out.at(-1)?.value).toBeCloseTo(1, 12);
    s.lfo.schedule([auto('amp', 0.75, 0.1)]); // amp 0.5
    expect(s.out.at(-1)?.value).toBeCloseTo(0.75, 12);
  });

  it('reports parameter changes and ignores unknown ids', () => {
    const changes: [string, number][] = [];
    const lfo = createLfo({
      now: () => 0,
      tickMs: 25,
      createTicker: () => ({ stop() {} }),
      emit: () => {},
      onChange: (id, v) => changes.push([id, v]),
    });
    lfo.schedule([auto('freq', 2, 0), auto('nope', 1, 0)]);
    expect(changes).toEqual([['freq', 1]]);
    expect(lfo.value('freq')).toBe(1);
  });
});

describe('shapes', () => {
  it('each shape is 0..1 over a cycle with the expected landmarks', () => {
    expect(shapeAt('sine', 0)).toBeCloseTo(0, 12);
    expect(shapeAt('sine', 0.5)).toBeCloseTo(1, 12);
    expect(shapeAt('triangle', 0.25)).toBeCloseTo(0.5, 12);
    expect(shapeAt('triangle', 0.5)).toBeCloseTo(1, 12);
    expect(shapeAt('triangle', 1.75)).toBeCloseTo(0.5, 12);
    expect(shapeAt('saw', 0.25)).toBeCloseTo(0.25, 12);
    expect(shapeAt('saw', 3.9)).toBeCloseTo(0.9, 9);
    expect(shapeAt('revsaw', 0.25)).toBeCloseTo(0.75, 12);
    for (let p = 0; p < 20; p += 0.013) {
      for (const k of ['sine', 'triangle', 'saw', 'revsaw', 'random'] as const) {
        const v = shapeAt(k, p);
        expect(v >= 0 && v <= 1).toBe(true);
      }
    }
  });

  it('random is gradient noise: 0.5 on whole cycles, smooth, not all the same between them', () => {
    expect(perlin(0)).toBeCloseTo(0.5, 12);
    expect(perlin(7)).toBeCloseTo(0.5, 12);
    let maxStep = 0;
    for (let p = 0; p < 10; p += 0.001)
      maxStep = Math.max(maxStep, Math.abs(perlin(p + 0.001) - perlin(p)));
    expect(maxStep).toBeLessThan(0.01);
    const mids = [0.5, 1.5, 2.5, 3.5, 4.5].map(perlin);
    expect(new Set(mids.map((v) => v.toFixed(6))).size).toBeGreaterThan(1);
    expect(perlin(2.3)).toBe(perlin(2.3)); // deterministic
  });

  it('the Type parameter switches the output shape (index 2 = Saw)', () => {
    const s = setup();
    s.lfo.schedule([
      auto('shape', 2 / 4, 0),
      { type: 'transport', time: 0, state: state(true, 0) },
    ]);
    s.run(1);
    // 120 BPM, 4-beat period: phase at t is 2t / 4.
    expect(s.out.at(-1)?.value).toBeCloseTo(((1 + AHEAD) * 2) / 4, 9);
  });

  it('free-running Random keeps moving to new cycles (phase is not wrapped)', () => {
    const s = setup();
    s.lfo.schedule([
      auto('shape', 1, 0),
      auto('sync', 0, 0),
      auto('freq', 0, 0), // 0.1 s cycles
      { type: 'transport', time: 0, state: state(true, 0) },
    ]);
    s.run(2);
    const last = s.out.at(-1);
    expect(last?.value).toBeCloseTo(perlin((2 + AHEAD) / 0.1), 6);
  });
});
