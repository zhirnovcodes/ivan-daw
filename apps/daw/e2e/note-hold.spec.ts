import { expect, test } from '@playwright/test';
import { addNode, openDemo, rms } from './helpers';

// v1.1 T9 + T12: a held note from Note hold makes Beatality play; Stop silences it.
// 2026-12-05: adding Beatality brings its own Note hold, already cabled in.
test('Beatality comes with a Note hold: sound on Play, silence on Stop', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 1000 });
  await openDemo(page, '/?project=sine');
  // Clear the v1 demo's generator so only Note hold drives anything.
  await page.locator('.ivd-node[data-node="n1"] .ivd-header').click();
  await page.keyboard.press('Delete');

  const beat = await addNode(page, /Beatality/);
  await expect
    .poll(() =>
      page.evaluate((b) => {
        const p = window.__ivandaw?.project();
        const c = p?.cables.find((x) => x.to.node === b && x.to.port === 'in');
        return p?.nodes.find((n) => n.id === c?.from.node)?.plugin;
      }, beat),
    )
    .toBe('com.ivandaw.note-hold');

  await page.evaluate(() => window.__ivandaw?.play());
  await expect.poll(() => rms(page), { timeout: 5_000 }).toBeGreaterThan(0.01);
  await page.evaluate(() => window.__ivandaw?.stop());
  await expect.poll(() => rms(page), { timeout: 2_000 }).toBeLessThan(0.001);
});

// 2026-12-05: one Play toggle. Playing: On -> Off releases the note; Off -> Waiting until the next bar
// line, then On.
test('Note hold Play toggle', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 1000 });
  await openDemo(page);
  const hold = page.locator('.ivd-node[data-node="n1"]');
  const btn = hold.locator('button[data-role="play"]');
  await expect(btn).toHaveAttribute('data-state', 'on');
  await page.evaluate(() => window.__ivandaw?.play());
  await expect.poll(() => rms(page), { timeout: 5_000 }).toBeGreaterThan(0.01);

  await btn.click();
  await expect(btn).toHaveAttribute('data-state', 'off');
  await expect.poll(() => rms(page), { timeout: 2_000 }).toBeLessThan(0.001);

  await btn.click();
  await expect(btn).toHaveText('Waiting');
  await expect.poll(() => rms(page), { timeout: 4_000 }).toBeGreaterThan(0.01);
  await expect(btn).toHaveAttribute('data-state', 'on');
  await page.evaluate(() => window.__ivandaw?.stop());
});

// 2026-12-05: Beatality added mid-song. Its Note hold joins Waiting and starts on the next bar; the
// router hands the held note to Beatality whenever Beatality finishes loading.
test('Beatality added while playing starts playing', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 1000 });
  await openDemo(page, '/?project=sine');
  await page.locator('.ivd-node[data-node="n1"] .ivd-header').click();
  await page.keyboard.press('Delete');
  await page.evaluate(() => window.__ivandaw?.play());

  const beat = await addNode(page, /Beatality/);
  const holdId = await page.evaluate(
    (b) => window.__ivandaw?.project().cables.find((c) => c.to.node === b)?.from.node,
    beat,
  );
  const btn = page.locator(`.ivd-node[data-node="${holdId}"] button[data-role="play"]`);
  await expect(btn).toHaveAttribute('data-state', /waiting|on/);
  await expect.poll(() => rms(page), { timeout: 10_000 }).toBeGreaterThan(0.01);
  await expect(btn).toHaveAttribute('data-state', 'on');
  await page.evaluate(() => window.__ivandaw?.stop());
});
