import { NOTE, noteOff, noteOn, type PluginEvent, type TransportState } from 'ivandaw-core';
import { describe, expect, it } from 'vitest';
import { createHold, type PlayState, VELOCITY } from './hold';

const state = (playing: boolean, beat = 0): TransportState => ({
  playing,
  bpm: 120,
  beat,
  numerator: 4,
  denominator: 4,
  loop: null,
});
const transport = (time: number, playing: boolean, beat = 0): PluginEvent => ({
  type: 'transport',
  time,
  state: state(playing, beat),
});
const midi = (e: PluginEvent) => (e.type === 'midi' ? [e.time, ...e.bytes] : e.type);
const ON = (t: number) => [t, ...noteOn(NOTE.C1, VELOCITY)];
const OFF = (t: number) => [t, ...noteOff(NOTE.C1)];

function setup(addedWhilePlaying = false) {
  const out: PluginEvent[] = [];
  const states: PlayState[] = [];
  let now = 0;
  let tick: (() => void) | null = null;
  const hold = createHold({
    emit: (e) => out.push(e),
    now: () => now,
    createTicker: (_ms, t) => {
      tick = t;
      return {
        stop: () => {
          tick = null;
        },
      };
    },
    onState: (s) => states.push(s),
    addedWhilePlaying,
  });
  /** Moves the clock to `t` and fires the ticker, if it runs. */
  const at = (t: number) => {
    now = t;
    tick?.();
  };
  return { hold, states, at, ticking: () => tick !== null, log: () => out.map(midi) };
}

// 120 BPM, 4/4: a beat is 0.5 s, a bar 2 s. Play at t = 1 → bar lines at 1, 3, 5…
describe('note hold', () => {
  it('starts On: holds C1 from Play to Stop', () => {
    const { hold, log } = setup();
    expect(hold.state()).toBe('on');
    hold.schedule([transport(1, true)]);
    hold.schedule([transport(5, false)]);
    expect(log()).toEqual([ON(1), OFF(5)]);
  });

  it('stopped: a press flips Off and On, with no sound', () => {
    const { hold, log, ticking } = setup();
    hold.press(0);
    expect(hold.state()).toBe('off');
    hold.press(0);
    expect(hold.state()).toBe('on');
    expect(log()).toEqual([]);
    expect(ticking()).toBe(false);
  });

  it('Off before Play stays silent while the song plays', () => {
    const { hold, log } = setup();
    hold.press(0);
    hold.schedule([transport(1, true), transport(5, false)]);
    expect(log()).toEqual([]);
  });

  it('ignores a BPM change while playing, and a stop while stopped', () => {
    const { hold, log } = setup();
    hold.schedule([transport(1, true), transport(2, true, 2), transport(3, false)]);
    hold.schedule([transport(4, false)]);
    expect(log()).toEqual([ON(1), OFF(3)]);
  });

  it('closes the note on CC 123 and dispose', () => {
    for (const end of [
      (h: ReturnType<typeof setup>['hold']) =>
        h.schedule([{ type: 'midi', time: 2, bytes: [0xb0, 123, 0] }]),
      (h: ReturnType<typeof setup>['hold']) => h.dispose(2),
    ]) {
      const { hold, log } = setup();
      hold.schedule([transport(1, true)]);
      end(hold);
      expect(log()).toEqual([ON(1), OFF(2)]);
    }
  });

  it('playing: a press on On turns it Off and releases the note', () => {
    const { hold, log, states } = setup();
    hold.schedule([transport(1, true)]);
    hold.press(1.7);
    expect(hold.state()).toBe('off');
    expect(states).toEqual(['off']);
    hold.schedule([transport(4, false, 6)]);
    expect(log()).toEqual([ON(1), OFF(1.7)]);
  });

  it('playing: a press on Off waits for the next bar line, then is On', () => {
    const { hold, log, states, at, ticking } = setup();
    hold.press(0);
    hold.schedule([transport(1, true)]);
    hold.press(1.4);
    expect(hold.state()).toBe('waiting');
    at(1.5);
    at(2.85); // beat 3.7: bar line (beat 4, t = 3) not yet in the 0.1 s window
    expect(log()).toEqual([]);
    at(2.95);
    expect(log()).toEqual([ON(3)]);
    expect(hold.state()).toBe('on');
    expect(states).toEqual(['off', 'waiting', 'on']);
    expect(ticking()).toBe(false);
  });

  it('a press while Waiting turns it Off and cancels the wait', () => {
    const { hold, log, at, ticking } = setup();
    hold.press(0);
    hold.schedule([transport(1, true)]);
    hold.press(1.4);
    hold.press(1.6);
    expect(hold.state()).toBe('off');
    expect(ticking()).toBe(false);
    at(2.95);
    expect(log()).toEqual([]);
  });

  it('a transport stop while Waiting leaves it On for the next Play', () => {
    const { hold, log, ticking } = setup();
    hold.press(0);
    hold.schedule([transport(1, true)]);
    hold.press(1.4);
    hold.schedule([transport(2, false, 2)]);
    expect(hold.state()).toBe('on');
    expect(ticking()).toBe(false);
    hold.schedule([transport(5, true)]);
    expect(log()).toEqual([ON(5)]);
  });

  it('added while the song plays: Waiting, then On at the next bar line', () => {
    const { hold, log, at, ticking } = setup(true);
    expect(hold.state()).toBe('waiting');
    expect(ticking()).toBe(false);
    // The host hands a late node the anchor at now: 1 s in, beat 2 of the bar that started at t = 0.
    hold.schedule([{ type: 'transport', time: 1, state: state(true, 2) }]);
    expect(log()).toEqual([]);
    at(1.95);
    expect(log()).toEqual([ON(2)]);
    expect(hold.state()).toBe('on');
  });

  it('setOn restores Off / On only while stopped', () => {
    const { hold } = setup();
    hold.setOn(false);
    expect(hold.state()).toBe('off');
    hold.schedule([transport(1, true)]);
    hold.setOn(true);
    expect(hold.state()).toBe('off');
  });
});
