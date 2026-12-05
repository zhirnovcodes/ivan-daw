import { expect, test } from '@playwright/test';
import { drag, openDemo, portDot } from './helpers';

// Mobile version (2026-11-26, ?mobile=true): play-only for touch screens. A drag anywhere pans the camera, plugin
// windows are covered (unless the catalog says mobileCover: false), Master stays usable.
test('mobile: covered plugins, finger pan, Master and BPM still work', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openDemo(page, '/?project=sine&mobile=true');
  expect(await page.evaluate(() => window.__ivandaw?.mobile())).toBe(true);
  expect(await page.evaluate(() => window.__ivandaw?.mode())).toBe('edit');
  await expect(page.locator('html')).toHaveClass(/ivd-mobile/);
  await expect(page.getByRole('button', { name: 'Add plugin' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Sticky note' })).toHaveCount(0);
  await expect(page.locator('.ivd-play-tag')).toHaveCount(0);

  // Plugin windows are covered and their content inert; the title bar (27 px) stays live:
  // on / off and ? work, X is greyed out. Master is not covered.
  const n2 = page.locator('.ivd-node[data-node="n2"]');
  await expect(n2).toHaveClass(/ivd-covered/);
  expect(await n2.locator('.ivd-chrome').evaluate((el) => (el as HTMLElement).inert)).toBe(true);
  expect(await n2.locator('.ivd-header').evaluate((el) => (el as HTMLElement).offsetHeight)).toBe(
    27,
  );
  await expect(n2.getByRole('button', { name: 'Remove plugin' })).toBeDisabled();
  await n2.locator('.ivd-onoff').click();
  const bypassed = await page.evaluate(() => window.__ivandaw?.project());
  expect(bypassed?.nodes.find((n) => n.id === 'n2')?.bypass).toBe(true);
  await n2.locator('.ivd-onoff').click();
  // At this fitted zoom Master's window overlaps n2's title bar, so the click is sent straight to it.
  await n2.getByRole('button', { name: 'About this plugin' }).dispatchEvent('click');
  await expect(page.locator('.ivd-info-note[data-info="n2"]')).toHaveCount(1);
  await page.locator('.ivd-info-note').getByRole('button', { name: 'Close' }).click();
  await expect(page.locator('.ivd-info-note')).toHaveCount(0);
  await expect(page.locator('.ivd-node[data-node="master"]')).not.toHaveClass(/ivd-covered/);

  // A drag over a plugin's title bar pans the camera and leaves the plugin where it was.
  const project = () => page.evaluate(() => window.__ivandaw?.project());
  const camera = () => page.evaluate(() => window.__ivandaw?.camera());
  const before = await project();
  const cam = await camera();
  const box = await n2.locator('.ivd-header').boundingBox();
  if (!box) throw new Error('no header');
  await page.mouse.move(box.x + 60, box.y + 12); // on the name, past the on / off box
  await page.mouse.down();
  await page.mouse.move(box.x + 80, box.y + 68, { steps: 6 });
  await page.mouse.up();
  const after = await project();
  expect(after?.nodes).toEqual(before?.nodes);
  const moved = await camera();
  expect(moved?.x).not.toBe(cam?.x);

  // The page scrollbars are there and still move the camera.
  const thumb = page.locator('.ivd-sbar.h .ivd-sbar-thumb');
  await expect(thumb).toBeVisible();
  await expect(page.locator('.ivd-sbar.v')).toBeVisible();
  const tb = await thumb.boundingBox();
  if (!tb) throw new Error('no thumb');
  const camBefore = await camera();
  await page.mouse.move(tb.x + tb.width / 2, tb.y + tb.height / 2);
  await page.mouse.down();
  await page.mouse.move(tb.x + tb.width / 2 + 30, tb.y + tb.height / 2, { steps: 4 });
  await page.mouse.up();
  expect((await camera())?.x).not.toBe(camBefore?.x);

  // Master's Volume / Pan (top bar) and BPM − / + still change the sound.
  await page.getByRole('slider', { name: 'Master pan' }).fill('0.5');
  const bpm = (await project())?.transport.bpm ?? 0;
  await page.getByRole('button', { name: 'Faster' }).click();
  const changed = await project();
  expect(changed?.nodes.find((n) => n.id === 'master')?.pan).toBe(0.5);
  expect(changed?.transport.bpm).toBeGreaterThan(bpm);
});

test('the catalog leaves MusicHands uncovered on mobile and covers the rest', async ({ page }) => {
  const res = await page.request.get('/plugins/catalog.json');
  const { plugins } = (await res.json()) as { plugins: { id: string; mobileCover?: boolean }[] };
  const hands = plugins.find((p) => p.id === 'com.ivandaw.musichands');
  if (hands) expect(hands.mobileCover).toBe(false);
  for (const p of plugins.filter((x) => x.id !== 'com.ivandaw.musichands')) {
    expect(p.mobileCover, p.id).toBe(true);
  }
});

test('?mobile=true is mobile whatever the mode; ?mobile=false is desktop', async ({ page }) => {
  await openDemo(page, '/?project=sine&mode=play_only&mobile=true');
  expect(await page.evaluate(() => window.__ivandaw?.mobile())).toBe(true);
  await expect(page.locator('html')).toHaveClass(/ivd-mobile/);
  await expect(page.getByRole('button', { name: 'Add plugin' })).toHaveCount(0);
  await openDemo(page, '/?project=sine&mobile=false');
  expect(await page.evaluate(() => window.__ivandaw?.mobile())).toBe(false);
  await expect(page.locator('html')).not.toHaveClass(/ivd-mobile/);
});

test('mobile + dev: small Add plugin and Sticky note under the top panel; notes edit on tap', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openDemo(page, '/?project=sine&mode=dev&mobile=true');
  const add = page.getByRole('button', { name: 'Add plugin' });
  const sticky = page.getByRole('button', { name: 'Sticky note' });
  await expect(add).toBeVisible();
  await expect(sticky).toBeVisible();
  // The presets panel sits above the lower scrollbar, not over it.
  const presets = await page.locator('.ivp-presets').boundingBox();
  const hbar = await page.locator('.ivd-sbar.h').boundingBox();
  expect(presets && hbar && presets.y + presets.height <= hbar.y).toBe(true);
  // Under the panel, right-aligned with it, and small.
  const top = await page.locator('#ivd-top').boundingBox();
  const box = await sticky.boundingBox();
  if (!top || !box) throw new Error('no boxes');
  expect(box.y).toBeGreaterThanOrEqual(top.y + top.height);
  expect(Math.abs(box.x + box.width - (top.x + top.width))).toBeLessThan(2);
  expect(box.height).toBeLessThanOrEqual(32);

  await page.screenshot({ path: 'test-results/mobile-dev-add.png' });
  await add.click();
  const item = page.locator('.ivp-menu button[data-plugin]').first();
  await expect(item).toBeVisible();
  const before = await page.evaluate(() => window.__ivandaw?.project().nodes.length ?? 0);
  await item.click();
  await expect
    .poll(() => page.evaluate(() => window.__ivandaw?.project().nodes.length))
    .toBe(before + 1);

  await sticky.click();
  await expect(page.locator('.ivd-note textarea')).toBeFocused();
  await page.keyboard.type('hello');
  expect(await page.evaluate(() => window.__ivandaw?.project().notes?.[0]?.text)).toBe('hello');
});

test('mobile + dev: plugins move, cables can be removed and drawn, nothing is covered', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openDemo(page, '/?project=sine&mode=dev&mobile=true');
  await expect(page.locator('.ivd-covered')).toHaveCount(0);
  const project = () => page.evaluate(() => window.__ivandaw?.project());
  const camera = () => page.evaluate(() => window.__ivandaw?.camera());

  // The title bar moves the window (down, clear of the note generator); the camera stays put.
  const cam = await camera();
  const before = (await project())?.nodes.find((n) => n.id === 'n2');
  const box = await page.locator('.ivd-node[data-node="n2"] .ivd-header').boundingBox();
  if (!box) throw new Error('no header');
  await page.mouse.move(box.x + 60, box.y + 8);
  await page.mouse.down();
  await page.mouse.move(box.x + 60, box.y + 120, { steps: 6 });
  await page.mouse.up();
  const after = (await project())?.nodes.find((n) => n.id === 'n2');
  expect(after?.y).toBeGreaterThan(before?.y ?? 0);
  expect(await camera()).toEqual(cam);

  // Pick cable c1 (n1 → n2) and delete it.
  // Click a point on the cable that nothing (such as the presets panel) covers.
  const spot = await page.evaluate(() => {
    const hit = document.querySelector<SVGPathElement>('.ivd-cable-g[data-cable="c1"] .ivd-hit');
    if (!hit) return undefined;
    const m = hit.getScreenCTM();
    const len = hit.getTotalLength();
    for (let i = 1; i < 20; i++) {
      const p = hit.getPointAtLength((len * i) / 20);
      const x = (m?.a ?? 1) * p.x + (m?.e ?? 0);
      const y = (m?.d ?? 1) * p.y + (m?.f ?? 0);
      if (document.elementFromPoint(x, y) === hit) return { x, y };
    }
    return undefined;
  });
  if (!spot) throw new Error('cable c1 is covered');
  await page.mouse.click(spot.x, spot.y);
  await page.keyboard.press('Delete');
  expect((await project())?.cables.map((c) => c.id)).toEqual(['c2']);

  // Draw it again from the note generator's output to the synth's input.
  await drag(page, portDot('n1', 'out', 'out'), portDot('n2', 'in', 'in'));
  const cables = (await project())?.cables ?? [];
  expect(cables).toHaveLength(2);
  expect(cables.some((c) => c.from.node === 'n1' && c.to.node === 'n2')).toBe(true);
});

