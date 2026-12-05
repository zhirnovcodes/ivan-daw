// LFO, plugin API v2. Main thread only. A raised cosine sent as `automation` on its modulation output.
// Controls: Shape (Sine, Triangle, Saw, Rev saw, Random), Amplitude -1..1, Sync on/off, Freq (1/16..16 beats with triplets when synced,
// 0.1..10 s when free). Design: docs/v1.1-tech-design.md, "5. LFO"; mapping in params.ts.

import {
  createTicker,
  type ParameterChange,
  type ParameterInfo,
  type PluginEvent,
  type PluginFactory,
  type PluginInstance,
  type PluginState,
  type PortHandle,
  TICK_MS,
} from 'ivandaw-core';
import { createLfo } from './lfo';
import { LFO_ID, LFO_VERSION, manifest } from './manifest';
import {
  ampOf,
  DEFAULTS,
  formatAmp,
  formatFreq,
  isParam,
  PARAM_IDS,
  type ParamId,
  SHAPES,
  syncOn,
} from './params';
import { type MountedUi, mountUi } from './ui';

const factory: PluginFactory = {
  manifest,
  async create(host) {
    const ctx = host.audioContext;
    const listeners = new Set<(e: PluginEvent) => void>();
    const watchers = new Set<(c: ParameterChange) => void>();
    let ui: MountedUi | null = null;
    /** Who made the change being applied: the UI reports its own, the rest come from the host. */
    let source: ParameterChange['source'] = 'host';
    let gesture: ParameterChange['gesture'];

    const lfo = createLfo({
      now: () => ctx.currentTime,
      createTicker,
      tickMs: TICK_MS,
      emit(e) {
        for (const l of [...listeners]) l(e);
      },
      onChange(id, value) {
        if (source !== 'ui') ui?.update();
        const c: ParameterChange = { id, value, source };
        if (gesture) c.gesture = gesture;
        for (const w of [...watchers]) w(c);
      },
    });

    const params: ParameterInfo[] = [
      {
        id: 'shape',
        label: 'Type',
        kind: 'choice',
        min: 0,
        max: SHAPES.length - 1,
        default: 0,
        choices: [...SHAPES],
        automatable: true,
      },
      {
        id: 'amp',
        label: 'Amplitude',
        kind: 'float',
        min: -1,
        max: 1,
        default: ampOf(DEFAULTS.amp),
        automatable: true,
        format: formatAmp,
      },
      { id: 'sync', label: 'Sync', kind: 'boolean', min: 0, max: 1, default: 1, automatable: true },
      {
        id: 'freq',
        label: 'Freq',
        kind: 'float',
        min: 0,
        max: 1,
        default: DEFAULTS.freq,
        automatable: true,
        format: (v) => formatFreq(v, syncOn(lfo.value('sync'))),
      },
    ];

    const ports = new Map<string, PortHandle>(
      manifest.ports.map((info): [string, PortHandle] => [
        info.id,
        { info: info as PortHandle['info'] & { kind: 'modulation' } },
      ]),
    );

    const instance: PluginInstance = {
      ports,
      latency: 0,
      tail: 0,
      parameters: () => params,
      parameter: (id) => (isParam(id) ? lfo.value(id) : 0),
      schedule(events) {
        source = 'host';
        lfo.schedule(events);
      },
      listen(l) {
        listeners.add(l);
        return () => listeners.delete(l);
      },
      subscribe(w) {
        watchers.add(w);
        return () => watchers.delete(w);
      },
      async getState(): Promise<PluginState> {
        const data: Partial<Record<ParamId, number>> = {};
        for (const id of PARAM_IDS) data[id] = lfo.value(id);
        return { pluginId: LFO_ID, pluginVersion: LFO_VERSION, data };
      },
      async setState(s) {
        // 0.0.1 saved no data: it keeps the defaults, which match it.
        const d = (s.data ?? {}) as Record<string, unknown>;
        source = 'internal';
        for (const id of PARAM_IDS) {
          const v = d[id];
          if (typeof v === 'number') lfo.set(id, v, ctx.currentTime);
        }
        source = 'host';
      },
      mount(container) {
        ui?.destroy();
        ui = mountUi(container, {
          get: (id) => lfo.value(id),
          set(id, value, g) {
            source = 'ui';
            gesture = g;
            lfo.set(id, value, ctx.currentTime);
            source = 'host';
            gesture = undefined;
            host.markDirty();
          },
        });
      },
      unmount() {
        ui?.destroy();
        ui = null;
      },
      suspend: () => {},
      resume: () => {},
      dispose() {
        ui?.destroy();
        ui = null;
        lfo.dispose();
        listeners.clear();
        watchers.clear();
      },
    };
    return instance;
  },
};

export default factory;
