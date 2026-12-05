// The manifest alone, so vite.config.ts can write dist/manifest.json without loading the plugin.

import type { PluginManifest } from 'ivandaw-core';

/** The Play button's box: it fills the smallest window centre (CENTRE_MIN_W, the MIDI OUT column's height). */
export const UI_W = 116;
export const UI_H = 48;

export const NOTE_HOLD_ID = 'com.ivandaw.note-hold';
export const NOTE_HOLD_VERSION = '0.0.2';

export const manifest: PluginManifest = {
  id: NOTE_HOLD_ID,
  name: 'Note hold',
  vendor: 'IvanDAW',
  version: NOTE_HOLD_VERSION,
  apiVersion: 2,
  kind: 'midi',
  ports: [{ id: 'out', label: 'out', kind: 'events', direction: 'out', accepts: ['midi'] }],
  // One Play button. No parameters, so no ARM IN.
  ui: { width: UI_W, height: UI_H, resizable: false },
  features: ['state'],
};
