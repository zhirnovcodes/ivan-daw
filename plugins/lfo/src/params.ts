// The LFO's four controls and everything derived from them. Pure, so the logic, the UI and the tests
// share it. The host stores every parameter normalized 0..1; these helpers turn that into real values.
//
//   shape: Sine, Triangle, Saw, Rev saw, Random (1D gradient / Perlin noise, one cell per cycle).
//   amp  : -1..1 (normalized n -> 2n - 1). Output = 0.5 + amp * (wave - 0.5): 1 = full 0..1 swing,
//          0 = flat 0.5, -1 = upside down.
//   sync : on (n >= 0.5) = period in beats, locked to the transport; off = period in seconds.
//   freq : sync on  -> one of SYNC_RATES, 1/16 .. 16 beats with triplets ("t" = 2/3 as long).
//          sync off -> 0.1 .. 10 s, log scale.

export type ParamId = 'shape' | 'amp' | 'sync' | 'freq';
export const PARAM_IDS: readonly ParamId[] = ['shape', 'amp', 'sync', 'freq'];
export const isParam = (id: string): id is ParamId => (PARAM_IDS as readonly string[]).includes(id);

/** Normalized 0..1 values, as the host stores them. */
export type Values = Record<ParamId, number>;

export const clamp01 = (v: number): number => (v > 0 ? Math.min(v, 1) : 0); // NaN -> 0

export interface SyncRate {
  label: string;
  beats: number;
}

const STRAIGHT: readonly [string, number][] = [
  ['1/16', 1 / 16],
  ['1/8', 1 / 8],
  ['1/4', 1 / 4],
  ['1/2', 1 / 2],
  ['1', 1],
  ['2', 2],
  ['4', 4],
  ['8', 8],
  ['16', 16],
];

/** Synced periods, shortest first: 1/16, 1/8t, 1/8, 1/4t, ... 16t, 16 (17 steps). */
export const SYNC_RATES: readonly SyncRate[] = STRAIGHT.flatMap(([label, beats], i) =>
  i === 0
    ? [{ label, beats }]
    : [
        { label: `${label}t`, beats: (beats * 2) / 3 },
        { label, beats },
      ],
);

export const SHAPES = ['Sine', 'Triangle', 'Saw', 'Rev saw', 'Random'] as const;
export type Shape = 'sine' | 'triangle' | 'saw' | 'revsaw' | 'random';
const SHAPE_IDS: readonly Shape[] = ['sine', 'triangle', 'saw', 'revsaw', 'random'];
export const shapeIndex = (n: number): number => Math.round(clamp01(n) * (SHAPES.length - 1));
export const shapeOf = (n: number): Shape => SHAPE_IDS[shapeIndex(n)] ?? 'sine';
export const shapeToNorm = (index: number): number => index / (SHAPES.length - 1);

export const MIN_SECONDS = 0.1;
export const MAX_SECONDS = 10;

export const ampOf = (n: number): number => 2 * clamp01(n) - 1;
export const ampToNorm = (amp: number): number => clamp01((amp + 1) / 2);
export const syncOn = (n: number): boolean => n >= 0.5;

export const rateIndex = (n: number): number => Math.round(clamp01(n) * (SYNC_RATES.length - 1));
export const syncRate = (n: number): SyncRate =>
  SYNC_RATES[rateIndex(n)] ?? (SYNC_RATES[0] as SyncRate);
export const periodBeats = (n: number): number => syncRate(n).beats;
/** Normalized knob position of a synced rate. */
export const rateToNorm = (index: number): number => index / (SYNC_RATES.length - 1);

export const periodSeconds = (n: number): number =>
  MIN_SECONDS * (MAX_SECONDS / MIN_SECONDS) ** clamp01(n);

const FOUR_BEATS = SYNC_RATES.findIndex((r) => r.label === '4');

/** Defaults: sine, full swing, synced, one cycle per 4 beats (the v1.1 LFO). */
export const DEFAULTS: Values = { shape: 0, amp: 1, sync: 1, freq: rateToNorm(FOUR_BEATS) };

export const formatAmp = (amp: number): string => (amp > 0 ? `+${amp.toFixed(2)}` : amp.toFixed(2));

export function formatFreq(n: number, sync: boolean): string {
  if (sync) {
    const r = syncRate(n);
    return `${r.label} ${r.beats > 1 ? 'beats' : 'beat'}`;
  }
  const s = periodSeconds(n);
  return `${s < 1 ? s.toFixed(2) : s.toFixed(1)} s`;
}
