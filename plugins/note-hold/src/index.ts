// Note hold, plugin API v2. Main thread only: no worklet, no audio.
// Holds C1 while the transport plays and its Play toggle is on. Design: docs/v1.1-tech-design.md, "3. Note hold".

import {
  createTicker,
  type PluginEvent,
  type PluginFactory,
  type PluginInstance,
  type PluginState,
  type PortHandle,
} from 'ivandaw-core';
import { createHold } from './hold';
import { manifest, NOTE_HOLD_ID, NOTE_HOLD_VERSION } from './manifest';
import { type MountedUi, mountUi } from './ui';

const factory: PluginFactory = {
  manifest,
  async create(host) {
    const ctx = host.audioContext;
    const listeners = new Set<(e: PluginEvent) => void>();
    let ui: MountedUi | null = null;
    const hold = createHold({
      emit: (e) => {
        for (const l of [...listeners]) l(e);
      },
      now: () => ctx.currentTime,
      createTicker,
      onState: (s) => ui?.update(s),
      addedWhilePlaying: host.transport().playing,
    });

    const ports = new Map<string, PortHandle>(
      manifest.ports.map((info): [string, PortHandle] => [
        info.id,
        { info: info as PortHandle['info'] & { kind: 'events' } },
      ]),
    );

    const instance: PluginInstance = {
      ports,
      latency: 0,
      tail: 0,
      parameters: () => [],
      parameter: () => 0,
      schedule: (events) => hold.schedule(events),
      listen(l) {
        listeners.add(l);
        return () => listeners.delete(l);
      },
      subscribe: () => () => {},
      async getState(): Promise<PluginState> {
        return {
          pluginId: NOTE_HOLD_ID,
          pluginVersion: NOTE_HOLD_VERSION,
          data: { on: hold.state() !== 'off' },
        };
      },
      async setState(s) {
        const on = (s.data as { on?: unknown } | null)?.on;
        if (typeof on === 'boolean') hold.setOn(on);
      },
      mount(container) {
        ui?.destroy();
        ui = mountUi(
          container,
          () => {
            hold.press(ctx.currentTime);
            host.markDirty();
          },
          hold.state(),
        );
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
        hold.dispose(ctx.currentTime);
        listeners.clear();
      },
    };
    return instance;
  },
};

export default factory;
