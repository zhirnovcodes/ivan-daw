import { describe, expect, it } from 'vitest';
import {
  ampOf,
  ampToNorm,
  DEFAULTS,
  formatFreq,
  periodBeats,
  periodSeconds,
  rateToNorm,
  SYNC_RATES,
} from './params';

describe('params', () => {
  it('synced rates run 1/16 .. 16 beats with triplets, shortest first', () => {
    expect(SYNC_RATES.map((r) => r.label)).toEqual([
      '1/16',
      '1/8t',
      '1/8',
      '1/4t',
      '1/4',
      '1/2t',
      '1/2',
      '1t',
      '1',
      '2t',
      '2',
      '4t',
      '4',
      '8t',
      '8',
      '16t',
      '16',
    ]);
    for (let i = 1; i < SYNC_RATES.length; i++) {
      expect((SYNC_RATES[i]?.beats ?? 0) > (SYNC_RATES[i - 1]?.beats ?? 0)).toBe(true);
    }
    expect(SYNC_RATES.find((r) => r.label === '1/4t')?.beats).toBeCloseTo(1 / 6, 12);
    expect(periodBeats(0)).toBe(1 / 16);
    expect(periodBeats(1)).toBe(16);
    expect(periodBeats(rateToNorm(7))).toBeCloseTo(2 / 3, 12);
  });

  it('free period is 0.1 .. 10 s on a log scale', () => {
    expect(periodSeconds(0)).toBeCloseTo(0.1, 12);
    expect(periodSeconds(0.5)).toBeCloseTo(1, 12);
    expect(periodSeconds(1)).toBeCloseTo(10, 12);
  });

  it('amplitude maps 0..1 to -1..1 and back', () => {
    expect(ampOf(0)).toBe(-1);
    expect(ampOf(0.5)).toBe(0);
    expect(ampOf(1)).toBe(1);
    expect(ampToNorm(-0.5)).toBeCloseTo(0.25, 12);
  });

  it('defaults match the old LFO: full swing, synced, 4 beats', () => {
    expect(ampOf(DEFAULTS.amp)).toBe(1);
    expect(DEFAULTS.sync).toBe(1);
    expect(periodBeats(DEFAULTS.freq)).toBe(4);
    expect(formatFreq(DEFAULTS.freq, true)).toBe('4 beats');
    expect(formatFreq(0, true)).toBe('1/16 beat');
    expect(formatFreq(0.5, false)).toBe('1.0 s');
    expect(formatFreq(0, false)).toBe('0.10 s');
  });
});
