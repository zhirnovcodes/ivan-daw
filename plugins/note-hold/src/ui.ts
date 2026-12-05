// Note hold's UI: one Win95 toggle button. Raised "Play" = Off, sunken "Waiting" = waiting for the
// next bar line, sunken "Play" = On.

import type { PlayState } from './hold';
import { UI_H, UI_W } from './manifest';

export interface MountedUi {
  update(s: PlayState): void;
  destroy(): void;
}

const RAISED =
  'inset -1px -1px #0a0a0a, inset 1px 1px #ffffff, inset -2px -2px #808080, inset 2px 2px #dfdfdf';
const SUNKEN =
  'inset -1px -1px #ffffff, inset 1px 1px #0a0a0a, inset -2px -2px #dfdfdf, inset 2px 2px #808080';

export function mountUi(container: HTMLElement, press: () => void, initial: PlayState): MountedUi {
  const b = document.createElement('button');
  b.type = 'button';
  b.dataset.role = 'play';
  Object.assign(b.style, {
    display: 'block',
    width: `${UI_W}px`,
    height: `${UI_H}px`,
    margin: '0',
    padding: '0',
    border: 'none',
    borderRadius: '0',
    background: '#c0c0c0',
    color: '#000',
    font: '14px "Times New Roman", Times, serif',
    cursor: 'pointer',
    userSelect: 'none',
    touchAction: 'manipulation',
  } satisfies Partial<CSSStyleDeclaration>);
  // The canvas must not start dragging the window.
  const stop = (e: Event) => e.stopPropagation();
  b.addEventListener('pointerdown', stop);
  b.addEventListener('click', (e) => {
    e.stopPropagation();
    press();
  });

  const update = (s: PlayState) => {
    b.textContent = s === 'waiting' ? 'Waiting' : 'Play';
    b.style.boxShadow = s === 'off' ? RAISED : SUNKEN;
    b.style.background = s === 'on' ? '#a8e0a8' : s === 'waiting' ? '#e8e0a0' : '#c0c0c0';
    b.setAttribute('aria-pressed', s === 'off' ? 'false' : 'true');
    b.setAttribute('aria-label', s === 'waiting' ? 'Play (waiting for the next bar)' : 'Play');
    b.dataset.state = s;
  };
  update(initial);
  container.replaceChildren(b);
  return {
    update,
    destroy: () => {
      b.remove();
    },
  };
}
