const { test, expect } = require('@playwright/test');

test('corner dock uses compact reset text when a wide composer cannot be anchored', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('http://127.0.0.1:4173/provider?theme=dark');
  await page.locator('#composer').evaluate(el => { Object.assign(el.style, { top: '16px', bottom: 'auto', width: '800px' }); });
  const bar = page.locator('#cum-bar');
  await expect(bar).toBeVisible();
  await expect(bar).not.toHaveClass(/cum-composer/);
  await page.screenshot({ path: testInfo.outputPath('fallback.png') });
  const resets = await bar.locator('.cum-reset').evaluateAll(els => els.map(el => ({ text: el.textContent, width: el.clientWidth, scroll: el.scrollWidth })));
  expect(resets.every(el => el.scroll <= el.width)).toBe(true);
});

test('a docked narrow meter can reattach when widening or minimizing makes it fit', async ({ page }) => {
  await page.setViewportSize({width:1200, height:700});
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.goto('http://127.0.0.1:4173/provider?provider=codex');
  const card = page.locator('#composer');
  const bar = page.locator('#cum-bar');
  await expect(bar).toBeVisible();
  await card.evaluate(el => Object.assign(el.style, {width:'320px', top:'65px', bottom:'auto'}));
  await expect(bar).not.toHaveClass(/cum-composer/);
  await card.evaluate(el => { el.style.width = '800px'; });
  await expect(bar).toHaveClass(/cum-composer/);
  await card.evaluate(el => { el.style.width = '320px'; });
  await expect(bar).not.toHaveClass(/cum-composer/);
  await page.getByRole('button', {name:'Minimize usage'}).click();
  await expect(bar).toHaveClass(/cum-composer/);
  await expect.poll(() => bar.evaluate(el => document.querySelector('#composer').getBoundingClientRect().top - el.getBoundingClientRect().bottom)).toBeCloseTo(6, 0);
});

test('missing reset or quota data keeps remaining values aligned without overflow', async ({ page }) => {
  await page.route('http://127.0.0.1:4173/provider?**', async route => {
    const response = await route.fetch();
    const body = (await response.text()).replace('five:{pct:38,resetMs:Date.now()+8280000},weekly:{pct:76,resetMs:Date.now()+316800000}', 'five:null,weekly:{pct:100}');
    await route.fulfill({ response, body });
  });
  await page.goto('http://127.0.0.1:4173/provider?theme=dark');
  for (const width of [240, 520, 760]) {
    await page.locator('#composer').evaluate((el, w) => el.style.width = w + 'px', width);
    await expect.poll(() => page.locator('#cum-bar').evaluate(el => el.getBoundingClientRect().width)).toBe(width);
    await expect(page.locator('.cum-pct').first()).toHaveText('—');
    await expect(page.locator('.cum-pct').last()).toHaveText('100%');
    expect(await page.locator('#cum-bar').evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    await expect(page.locator('.cum-reset').last()).toBeHidden();
  }
});

test('viewport-capped wide composer uses compact reset text', async ({ page }) => {
  await page.setViewportSize({ width: 700, height: 800 });
  await page.goto('http://127.0.0.1:4173/provider?theme=dark');
  await page.locator('#composer').evaluate(el => { el.style.width = '800px'; });
  const bar = page.locator('#cum-bar');
  await expect(bar).toHaveClass(/cum-compact/);
  await expect.poll(() => bar.evaluate(el => el.getBoundingClientRect().width)).toBe(668);
  expect(await bar.locator('.cum-reset').evaluateAll(els => els.every(el => el.scrollWidth <= el.clientWidth))).toBe(true);
});

test('wide quota bars show the full stale timestamp at the 760px breakpoint', async ({ page }, testInfo) => {
  await page.setViewportSize({width:808, height:360});
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.goto('http://127.0.0.1:4173/provider?provider=gemini&theme=dark');
  await page.evaluate(() => {
    UsageGemini.fetchUsage = async () => ({
      five:{pct:99.9}, weekly:{pct:100}, at:Date.now() - 4 * 86400000
    });
  });
  await page.getByRole('button', {name:'Refresh Gemini usage'}).click();
  const bar = page.locator('#cum-bar');
  await expect(bar).toHaveAttribute('data-state','stale');
  const updated = bar.locator('.cum-updated');
  await expect(updated).toHaveText('stale · 4d ago');
  await bar.screenshot({path:testInfo.outputPath('stale-timestamp.png')});
  expect(await updated.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  expect(await bar.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
});
