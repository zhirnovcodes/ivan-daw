// v1.2: Win95 look (docs/v1.2-redesign.md, "1. Look"). Tokens and building blocks: w95.ts. Class prefix: ivp-.
export const PANELS_CSS = `
.ivp-bar, .ivp-node, .ivp-menu { font: 13px/1.2 var(--w95-font); color: #000; background: var(--w95-face);
  box-sizing: border-box; -webkit-font-smoothing: none; }
.ivp-bar { height: 100%; display: flex; align-items: center; gap: 8px; padding: 0 8px; }
.ivp-bar .ivp-icon-btn { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 2px;
  min-width: 72px; height: 54px; padding: 3px 6px; }
.ivp-bar .ivp-icon-btn:active:not(:disabled) { padding: 4px 5px 2px 7px; }
.ivp-bar .ivp-icon-btn:disabled .ivp-icon { opacity: 0.45; filter: grayscale(1); }
.ivp-bar .ivp-icon-btn:disabled { color: var(--w95-shadow); text-shadow: 1px 1px var(--w95-light); cursor: default; }
.ivp-bar .ivp-icon-btn[hidden] { display: none; }
.ivp-icon { width: 32px; height: 32px; display: block; }
.ivp-icon svg { display: block; }
.ivp-caption { white-space: nowrap; }
.ivp-sep { width: 2px; align-self: stretch; margin: 6px 4px; box-shadow: var(--w95-groove); }
.ivp-bar button, .ivp-node button, .ivp-menu button { font: inherit; color: #000; background: var(--w95-face); border: 0;
  border-radius: 0; box-shadow: var(--w95-raised); padding: 4px 12px; min-height: 23px; cursor: pointer; }
.ivp-bar button:active:not(:disabled), .ivp-node button:active:not(:disabled) { box-shadow: var(--w95-pressed); }
.ivp-bar button:focus-visible, .ivp-node button:focus-visible { outline: 1px dotted #000; outline-offset: -5px; }
.ivp-play { min-width: 64px; }
/* Record (2026-11-28): a circle and the time left. Dark red = off, fading red = starts on Play, red = recording. */
.ivp-rec-group { display: inline-flex; align-items: center; gap: 5px; }
.ivp-bar .ivp-rec { min-width: 0; width: 24px; padding: 0; display: inline-flex; align-items: center; justify-content: center; }
.ivp-rec-dot { width: 12px; height: 12px; border-radius: 50%; background: #800000; }
.ivp-rec-cap { min-width: 4ch; font-variant-numeric: tabular-nums; color: #000; }
.ivp-rec-cap.warn { color: #E00000; }
.ivp-rec[data-state="armed"] .ivp-rec-dot { background: #E00000; animation: ivp-rec-fade 0.8s ease-in-out infinite alternate; }
.ivp-rec[data-state="recording"] .ivp-rec-dot { background: #E00000; }
.ivp-bar .ivp-rec:disabled .ivp-rec-dot { opacity: 0.45; }
@keyframes ivp-rec-fade { from { opacity: 1; } to { opacity: 0.15; } }
@media (prefers-reduced-motion: reduce) { .ivp-rec[data-state="armed"] .ivp-rec-dot { animation: none; opacity: 0.45; } }
.ivp-bpm { display: flex; align-items: center; gap: 8px; }
.ivp-bpm input { width: 56px; text-align: left; font: inherit; color: #000; background: var(--w95-field); border: 0; border-radius: 0;
  box-shadow: var(--w95-sunken); padding: 3px 5px; height: 21px; box-sizing: border-box; outline: none; -moz-appearance: textfield; }
.ivp-bpm input::-webkit-inner-spin-button, .ivp-bpm input::-webkit-outer-spin-button { -webkit-appearance: none; margin: 0; }
.ivp-beat { min-width: 48px; height: 21px; box-sizing: border-box; padding: 3px 6px; box-shadow: var(--w95-sunken); }
.ivp-spacer { flex: 1; }
.ivp-master { display: grid; grid-template-columns: auto; gap: 2px; width: 220px; }
.ivp-master-row { display: flex; align-items: center; gap: 6px; text-transform: uppercase; }
.ivp-master-row span { width: 56px; flex: none; }
.ivp-master-row input { flex: 1; min-width: 0; }
.ivp-master-row input:disabled { opacity: 0.4; }
.ivp-prow { height: var(--row, 24px); display: grid; grid-template-columns: 82px 1fr 52px; align-items: center; gap: 6px; }
.ivp-pname { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ivp-pctl { display: flex; align-items: center; gap: 4px; min-width: 0; }
.ivp-pctl .w95-range { flex: 1; min-width: 0; }
.ivp-pctl .w95-select { flex: 1; min-width: 0; }
.ivp-pval { text-align: right; overflow: hidden; white-space: nowrap; }
.ivp-step { min-height: 19px; width: 22px; padding: 0; }
.ivp-trig { min-height: 19px; padding: 1px 8px; }
.ivp-prow.ivp-bound { color: var(--w95-shadow); }
/* Greyed-out Win95 text, e.g. Play while plugins load. */
.ivp-bar button:disabled { color: var(--w95-shadow); text-shadow: 1px 1px var(--w95-light); cursor: default; }
.ivp-menu { font: 13px/1.2 var(--w95-font); color: #000; background: var(--w95-face);
  box-sizing: border-box; -webkit-font-smoothing: none; }
.ivp-bar { height: 100%; display: flex; align-items: center; gap: 8px; padding: 0 8px; }
.ivp-bar .ivp-icon-btn { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 2px;
  min-width: 72px; height: 54px; padding: 3px 6px; }
.ivp-bar .ivp-icon-btn:active:not(:disabled) { padding: 4px 5px 2px 7px; }
.ivp-bar .ivp-icon-btn:disabled .ivp-icon { opacity: 0.45; filter: grayscale(1); }
.ivp-bar .ivp-icon-btn:disabled { color: var(--w95-shadow); text-shadow: 1px 1px var(--w95-light); cursor: default; }
.ivp-bar .ivp-icon-btn[hidden] { display: none; }
.ivp-icon { width: 32px; height: 32px; display: block; }
.ivp-icon svg { display: block; }
.ivp-caption { white-space: nowrap; }
.ivp-sep { width: 2px; align-self: stretch; margin: 6px 4px; box-shadow: var(--w95-groove); }
.ivp-bar button, .ivp-node button, .ivp-menu button { font: inherit; color: #000; background: var(--w95-face); border: 0;
  border-radius: 0; box-shadow: var(--w95-raised); padding: 4px 12px; min-height: 23px; cursor: pointer; }
.ivp-bar button:active:not(:disabled), .ivp-node button:active:not(:disabled) { box-shadow: var(--w95-pressed); }
.ivp-bar button:focus-visible, .ivp-node button:focus-visible { outline: 1px dotted #000; outline-offset: -5px; }
.ivp-play { min-width: 64px; }
.ivp-bpm { display: flex; align-items: center; gap: 8px; }
.ivp-bpm input { width: 56px; text-align: left; font: inherit; color: #000; background: var(--w95-field); border: 0; border-radius: 0;
  box-shadow: var(--w95-sunken); padding: 3px 5px; height: 21px; box-sizing: border-box; outline: none; -moz-appearance: textfield; }
.ivp-bpm input::-webkit-inner-spin-button, .ivp-bpm input::-webkit-outer-spin-button { -webkit-appearance: none; margin: 0; }
.ivp-beat { min-width: 48px; height: 21px; box-sizing: border-box; padding: 3px 6px; box-shadow: var(--w95-sunken); }
.ivp-spacer { flex: 1; }
.ivp-node { width: 260px; height: 100%; overflow-y: auto; padding: 12px; box-shadow: var(--w95-raised);
  display: flex; flex-direction: column; gap: 10px; }
.ivp-node[hidden] { display: none; }
.ivp-title { font-size: 13px; background: var(--w95-title); color: #fff; padding: 2px 4px; margin: -9px -9px 0; }
.ivp-kind { color: inherit; opacity: 0.8; }
.ivp-status { color: #000; }
.ivp-status.error { color: #000; font-weight: 700; }
.ivp-err { background: var(--w95-field); box-shadow: var(--w95-sunken); padding: 6px 8px; word-break: break-word; }
.ivp-sect { margin-top: 4px; box-shadow: 0 -1px var(--w95-shadow), 0 -2px 0 -1px var(--w95-light) inset; padding-top: 8px; }
.ivp-src { grid-column: 1 / -1; color: var(--c-arm); }
.ivp-src:empty { display: none; }
.ivp-row.ivp-bound input, .ivp-row.ivp-bound button { opacity: 0.45; }
.ivp-row { display: grid; grid-template-columns: 1fr auto; gap: 2px 8px; align-items: center; }
.ivp-row label { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ivp-val { font-variant-numeric: tabular-nums; text-align: right; }
.ivp-row input[type=range] { grid-column: 1 / -1; width: 100%; margin: 0; accent-color: var(--w95-title); }
.ivp-row select { grid-column: 1 / -1; font: inherit; color: #000; background: var(--w95-field); border: 0; border-radius: 0;
  box-shadow: var(--w95-sunken); padding: 3px; }
.ivp-stepper { grid-column: 1 / -1; display: flex; align-items: center; gap: 8px; }
.ivp-stepper span { min-width: 3ch; text-align: center; font-variant-numeric: tabular-nums; }
.ivp-note { color: #000; }
.ivp-remove { margin-top: 8px; align-self: flex-start; }
.ivp-menu { position: fixed; top: 80px; right: 16px; width: 240px; max-height: 70vh; overflow-y: auto;
  box-shadow: var(--w95-raised); padding: 3px; z-index: 900; }
.ivp-menu[hidden] { display: none; }
.ivp-menu button { display: flex; width: 100%; justify-content: space-between; gap: 8px; box-shadow: none; text-align: left;
  padding: 3px 12px; }
.ivp-menu button:hover, .ivp-menu button:focus-visible { background: var(--w95-select); color: #fff; outline: none; }
.ivp-menu .ivp-kind { opacity: 0.7; }
.ivp-menu .ivp-note { padding: 6px 8px; }
.ivp-bar .ivp-bpm-step { min-width: 0; padding: 0; width: 32px; }

/* Mobile mode (2026-11-26): the shell sets html.ivd-mobile. Row 1: transport; row 2: Master. */
.ivd-mobile .ivp-bar { flex-wrap: wrap; align-content: center; gap: 4px 6px; padding: 4px 6px; }
.ivd-mobile .ivp-bar button { min-height: 32px; touch-action: manipulation; }
.ivd-mobile .ivp-play { min-width: 60px; padding: 4px 8px; }
.ivd-mobile .ivp-stop { padding: 4px 8px; }
.ivd-mobile .ivp-bpm { gap: 4px; }
/* 16 px stops iOS from zooming the page when the field gets focus. */
.ivd-mobile .ivp-bpm input { width: 62px; height: 32px; font-size: 16px; }
.ivd-mobile .ivp-beat { margin-left: auto; height: 32px; padding: 8px 6px; }
.ivd-mobile .ivp-master { width: 100%; grid-template-columns: 1fr 1fr; gap: 12px; }
.ivd-mobile .ivp-master-row span { width: auto; }
.ivd-mobile .ivp-master-row input { height: 24px; touch-action: none; }
/* Mobile + dev (2026-12-05): small Add plugin / Sticky note buttons under the top panel, on the right.
   #ivd-top is the positioned parent, so top: 100% is its bottom edge. */
.ivp-mobile-add { position: absolute; top: 100%; right: 0; margin-top: 4px; display: flex; gap: 4px;
  font: 12px/1.2 var(--w95-font); -webkit-font-smoothing: none; }
.ivp-mobile-add .ivp-icon-btn { display: flex; align-items: center; gap: 4px; height: 28px; padding: 2px 6px;
  font: inherit; color: #000; background: var(--w95-face); border: 0; border-radius: 0; box-shadow: var(--w95-raised);
  cursor: pointer; touch-action: manipulation; }
.ivp-mobile-add .ivp-icon-btn:active { box-shadow: var(--w95-pressed); }
.ivp-mobile-add .ivp-icon, .ivp-mobile-add .ivp-icon svg { width: 20px; height: 20px; }
/* The add menu opens under those buttons. */
.ivd-mobile .ivp-menu { top: calc(max(44px, calc(env(safe-area-inset-top) + 8px)) + 112px);
  right: max(8px, env(safe-area-inset-right)); max-height: 60vh; }
.ivd-mobile .ivp-menu button { min-height: 36px; }
`;
