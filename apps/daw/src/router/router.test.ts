import type { PluginEvent, PluginInstance, PortHandle, PortInfo } from 'ivandaw-core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Engine, LoadedNode } from '../contracts/engine';
import { createStubScheduler } from '../contracts/stubs';
import {
  FakeAudioContext,
  type FakeGain,
  type FakeNode,
  type FakeParam,
  reaches,
} from '../engine/testing/fakeAudio';
import { type CatalogEntry, manifestsFrom } from '../model/catalog';
import { emptyProject, parseProject } from '../model/project';
import {
  connect,
  connectArm,
  disconnect,
  loadProject,
  removeNode,
  setArm,
  setEnabled,
  setGain,
  setNodeStatus,
  setPan,
} from '../store/actions';
import { defaultDeps, deps, project, provide } from '../store/store';
import {
  CABLE_DISCONNECT_MS,
  createRouter,
  type LiveRouter,
  panToCc,
  renderOrder,
  scaleVelocity,
} from './router';

const GEN = 'gen';
const SYNTH = 'synth';
const MOD = 'mod';
/** A MIDI → MIDI plugin (arp, chord): notes in, notes out. */
const ARP = 'arp';
const modOut: PortInfo = { id: 'out', label: 'out', kind: 'modulation', direction: 'out' };
const evOut: PortInfo & { kind: 'events' } = {
  id: 'out',
  label: 'out',
  kind: 'events',
  direction: 'out',
  accepts: ['midi'],
};
const evIn: PortInfo & { kind: 'events' } = {
  id: 'in',
  label: 'in',
  kind: 'events',
  direction: 'in',
  accepts: ['midi'],
};
const arpIn: PortInfo & { kind: 'events' } = {
  id: 'in',
  label: 'in',
  kind: 'events',
  direction: 'in',
  accepts: ['midi', 'transport'],
};
const audioOut: PortInfo & { kind: 'audio' } = {
  id: 'out',
  label: 'out',
  kind: 'audio',
  direction: 'out',
  channels: 2,
  main: true,
};
const catalog: CatalogEntry[] = [
  { id: GEN, name: 'Gen', kind: 'midi', url: '', ports: [evOut] },
  { id: SYNTH, name: 'Synth', kind: 'instrument', url: '', ports: [evIn, audioOut] },
  { id: MOD, name: 'Mod', kind: 'modulator', url: '', ports: [modOut] },
  { id: ARP, name: 'Arp', kind: 'midi', url: '', ports: [arpIn, evOut] },
];

interface Fake extends PluginInstance {
  got: PluginEvent[];
  emit(e: PluginEvent): void;
  throws: boolean;
  /** MIDI fakes (gen, arp) only: host-driven rendering. Calls `onRender`. */
  render?(until: number): void;
  onRender?: (until: number) => void;
}

/** Every render() call, in order: node id and `until`. */
let renders: { id: string; until: number }[];
/** The router's render loop tick (fake ticker). */
let renderTick: (() => void) | undefined;

let ctx: FakeAudioContext;
let master: FakeGain;
let loaded: Map<string, LoadedNode>;
let router: LiveRouter;
let detach: () => void;
let notices: string[];
let clock: number;

