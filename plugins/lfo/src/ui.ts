// The LFO's own UI in the DAW's Win95 look. It sits in the host page, so it uses the host's shared
// w95-* classes (apps/daw/src/panels/w95.ts): w95-select, w95-range (the Volume / Pan slider),
// w95-btn. Layout, UI_W x UI_H:
//   TYPE  [Sine        v]
//   AMP   ----|----  +1.00
//   [Sync]  (o)  FREQ 4 beats
// Amp: double-click resets to +1. Sync: toggle (pressed = on).
// Freq: round knob with a dot; drag up/down (Shift = fine), scroll, double-click to reset.

import { UI_H, UI_W } from './manifest';
import {
  ampOf,
  ampToNorm,
  clamp01,
  DEFAULTS,
  formatAmp,
  formatFreq,
  type ParamId,
  SHAPES,
  shapeIndex,
  shapeToNorm,
  syncOn,
} from './params';

export interface UiBridge {
  get(id: ParamId): number;
  /** A normalized change from the UI. `gesture` frames a drag. */
  set(id: ParamId, value: number, gesture?: 'begin' | 'end'): void;
}

export interface MountedUi {
  /** Redraw after automation, state load, ... */
  update(): void;
  destroy(): void;
}

const SVG_NS = 'http://www.w3.org/2000/svg';

/** The knob: a raised Win95 disc with a black dot at the current position. */
const KNOB_SIZE = 36;
const KNOB_R = 15;
const DOT_R = 2.5;
const DOT_DIST = KNOB_R - 6;
const MIN_ANGLE = (3 * Math.PI) / 4; // bottom-left, screen coords (y down)
const SWEEP = (3 * Math.PI) / 2; // 270 degrees, clockwise
const DRAG_PX = 150; // full range
const FINE = 0.1;
const LABEL_W = 40;

/** Where the dot sits for a 0..1 value, relative to the knob centre. */
export function dotOffset(value: number, dist = DOT_DIST): { x: number; y: number } {
  const a = MIN_ANGLE + SWEEP * clamp01(value);
  return { x: dist * Math.cos(a), y: dist * Math.sin(a) };
}

function div(style: Partial<CSSStyleDeclaration>, text?: string): HTMLDivElement {
  const d = document.createElement('div');
  Object.assign(d.style, style);
  if (text !== undefined) d.textContent = text;
  return d;
}

const row = (): HTMLDivElement =>
  div({ display: 'flex', alignItems: 'center', gap: '6px', height: '21px' });

const label = (text: string): HTMLDivElement =>
  div({ width: `${LABEL_W}px`, flex: 'none', textTransform: 'uppercase' }, text);

function svgEl<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Record<string, string | number>,
): SVGElementTagNameMap[K] {
  const e = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  return e;
}