test('mobile + dev: plugins can be edited (parameters, volume, on / off, remove)', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openDemo(page, '/?project=sine&mode=dev&mobile=true');
  const project = () => page.evaluate(() => window.__ivandaw?.project());
  const n2 = page.locator('.ivd-node[data-node="n2"]');
  const node = async (id: string) => (await project())?.nodes.find((n) => n.id === id);

  // A real pointer drag along a slider (fill() would skip the touch handler).
  const slide = async (sel: string): Promise<void> => {
    const b = await n2.locator(sel).boundingBox();
    if (!b) throw new Error(`no ${sel}`);
    await page.mouse.move(b.x + 2, b.y + b.height / 2);
    await page.mouse.down();
    await page.mouse.move(b.x + b.width - 2, b.y + b.height / 2, { steps: 6 });
    await page.mouse.up();
  };
  const levelBefore = (await node('n2'))?.params.level;
  await slide('.ivp-prow[data-param="level"] input');
  expect((await node('n2'))?.params.level).not.toBe(levelBefore);
  await slide('input[data-control="gain"]');
  expect((await node('n2'))?.gain).not.toBe(1);

  await n2.locator('.ivd-onoff').click();
  expect((await node('n2'))?.bypass).toBe(true);
  // At this width Master's window overlaps the synth's X, so click the button itself.
  await expect(n2.getByRole('button', { name: 'Remove plugin' })).toBeEnabled();
  await n2.getByRole('button', { name: 'Remove plugin' }).dispatchEvent('click');
  await page
    .getByRole('alertdialog', { name: 'Remove plugin' })
    .getByRole('button', { name: 'Yes' })
    .click();
  await expect.poll(() => node('n2')).toBeUndefined();
});

test.describe('on a touch screen', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });
  test('mobile is detected when ?mobile= is missing, and ?mobile=false overrides it', async ({
    page,
  }) => {
    await openDemo(page, '/?project=sine');
    expect(await page.evaluate(() => window.__ivandaw?.mobile())).toBe(true);
    await openDemo(page, '/?project=sine&mobile=false');
    expect(await page.evaluate(() => window.__ivandaw?.mobile())).toBe(false);
  });
});