function fakeInstance(plugin: string): Fake {
  const listeners = new Set<(e: PluginEvent) => void>();
  const ports = new Map<string, PortHandle>();
  if (plugin === GEN) ports.set('out', { info: evOut });
  else if (plugin === ARP) {
    ports.set('in', { info: arpIn });
    ports.set('out', { info: evOut });
  } else if (plugin === MOD)
    ports.set('out', { info: modOut as PortInfo & { kind: 'modulation' } });
  else {
    ports.set('in', { info: evIn });
    ports.set('out', { info: audioOut, node: ctx.createGain() as unknown as AudioNode, index: 0 });
  }
  const inst: Fake = {
    got: [],
    throws: false,
    emit: (e) => {
      for (const l of listeners) l(e);
    },
    ports,
    latency: 0,
    tail: 0,
    parameters: () =>
      plugin === SYNTH
        ? [
            {
              id: 'level',
              label: 'Level',
              kind: 'float',
              min: 0,
              max: 1,
              default: 0.5,
              automatable: true,
            },
          ]
        : plugin === MOD
          ? [
              {
                id: 'out',
                label: 'Out',
                kind: 'float',
                min: 0,
                max: 1,
                default: 0.5,
                automatable: true,
              },
            ]
          : [],
    parameter: (id) => (plugin === MOD && id === 'out' ? 0.25 : 0),
    schedule(events) {
      if (inst.throws) throw new Error('kaboom');
      inst.got.push(...events);
    },
    listen(l) {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    subscribe: () => () => {},
    getState: async () => ({ pluginId: plugin, pluginVersion: '1', data: {} }),
    setState: async () => {},
    mount: () => {},
    unmount: () => {},
    suspend: () => {},
    resume: () => {},
    dispose: () => {},
  };
  if (plugin === GEN || plugin === ARP) {
    inst.render = (until) => {
      renders.push({ id: idOf(inst), until });
      inst.onRender?.(until);
    };
  }
  return inst;
}

const idOf = (inst: Fake): string => [...loaded].find(([, n]) => n.instance === inst)?.[0] ?? '?';

/** Simulates the engine finishing a load: live node + strip, then status 'ready'. */
function ready(id: string): Fake {
  const node = project.value.nodes.find((n) => n.id === id);
  if (!node) throw new Error(id);
  const instance = fakeInstance(node.plugin);
  const out = instance.ports.get('out');
  let strip: LoadedNode['strip'];
  if (out && 'node' in out) {
    const input = ctx.createGain();
    const output = ctx.createStereoPanner();
    (out.node as unknown as FakeNode).connect(input);
    input.connect(output);
    strip = { input: input as unknown as GainNode, output: output as unknown as StereoPannerNode };
  }
  loaded.set(id, { instance, manifest: {} as LoadedNode['manifest'], strip });
  setNodeStatus(id, 'ready');
  return instance;
}

const fake = (id: string) => loaded.get(id)?.instance as Fake;
const stripOut = (id: string) => loaded.get(id)?.strip?.output as unknown as FakeNode;
/** The cable GainNodes the router created: gains that feed Master directly. */
const cableGains = () =>
  ctx.created.filter((n) => n.kind === 'gain' && n.outputs.has(master)) as FakeGain[];

beforeEach(() => {
  ctx = new FakeAudioContext();
  master = ctx.createGain();
  loaded = new Map();
  notices = [];
  renders = [];
  renderTick = undefined;
  clock = 0;
  deps.value = defaultDeps();
  provide({
    manifests: manifestsFrom({ plugins: catalog }),
    scheduler: createStubScheduler(() => clock),
  });
  loadProject(
    parseProject({
      ...emptyProject(),
      nodes: [
        { id: 'n1', plugin: GEN, x: 0, y: 0 },
        { id: 'n2', plugin: SYNTH, x: 0, y: 0 },
        { id: 'n3', plugin: SYNTH, x: 0, y: 0 },
        { id: 'm1', plugin: MOD, x: 0, y: 0 },
        { id: 'a1', plugin: ARP, x: 0, y: 0 },
        { id: 'a2', plugin: ARP, x: 0, y: 0 },
        { id: 'master', plugin: 'builtin.master', x: 0, y: 0 },
      ],
      cables: [
        { id: 'c1', from: { node: 'n1', port: 'out' }, to: { node: 'n2', port: 'in' } },
        { id: 'c2', from: { node: 'n2', port: 'out' }, to: { node: 'master', port: 'in' } },
      ],
    }),
  );
  const engine: Engine = {
    context: ctx.asContext(),
    master: master as unknown as AudioNode,
    unlock: async () => {},
    get: (id) => loaded.get(id),
    rms: () => 0,
    controlParam: (id, which) => {
      const s = loaded.get(id)?.strip;
      if (!s) return undefined;
      return { param: which === 'gain' ? s.input.gain : s.output.pan, scale: 1 };
    },
  };
  router = createRouter({
    engine,
    onNotify: (node, msg) => notices.push(`${node}: ${msg}`),
    ticker: (_ms, tick) => {
      renderTick = tick;
      return {
        stop: () => {
          renderTick = undefined;
        },
      };
    },
  });
  provide({ router });
  detach = router.attach();
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  detach();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('audio cables', () => {
  it('waits until both ends are ready, then wires strip → cable gain → Master with a 10 ms fade in', () => {
    expect(router.wiring.audio).toEqual([]);
    ready('n2');
    expect(router.wiring.audio.map((e) => e.id)).toEqual(['c2']);
    const [g] = cableGains();
    expect(g).toBeDefined();
    expect(stripOut('n2').outputs.has(g as FakeNode)).toBe(true);
    expect(g?.gain.value).toBe(0);
    expect(g?.gain.calls).toEqual([
      ['cancelAndHoldAtTime', 0],
      ['linearRampToValueAtTime', 1, 0.01],
    ]);
  });

  it('a removed cable fades out over 10 ms, then disconnects at 20 ms', () => {
    ready('n2');
    const [g] = cableGains();
    vi.useFakeTimers();
    ctx.currentTime = 5;
    disconnect('c2');
    expect(g?.gain.calls.slice(-2)).toEqual([
      ['cancelAndHoldAtTime', 5],
      ['linearRampToValueAtTime', 0, 5.01],
    ]);
    expect(reaches(stripOut('n2'), master)).toBe(true);
    vi.advanceTimersByTime(CABLE_DISCONNECT_MS);
    expect(reaches(stripOut('n2'), master)).toBe(false);
  });

  it('Master sums several cables', () => {
    ready('n2');
    ready('n3');
    expect(connect({ node: 'n3', port: 'out' }, { node: 'master', port: 'in' }).ok).toBe(true);
    expect(cableGains()).toHaveLength(2);
    expect(reaches(stripOut('n2'), master)).toBe(true);
    expect(reaches(stripOut('n3'), master)).toBe(true);
  });
});

describe('events', () => {
  it('forwards emitted events along cables with the target port, times unchanged', () => {
    const gen = ready('n1');
    const syn = ready('n2');
    const e: PluginEvent = { type: 'midi', time: 1.234, bytes: [0x90, 60, 100] };
    gen.emit(e);
    expect(syn.got).toEqual([{ ...e, port: 'in' }]);
  });

  it('one output feeds several inputs', () => {
    const gen = ready('n1');
    const a = ready('n2');
    const b = ready('n3');
    connect({ node: 'n1', port: 'out' }, { node: 'n3', port: 'in' });
    gen.emit({ type: 'midi', time: 2, bytes: [0x90, 61, 100] });
    expect(a.got).toHaveLength(1);
    expect(b.got).toHaveLength(1);
  });

  it('removing a notes cable sends CC 123 to the old target and stops forwarding', () => {
    const gen = ready('n1');
    const syn = ready('n2');
    ctx.currentTime = 3;
    disconnect('c1');
    expect(syn.got).toEqual([{ type: 'midi', time: 3, bytes: [0xb0, 123, 0] }]);
    gen.emit({ type: 'midi', time: 4, bytes: [0x90, 60, 100] });
    expect(syn.got).toHaveLength(1);
  });

  it('a node removed while playing: its targets get CC 123', () => {
    ready('n1');
    const syn = ready('n2');
    removeNode('n1');
    loaded.delete('n1');
    expect(syn.got.at(-1)).toMatchObject({ type: 'midi', bytes: [0xb0, 123, 0] });
  });

  it('a plugin that throws is caught, logged and shown once; routing continues', () => {
    const gen = ready('n1');
    const syn = ready('n2');
    const other = ready('n3');
    connect({ node: 'n1', port: 'out' }, { node: 'n3', port: 'in' });
    syn.throws = true;
    gen.emit({ type: 'midi', time: 1, bytes: [0x90, 60, 100] });
    gen.emit({ type: 'midi', time: 2, bytes: [0x80, 60, 0] });
    expect(notices).toEqual(['n2: schedule failed: kaboom']);
    expect(other.got).toHaveLength(2);
  });
});

describe('MIDI → MIDI chains', () => {
  const notes = (f: Fake) => f.got.filter((e) => e.type === 'midi');

  /** n1 (gen) → a1 (arp) → a2 (arp) → n3 (synth). c1 (n1 → n2) stays. */
  function chain() {
    const gen = ready('n1');
    const a = ready('a1');
    const b = ready('a2');
    const syn = ready('n3');
    for (const [f, t] of [
      ['n1', 'a1'],
      ['a1', 'a2'],
      ['a2', 'n3'],
    ] as const) {
      const r = connect({ node: f, port: 'out' }, { node: t, port: 'in' });
      if (!r.ok) throw new Error(`${f} → ${t}: ${r.reason}`);
    }
    return { gen, a, b, syn };
  }

  it('events from A’s listen() reach B’s schedule() with the same time, all along the chain', () => {
    const { gen, a, b, syn } = chain();
    gen.emit({ type: 'midi', time: 1.5, bytes: [0x90, 60, 100] });
    expect(notes(a)).toEqual([{ type: 'midi', time: 1.5, bytes: [0x90, 60, 100], port: 'in' }]);
    // A transposes and emits; B gets it at the same time.
    a.emit({ type: 'midi', time: 1.5, bytes: [0x90, 72, 100] });
    expect(notes(b)).toEqual([{ type: 'midi', time: 1.5, bytes: [0x90, 72, 100], port: 'in' }]);
    b.emit({ type: 'midi', time: 1.75, bytes: [0x90, 84, 90] });
    expect(notes(syn)).toEqual([{ type: 'midi', time: 1.75, bytes: [0x90, 84, 90], port: 'in' }]);
    // Nothing skips a hop: the gen's note never reaches B or the synth directly.
    expect(notes(b)).toHaveLength(1);
  });

  it('transport events reach both MIDI plugins in the chain', async () => {
    const { a, b } = chain();
    await deps.value.scheduler.play();
    for (const f of [a, b]) {
      expect(f.got.at(-1)).toMatchObject({ type: 'transport', state: { playing: true } });
    }
  });

  it('removing the cable A → B sends CC 123 to B and stops forwarding', () => {
    const { a, b } = chain();
    const cable = project.value.cables.find((c) => c.from.node === 'a1' && c.to.node === 'a2');
    if (!cable) throw new Error('no a1 → a2 cable');
    ctx.currentTime = 2;
    disconnect(cable.id);
    expect(b.got.at(-1)).toEqual({ type: 'midi', time: 2, bytes: [0xb0, 123, 0] });
    const before = b.got.length;
    a.emit({ type: 'midi', time: 3, bytes: [0x90, 60, 100] });
    expect(b.got).toHaveLength(before);
  });
});

describe('transport', () => {
  it('sends scheduler events to every ready node, cabled or not', async () => {
    const gen = ready('n1');
    const a = ready('n2');
    const b = ready('n3');
    await deps.value.scheduler.play();
    for (const f of [gen, a, b]) {
      expect(f.got.at(-1)).toMatchObject({ type: 'transport', state: { playing: true } });
    }
  });

  it('a node that becomes ready while playing gets the current anchor at now', async () => {
    ready('n1');
    await deps.value.scheduler.play(); // stub: anchor at clock 0, beat 0
    clock = 1;
    ctx.currentTime = 1; // 2 beats in at 120 BPM
    const late = ready('n3');
    expect(late.got).toEqual([
      { type: 'transport', time: 1, state: expect.objectContaining({ playing: true, beat: 2 }) },
    ]);
  });

  it('a target that becomes ready late gets the notes its source holds, after the transport', async () => {
    const gen = ready('n1');
    await deps.value.scheduler.play();
    gen.emit({ type: 'midi', time: 0.5, bytes: [0x90, 36, 100] });
    gen.emit({ type: 'midi', time: 0.6, bytes: [0x90, 40, 100] });
    gen.emit({ type: 'midi', time: 0.7, bytes: [0x80, 40, 0] });
    ctx.currentTime = 1;
    clock = 1;
    const syn = ready('n2');
    expect(syn.got.map((e) => e.type)).toEqual(['transport', 'midi']);
    expect(syn.got[1]).toEqual({ type: 'midi', time: 1, bytes: [0x90, 36, 100], port: 'in' });
  });

  it('a held note released by CC 123 is not handed to a late target', () => {
    const gen = ready('n1');
    gen.emit({ type: 'midi', time: 0.5, bytes: [0x90, 36, 100] });
    gen.emit({ type: 'midi', time: 0.6, bytes: [0xb0, 123, 0] });
    const syn = ready('n2');
    expect(syn.got).toEqual([]);
  });

  it('a node that is not ready gets nothing', async () => {
    const gen = ready('n1');
    await deps.value.scheduler.play();
    expect(gen.got).toHaveLength(1);
    expect(fake('n2')).toBeUndefined();
  });
});

describe('detach', () => {
  it('disconnects every cable and stops forwarding', () => {
    const gen = ready('n1');
    const syn = ready('n2');
    detach();
    expect(reaches(stripOut('n2'), master)).toBe(false);
    gen.emit({ type: 'midi', time: 1, bytes: [0x90, 60, 100] });
    expect(syn.got).toEqual([]);
    detach = () => {};
  });
});

// Keep FakeParam in the import list used for type clarity in assertions above.
export type { FakeParam };

describe('control cables (v1.1)', () => {
  const autos = (f: Fake) => f.got.filter((e) => e.type === 'automation');

  it('turns modulator values into binding automation on ctl:param:<id>', () => {
    const synth = ready('n2');
    const mod = ready('m1');
    const r = connect({ node: 'm1', port: 'out' }, { node: 'n2', port: 'ctl:param:level' });
    expect(r.ok).toBe(true);
    expect(router.wiring.control.map((e) => e.to.port)).toEqual(['ctl:param:level']);
    // On connect the target jumps to the source's current value.
    expect(autos(synth)).toEqual([
      { type: 'automation', time: 0, id: 'level', value: 0.25, source: 'binding' },
    ]);
    mod.emit({ type: 'automation', time: 1.5, id: 'out', value: 0.9 });
    expect(autos(synth).at(-1)).toEqual({
      type: 'automation',
      time: 1.5,
      id: 'level',
      value: 0.9,
      source: 'binding',
    });
  });

  it('glides the strip volume (0..1 → 0..1.5) and pan (0..1 → −1..1)', () => {
    ready('n2');
    const mod = ready('m1');
    connect({ node: 'm1', port: 'out' }, { node: 'n2', port: 'ctl:gain' });
    connect({ node: 'm1', port: 'out' }, { node: 'n3', port: 'ctl:pan' });
    ready('n3');
    const gain = loaded.get('n2')?.strip?.input.gain as unknown as FakeParam;
    const pan = loaded.get('n3')?.strip?.output.pan as unknown as FakeParam;
    ctx.currentTime = 2;
    mod.emit({ type: 'automation', time: 2.025, id: 'out', value: 1 });
    expect(gain.target).toBeCloseTo(1.5, 9);
    expect(pan.target).toBeCloseTo(1, 9);
    expect(gain.calls.at(-1)).toEqual(['setTargetAtTime', 1.5, 2.025, 0.01]);
    mod.emit({ type: 'automation', time: 2.05, id: 'out', value: 0 });
    expect(pan.target).toBeCloseTo(-1, 9);
  });

  it('removing the cable restores the stored value, or the default', () => {
    const synth = ready('n2');
    ready('m1');
    const r = connect({ node: 'm1', port: 'out' }, { node: 'n2', port: 'ctl:param:level' });
    const gainCable = connect({ node: 'm1', port: 'out' }, { node: 'n2', port: 'ctl:gain' });
    if (!r.ok || !gainCable.ok) throw new Error('connect');
    disconnect(r.id);
    expect(autos(synth).at(-1)).toMatchObject({ id: 'level', value: 0.5, source: 'host' });
    disconnect(gainCable.id);
    const gain = loaded.get('n2')?.strip?.input.gain as unknown as FakeParam;
    expect(gain.target).toBeCloseTo(1, 9);
  });

  it('does not send modulator values along notes cables, or notes along control cables', () => {
    const synth = ready('n2');
    const gen = ready('n1');
    const mod = ready('m1');
    connect({ node: 'm1', port: 'out' }, { node: 'n2', port: 'ctl:param:level' });
    const before = synth.got.length;
    gen.emit({ type: 'midi', time: 1, bytes: [0x90, 60, 100] });
    expect(synth.got.length).toBe(before + 1); // the c1 notes cable only
    mod.emit({ type: 'midi', time: 1, bytes: [0x90, 60, 100] });
    expect(synth.got.length).toBe(before + 1);
  });
});

describe('ARM links (v1.2)', () => {
  const autos = (f: Fake) => f.got.filter((e) => e.type === 'automation');

  it('an ARM link carries nothing until Out and In are picked', () => {
    const synth = ready('n2');
    const mod = ready('m1');
    const id = connectArm({ node: 'm1', index: 1 }, { node: 'n2', index: 3 });
    if (!id) throw new Error('connectArm');
    expect(router.wiring.control).toEqual([]);
    setArm(id, { source: 'out' });
    expect(router.wiring.control).toEqual([]);
    setArm(id, { target: 'ctl:param:level' });
    expect(router.wiring.control.map((e) => e.to.port)).toEqual(['ctl:param:level']);
    mod.emit({ type: 'automation', time: 1, id: 'out', value: 0.9 });
    expect(autos(synth).at(-1)).toMatchObject({ id: 'level', value: 0.9, source: 'binding' });
  });

  it('maps values through Min / Max, and Min > Max flips them', () => {
    const synth = ready('n2');
    const mod = ready('m1');
    const id = connectArm({ node: 'm1', index: 1 }, { node: 'n2', index: 1 }, 'out');
    if (!id) throw new Error('connectArm');
    setArm(id, { target: 'ctl:param:level', min: 50, max: 100 });
    mod.emit({ type: 'automation', time: 1, id: 'out', value: 0.5 });
    expect(autos(synth).at(-1)?.value).toBeCloseTo(0.75, 9);
    setArm(id, { min: 100, max: 0 });
    mod.emit({ type: 'automation', time: 2, id: 'out', value: 1 });
    expect(autos(synth).at(-1)?.value).toBeCloseTo(0, 9);
    mod.emit({ type: 'automation', time: 3, id: 'out', value: 0.25 });
    expect(autos(synth).at(-1)?.value).toBeCloseTo(0.75, 9);
  });

  it('old control cables are dropped when a project loads', () => {
    const p = parseProject({
      ...emptyProject(),
      nodes: [
        { id: 'm1', plugin: MOD, x: 0, y: 0 },
        { id: 'n2', plugin: SYNTH, x: 0, y: 0 },
      ],
      cables: [
        { id: 'c1', from: { node: 'm1', port: 'out' }, to: { node: 'n2', port: 'ctl:gain' } },
      ],
    });
    expect(p.cables).toEqual([]);
  });
});

describe('on / off and MIDI plugin volume / pan (v1.2)', () => {
  const midi = (f: Fake) => f.got.filter((e) => e.type === 'midi');

  it('a plugin that is off sends nothing, and releases its notes when turned off', () => {
    const synth = ready('n2');
    const gen = ready('n1');
    setEnabled('n1', false);
    expect(midi(synth).at(-1)).toMatchObject({ bytes: [0xb0, 123, 0] });
    const before = synth.got.length;
    gen.emit({ type: 'midi', time: 1, bytes: [0x90, 60, 100] });
    expect(synth.got.length).toBe(before);
    setEnabled('n1', true);
    gen.emit({ type: 'midi', time: 2, bytes: [0x90, 60, 100] });
    expect(midi(synth).at(-1)).toMatchObject({ bytes: [0x90, 60, 100] });
  });

  it('Volume scales note-on velocity; Pan sends CC 10', () => {
    const synth = ready('n2');
    const gen = ready('n1');
    setGain('n1', 0.5);
    gen.emit({ type: 'midi', time: 1, bytes: [0x91, 60, 100] });
    expect(midi(synth).at(-1)).toMatchObject({ bytes: [0x91, 60, 50] });
    setPan('n1', 1);
    expect(midi(synth).at(-1)).toMatchObject({ bytes: [0xb1, 10, 127] });
  });

  it('scaleVelocity and panToCc', () => {
    expect(scaleVelocity([0x90, 60, 100], 1.5)).toEqual([0x90, 60, 127]);
    expect(scaleVelocity([0x90, 60, 100], 0.001)).toEqual([0x90, 60, 1]);
    expect(scaleVelocity([0x90, 60, 100], 0)).toBeUndefined();
    expect(scaleVelocity([0x80, 60, 0], 0)).toEqual([0x80, 60, 0]);
    expect(scaleVelocity([0x90, 60, 0], 0)).toEqual([0x90, 60, 0]);
    expect(panToCc(-1)).toBe(0);
    expect(panToCc(0)).toBe(64);
    expect(panToCc(1)).toBe(127);
  });
});

describe('host-driven render (render(until))', () => {
  /** n1 (gen) → a1 (arp) → a2 (arp) → n3 (synth), wired in reverse so cable order can't help. */
  function chain() {
    const syn = ready('n3');
    const b = ready('a2');
    const a = ready('a1');
    const gen = ready('n1');
    for (const [f, t] of [
      ['a2', 'n3'],
      ['a1', 'a2'],
      ['n1', 'a1'],
    ] as const) {
      const r = connect({ node: f, port: 'out' }, { node: t, port: 'in' });
      if (!r.ok) throw new Error(`${f} → ${t}: ${r.reason}`);
    }
    renders = [];
    return { gen, a, b, syn };
  }

  it('each tick renders every MIDI plugin to now + 100 ms, sources first', () => {
    chain();
    ctx.currentTime = 2;
    renderTick?.();
    expect(renders).toEqual([
      { id: 'n1', until: 2.1 },
      { id: 'a1', until: 2.1 },
      { id: 'a2', until: 2.1 },
    ]);
  });

  it('a note emitted while the source renders reaches the next plugin before it renders', () => {
    const { gen, a, b, syn } = chain();
    gen.onRender = () => gen.emit({ type: 'midi', time: 1.05, bytes: [0x90, 60, 100] });
    a.onRender = () => {
      expect(a.got.some((e) => e.type === 'midi' && e.time === 1.05)).toBe(true);
      a.emit({ type: 'midi', time: 1.05, bytes: [0x90, 64, 100] });
    };
    b.onRender = () => {
      expect(b.got.some((e) => e.type === 'midi' && e.time === 1.05)).toBe(true);
      b.emit({ type: 'midi', time: 1.05, bytes: [0x90, 67, 100] });
    };
    ctx.currentTime = 1;
    renderTick?.();
    expect(syn.got).toContainEqual({
      type: 'midi',
      time: 1.05,
      bytes: [0x90, 67, 100],
      port: 'in',
    });
  });

  it('Play runs a render pass at once, after the transport event', async () => {
    const { gen } = chain();
    let sawTransport = false;
    gen.onRender = () => {
      sawTransport = gen.got.some((e) => e.type === 'transport' && e.state.playing);
    };
    await deps.value.scheduler.play();
    expect(renders.map((r) => r.id)).toEqual(['n1', 'a1', 'a2']);
    expect(sawTransport).toBe(true);
  });

  it('until never goes backwards', () => {
    chain();
    ctx.currentTime = 5;
    renderTick?.();
    ctx.currentTime = 4; // a clock that steps back must not rewind the render edge
    renderTick?.();
    expect(renders.filter((r) => r.id === 'n1').map((r) => r.until)).toEqual([5.1, 5.1]);
  });

  it('a plugin whose render throws is reported once; the rest still render', () => {
    const { a } = chain();
    a.onRender = () => {
      throw new Error('boom');
    };
    renderTick?.();
    renderTick?.();
    expect(renders.filter((r) => r.id === 'a2')).toHaveLength(2);
    expect(notices).toEqual(['a1: render failed: boom']);
  });

  it('plugins without render() and nodes not ready are skipped; detach stops the loop', () => {
    ready('n2'); // a synth: no render()
    ready('n1');
    renderTick?.();
    expect(renders.map((r) => r.id)).toEqual(['n1']);
    detach();
    expect(renderTick).toBeUndefined();
    detach = () => {};
  });

  it('renderOrder: sources first, loops kept in their given order', () => {
    const t = (pairs: [string, string][]) => {
      const m = new Map<string, { node: string }[]>();
      for (const [f, to] of pairs) m.set(`${f}:out`, [...(m.get(`${f}:out`) ?? []), { node: to }]);
      return m;
    };
    expect(
      renderOrder(
        ['c', 'b', 'a'],
        t([
          ['a', 'b'],
          ['b', 'c'],
        ]),
      ),
    ).toEqual(['a', 'b', 'c']);
    expect(
      renderOrder(
        ['x', 'y', 'z'],
        t([
          ['x', 'y'],
          ['y', 'x'],
        ]),
      ),
    ).toEqual(['z', 'x', 'y']);
  });
});