export function mountUi(container: HTMLElement, bridge: UiBridge): MountedUi {
  const root = div({
    width: `${UI_W}px`,
    height: `${UI_H}px`,
    boxSizing: 'border-box',
    padding: '6px 8px',
    display: 'flex',
    flexDirection: 'column',
    gap: '6px',
    background: 'var(--w95-face, #c0c0c0)',
    userSelect: 'none',
  });
  root.className = 'w95';
  root.dataset.role = 'lfo';

  const cleanups: (() => void)[] = [];
  const on = <K extends keyof HTMLElementEventMap>(
    t: HTMLElement | SVGElement,
    type: K,
    fn: (e: HTMLElementEventMap[K]) => void,
    opts?: AddEventListenerOptions,
  ) => {
    const l = fn as EventListener;
    t.addEventListener(type, l, opts);
    cleanups.push(() => t.removeEventListener(type, l));
  };
  // The canvas must not start dragging the window from any control.
  on(root, 'pointerdown', (e) => e.stopPropagation());

  // Type.
  const typeRow = row();
  const selWrap = div({ flex: '1', minWidth: '0' });
  selWrap.className = 'w95-select';
  const sel = document.createElement('select');
  sel.dataset.param = 'shape';
  sel.setAttribute('aria-label', 'LFO type');
  SHAPES.forEach((name, i) => {
    const o = document.createElement('option');
    o.value = String(i);
    o.textContent = name;
    sel.append(o);
  });
  selWrap.append(sel);
  typeRow.append(label('Type'), selWrap);
  on(sel, 'change', () => bridge.set('shape', shapeToNorm(Number(sel.value))));

  // Amplitude: -1..1, the same slider as Volume / Pan.
  const ampRow = row();
  const amp = document.createElement('input');
  amp.type = 'range';
  amp.className = 'w95-range';
  amp.min = '-1';
  amp.max = '1';
  amp.step = '0.01';
  amp.dataset.param = 'amp';
  amp.setAttribute('aria-label', 'Amplitude');
  amp.style.flex = '1';
  amp.style.minWidth = '0';
  const ampValue = div({ width: '38px', flex: 'none', textAlign: 'right' });
  ampRow.append(label('Amp'), amp, ampValue);
  on(amp, 'input', () => {
    bridge.set('amp', ampToNorm(Number(amp.value)));
    ampValue.textContent = formatAmp(Number(amp.value));
  });
  on(amp, 'dblclick', () => {
    bridge.set('amp', DEFAULTS.amp);
    update();
  });

  // Sync toggle + Freq knob.
  const freqRow = div({
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    height: `${KNOB_SIZE}px`,
  });
  const sync = document.createElement('button');
  sync.type = 'button';
  sync.className = 'w95-btn';
  sync.dataset.param = 'sync';
  sync.textContent = 'Sync';
  sync.style.width = `${LABEL_W + 18}px`;
  sync.style.flex = 'none';
  on(sync, 'click', (e) => {
    e.stopPropagation();
    bridge.set('sync', syncOn(bridge.get('sync')) ? 0 : 1);
    update();
  });

  const c = KNOB_SIZE / 2;
  const svg = svgEl('svg', {
    width: KNOB_SIZE,
    height: KNOB_SIZE,
    viewBox: `0 0 ${KNOB_SIZE} ${KNOB_SIZE}`,
  });
  Object.assign(svg.style, {
    display: 'block',
    flex: 'none',
    cursor: 'ns-resize',
    touchAction: 'none',
  });
  svg.dataset.param = 'freq';
  svg.setAttribute('role', 'slider');
  svg.setAttribute('aria-label', 'Freq');
  const title = svgEl('title', {});
  const dot = svgEl('circle', { r: DOT_R, fill: '#000' });
  svg.append(
    title,
    // Win95 raised bevel: dark bottom-right, white top-left, face on top.
    svgEl('circle', { cx: c + 1, cy: c + 1, r: KNOB_R, fill: '#000' }),
    svgEl('circle', { cx: c - 1, cy: c - 1, r: KNOB_R, fill: '#fff' }),
    svgEl('circle', { cx: c + 0.5, cy: c + 0.5, r: KNOB_R - 1, fill: '#808080' }),
    svgEl('circle', { cx: c - 0.5, cy: c - 0.5, r: KNOB_R - 1, fill: '#dfdfdf' }),
    svgEl('circle', { cx: c, cy: c, r: KNOB_R - 2, fill: '#c0c0c0' }),
    dot,
  );
  const freqText = div({ display: 'flex', flexDirection: 'column', minWidth: '0' });
  const freqValue = div({ whiteSpace: 'nowrap' });
  freqText.append(div({ textTransform: 'uppercase' }, 'Freq'), freqValue);
  freqRow.append(sync, svg, freqText);

  let drag: { y: number; start: number; id: number } | null = null;
  on(svg, 'pointerdown', (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    svg.setPointerCapture(e.pointerId);
    drag = { y: e.clientY, start: bridge.get('freq'), id: e.pointerId };
    bridge.set('freq', drag.start, 'begin');
  });
  on(svg, 'pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const scale = e.shiftKey ? FINE : 1;
    bridge.set('freq', clamp01(drag.start + ((drag.y - e.clientY) / DRAG_PX) * scale));
    update();
  });
  const end = (e: PointerEvent) => {
    if (!drag || e.pointerId !== drag.id) return;
    drag = null;
    bridge.set('freq', bridge.get('freq'), 'end');
  };
  on(svg, 'pointerup', end);
  on(svg, 'pointercancel', end);
  on(
    svg,
    'wheel',
    (e) => {
      e.preventDefault();
      e.stopPropagation();
      // Synced: one step per notch; free: a small turn.
      const step = syncOn(bridge.get('sync')) ? 1 / 16 : e.shiftKey ? 0.005 : 0.03;
      bridge.set('freq', clamp01(bridge.get('freq') - step * Math.sign(e.deltaY)));
      update();
    },
    { passive: false },
  );
  on(svg, 'dblclick', (e) => {
    e.preventDefault();
    e.stopPropagation();
    bridge.set('freq', DEFAULTS.freq);
    update();
  });

  function update(): void {
    const shape = String(shapeIndex(bridge.get('shape')));
    if (sel.value !== shape) sel.value = shape;

    const a = ampOf(bridge.get('amp'));
    if (document.activeElement !== amp) amp.value = String(a);
    ampValue.textContent = formatAmp(a);

    const s = syncOn(bridge.get('sync'));
    sync.classList.toggle('on', s);
    sync.setAttribute('aria-pressed', String(s));

    const f = bridge.get('freq');
    const p = dotOffset(f);
    dot.setAttribute('cx', String(c + p.x));
    dot.setAttribute('cy', String(c + p.y));
    const text = formatFreq(f, s);
    freqValue.textContent = text;
    title.textContent = `Freq ${text}`;
    svg.setAttribute('aria-valuetext', text);
  }

  root.append(typeRow, ampRow, freqRow);
  update();
  container.append(root);
  return {
    update,
    destroy() {
      for (const x of cleanups) x();
      root.remove();
    },
  };
}
