const { test, expect } = require('@playwright/test');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '../..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
// Synthetic local pages exercise Chromium layout/observers without a login or network.
for (const [host, card] of [
  ['claude.ai', 'data-testid="composer"'],
  ['chatgpt.com', 'data-composer-surface-variant="default"'],
  ['gemini.google.com', 'class="input-area-container"']
]) {
  test(host + ' positions above attachments, follows resize and preserves drafts', async ({ page }) => {
    await page.route('**/*', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html><html class="dark"><body>' +
      '<style>body{margin:0} #composer{position:fixed;bottom:24px;left:16px;width:calc(100% - 32px);box-sizing:border-box;padding:16px;border:1px solid gray;border-radius:20px} #attachments{height:50px} #scroller{height:80px;overflow:auto} #editor{min-height:70px;outline:0;white-space:pre-wrap}</style>' +
      '<div id="composer" ' + card + '><div id="attachments">Attachment</div><div id="scroller"><div id="editor" contenteditable="true" aria-label="Message">Unsent draft</div></div></div></body></html>' }));
    await page.setViewportSize({ width: 900, height: 800 });
    await page.goto('https://' + host + '/app');
    await page.addStyleTag({ content: read('src/content.css') });
    await page.evaluate(() => {
      const cfg = {};
      window.chrome = { storage: { local: { get: (_, cb) => cb({ cfg }), set: values => Object.assign(cfg, values.cfg), remove() {} }, onChanged: { addListener() {} } }, runtime: { onMessage: { addListener() {} } } };
      window.fetch = async url => ({ ok: true, json: async () => url === '/api/organizations' ? [{ uuid: 'test', capabilities: ['chat'] }] : url === '/api/auth/session' ? { accessToken: 'fake' } : url.includes('/wham/') ? { rate_limit: { primary_window: { used_percent: 17 }, secondary_window: { used_percent: 38 } } } : { five_hour: { utilization: 17 }, seven_day: { utilization: 38 } } });
      window.UsageGemini = { fetchUsage: async () => ({ five: { pct: 17 }, weekly: { pct: 38 }, at: Date.now() }) };
    });
    for (const file of ['src/providers.js', 'src/layout.js', 'src/content.js']) await page.addScriptTag({ content: read(file) });
    const bar = page.locator('#cum-bar');
    const gap = () => page.evaluate(() => document.querySelector('#composer').getBoundingClientRect().top - document.querySelector('#cum-bar').getBoundingClientRect().bottom);
    await expect(bar).toBeVisible();
    await expect.poll(gap).toBeCloseTo(6, 0);
    await page.locator('#editor').focus();
    await page.evaluate(() => { document.querySelector('#attachments').style.height = '200px'; });
    await expect.poll(gap).toBeCloseTo(6, 0);
    await expect(page.locator('#editor')).toBeFocused();
    await expect(page.locator('#editor')).toHaveText('Unsent draft');
    await page.evaluate(() => {
      document.querySelector('#editor').textContent = Array(100).fill('Long draft').join('\n');
      document.querySelector('#scroller').scrollTop = 10000;
    });
    await expect.poll(gap).toBeCloseTo(6, 0);
    await expect(bar).toBeVisible();
    await page.setViewportSize({ width: 360, height: 800 });
    await expect.poll(gap).toBeCloseTo(6, 0);
    const bounds = await bar.boundingBox();
    expect(bounds.x).toBeGreaterThanOrEqual(16);
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(344);
    await page.getByRole('button', { name: 'Minimize usage', exact: true }).focus();
    await page.keyboard.press('Enter');
    await expect(bar).toHaveClass(/cum-collapsed/);
    await expect.poll(gap).toBeCloseTo(6, 0);
    await expect(page.locator('.cum-restore')).toBeFocused();
    await page.keyboard.press('Space');
    await expect(bar).not.toHaveClass(/cum-collapsed/);
    await expect(page.locator('.cum-min')).toBeFocused();
    await page.evaluate(() => { document.querySelector('#attachments').style.height = '680px'; });
    await expect(bar).toBeHidden();
    await page.evaluate(() => { document.querySelector('#attachments').style.height = '50px'; });
    await expect(bar).toBeVisible();
  });
}

// The current ChatGPT home shell has no <main> around its greeting.
for (const kind of ['block', 'inline']) {
  test('ChatGPT ' + kind + ' home greeting outside main stays clear through collapse and navigation', async ({ page }, testInfo) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const greeting = kind === 'inline'
      ? '<div style="text-align:center;margin-bottom:24px"><div id="heading-wrap" style="display:inline-block"><h1 id="greeting" style="display:inline">我们从哪里开始？</h1></div></div>'
      : '<h1 id="greeting">我们从哪里开始？</h1>';
    await page.route('**/*', route => route.fulfill({ contentType: 'text/html', body: `<!doctype html><html class="dark"><body>
      <style>body{margin:0;background:#101010;color:#dedede;font-family:system-ui}#home{position:absolute;top:40%;left:12%;width:76%}h1{text-align:center;font-size:24px;font-weight:400;margin:0 0 24px;line-height:32px}#composer{background:#212121;border:1px solid #303030;border-radius:28px;padding:16px;box-sizing:border-box}#editor{min-height:28px;outline:0}nav{position:absolute;left:0;top:0}nav h2{font-size:12px}</style>
      <nav><h2 id="sidebar-heading">Recent chats</h2></nav><div id="home">${greeting}<div id="composer" data-composer-surface-variant="default"><div id="editor" contenteditable="true" aria-label="Message">Unsent draft</div></div></div></body></html>` }));
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('https://chatgpt.com/');
    await page.addStyleTag({ content: read('src/content.css') });
    await page.evaluate(() => {
      const cfg = {};
      window.chrome = { storage: { local: { get: (_, cb) => cb({ cfg }), set: values => Object.assign(cfg, values.cfg), remove() {} }, onChanged: { addListener() {} } }, runtime: { onMessage: { addListener() {} } } };
    });
    await page.addScriptTag({ content: read('src/providers.js') });
    await page.evaluate(() => { UsageProviders.fetchCodex = async () => ({five:{pct:47},weekly:{pct:7},at:Date.now()}); });
    for (const file of ['src/layout.js', 'src/content.js']) await page.addScriptTag({ content: read(file) });
    const bar = page.locator('#cum-bar');
    const gap = () => page.evaluate(() => {
      const bar = document.querySelector('#cum-bar').getBoundingClientRect();
      const heading = document.querySelector('#greeting').getBoundingClientRect();
      // The collapsed chip sits to the right of a short inline greeting.
      return Math.max(bar.top - heading.bottom, bar.left - heading.right, heading.left - bar.right);
    });
    await expect(bar).toBeVisible();
    await expect.poll(gap).toBeGreaterThanOrEqual(8);
    await page.locator('#editor').focus();
    const initialTop = await page.locator('#greeting').evaluate(el => el.getBoundingClientRect().top);
    await page.evaluate(() => window.dispatchEvent(new Event('resize')));
    await expect.poll(gap).toBeGreaterThanOrEqual(8);
    await expect(page.locator('#editor')).toBeFocused();
    expect(await page.locator('#greeting').evaluate(el => el.getBoundingClientRect().top)).toBe(initialTop);
    expect(await page.locator('#sidebar-heading').evaluate(el => el.style.translate)).toBe('');
    expect((await bar.boundingBox()).height).toBeLessThanOrEqual(30);
    await page.screenshot({ path: testInfo.outputPath('chatgpt-home.png') });
    await page.getByRole('button', {name:'Minimize usage',exact:true}).click();
    await expect.poll(gap).toBeGreaterThanOrEqual(8);
    await page.getByRole('button', {name:'Show Codex usage',exact:true}).click();
    await page.setViewportSize({ width: 360, height: 800 });
    await expect.poll(gap).toBeGreaterThanOrEqual(8);
    await expect(page.locator('#editor')).toHaveText('Unsent draft');
    await page.evaluate(() => { history.pushState({}, '', '/c/test'); window.dispatchEvent(new Event('resize')); });
    await expect.poll(() => page.locator(kind === 'inline' ? '#heading-wrap' : '#greeting').evaluate(el => el.style.translate)).toBe('');
  });
}

test('ChatGPT settings fields never become quota anchors and returning to chat restores placement', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('http://127.0.0.1:4173/provider?theme=dark&provider=codex');
  const bar = page.locator('#cum-bar');
  await expect(bar).toBeVisible();
  await page.evaluate(() => {
    window.savedComposer = document.querySelector('#composer');
    savedComposer.remove();
    const settings = document.createElement('section');
    settings.id = 'settings';
    settings.style.cssText = 'margin:80px auto;width:700px';
    settings.innerHTML = '<h1>ChatGPT 自定义指令</h1><textarea aria-label="Custom instructions" style="width:100%;height:220px">偏好段落式回答</textarea><label>昵称<input style="display:block;width:100%;margin:30px 0"></label><textarea style="width:100%;height:50px" placeholder="Message preferences"></textarea>';
    document.body.appendChild(settings);
  });
  await expect(bar).toHaveCount(0); // Full-page settings without a dialog or route change.
  await page.locator('textarea').first().focus();
  await page.screenshot({ path: testInfo.outputPath('settings-no-meter.png') });
  await page.evaluate(() => {
    document.querySelector('#settings').remove();
    document.body.appendChild(savedComposer);
    history.pushState({}, '', '/c/test#settings/Personalization');
  });
  await expect(bar).toHaveCount(0); // Settings hash with the chat still mounted underneath.
  await page.evaluate(() => { history.pushState({}, '', '/c/test'); });
  await expect(bar).toBeVisible();
  await expect.poll(() => page.evaluate(() => savedComposer.getBoundingClientRect().top - document.querySelector('#cum-bar').getBoundingClientRect().bottom)).toBeCloseTo(6, 0);
});

test('Codex work composer keeps its upper toolbar clickable in both meter states', async ({ page }, testInfo) => {
  await page.goto('http://127.0.0.1:4173/provider?provider=codex&theme=dark');
  await page.locator('#composer').evaluate(composer => {
    const root = document.createElement('div');
    root.setAttribute('data-codex-composer-root', '');
    root.style.cssText = 'position:fixed;bottom:24px;left:24px;width:calc(100% - 48px)';
    composer.before(root);
    const toolbar = document.createElement('button');
    toolbar.textContent = 'Default environment';
    toolbar.style.cssText = 'display:block;height:40px;margin:auto';
    toolbar.onclick = () => { toolbar.textContent = 'Selected environment'; };
    root.append(toolbar, composer);
    Object.assign(composer.style, { position: 'static', width: '100%' });
  });
  const bar = page.locator('#cum-bar');
  const toolbar = page.getByRole('button', { name: /environment/ });
  for (const width of [1000, 390]) {
    await page.setViewportSize({ width, height: 540 });
    for (const action of ['Minimize usage', 'Show Codex usage']) {
      await expect.poll(async () => {
        const box = await bar.boundingBox();
        return (await toolbar.boundingBox()).y - box.y - box.height;
      }).toBeCloseTo(6, 0);
      await page.getByRole('button', { name: action, exact: true }).click();
    }
    await toolbar.click();
    await expect(toolbar).toHaveText('Selected environment');
  }
  await page.screenshot({ path: testInfo.outputPath('codex-work-toolbar.png') });
});

for (const provider of ['codex', 'gemini']) {
  test(provider + ' inset leaves the last action clear and follows the visible card', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('http://127.0.0.1:4173/provider?provider=' + provider);
    await page.locator('#composer').evaluate((card, provider) => {
      // Dot and Gemini both inset the end of their threads by the measured
      // footer height. Model the last action flush with that upper edge.
      const footer = document.createElement(provider === 'codex' ? 'div' : 'input-container');
      footer.id = 'footer';
      footer.style.cssText = 'display:block;position:fixed;inset:auto 0 12px';
      card.before(footer);
      if (provider === 'codex') {
        footer.className = 'conversation-footer';
        footer.innerHTML = '<div data-role="composer"><div data-codex-composer-root></div></div>';
        footer.querySelector('[data-codex-composer-root]').append(card);
      } else {
        footer.append(card);
      }
      Object.assign(card.style, { position: 'static', margin: 'auto', width: 'min(768px, calc(100% - 32px))' });
      const action = document.createElement('button');
      action.textContent = 'Last action';
      action.style.cssText = 'position:absolute;bottom:100%;left:50%;height:32px';
      footer.append(action);
    }, provider);
    const bar = page.locator('#cum-bar');
    const action = page.getByRole('button', {name:'Last action'});
    for (const width of [1456, 390]) {
      await page.setViewportSize({ width, height: 700 });
      if (provider === 'gemini') {
        // Gemini also uses its footer for the mobile home suggestion list.
        await page.locator('#composer').evaluate((el, mobile) => el.classList.toggle('is-zero-state', mobile), width === 390);
      }
      for (const collapsed of [false, true]) {
        await expect.poll(() => bar.evaluate((el, collapsed) => {
          const card = document.querySelector('#composer').getBoundingClientRect();
          const meter = el.getBoundingClientRect();
          const action = document.querySelector('#footer > button').getBoundingClientRect();
          return Math.abs(card.right - meter.right) < 1 && (collapsed || Math.abs(card.left - meter.left) < 1) &&
            Math.abs(card.top - meter.bottom - 6) < 1 && meter.top >= action.bottom + 5;
        }, collapsed)).toBe(true);
        await action.click({ trial:true });
        await bar.locator(collapsed ? '.cum-restore' : '.cum-min').click();
      }
    }
    if (provider === 'gemini') {
      // The centered desktop home card is out of flow and needs no inset.
      await page.locator('#composer').evaluate(el => Object.assign(el.style, {position:'absolute', bottom:'40vh'}));
      await expect(page.locator('.cum-footer-spacer')).toHaveCount(0);
    }
    await page.locator('#editor').evaluate(el => el.remove());
    await expect(bar).toHaveCount(0);
    await expect(page.locator('.cum-footer-spacer')).toHaveCount(0);
  });
}

test('Gemini meter follows the Chat / Task switch when it moves above the input on mobile', async ({ page }) => {
  await page.goto('http://127.0.0.1:4173/provider?provider=gemini');
  await page.locator('#composer').evaluate(composer => {
    const outer = document.createElement('div');
    outer.className = 'input-area-container';
    outer.style.cssText = 'position:fixed;bottom:0;left:0;width:100%;display:flex;align-items:center;flex-direction:column';
    composer.classList.remove('input-area-container');
    composer.before(outer);
    const toggle = document.createElement('chat-spark-toggle');
    toggle.innerHTML = '<button type="button">Chat</button><button type="button">Task</button>';
    const fieldset = document.createElement('fieldset');
    fieldset.className = 'input-area-fieldset';
    fieldset.style.cssText = 'width:calc(100% - 64px);padding:0;margin:0;border:none';
    outer.append(fieldset, toggle);
    fieldset.appendChild(composer);
    Object.assign(composer.style, { position: 'static', width: '100%' });
    const style = document.createElement('style');
    style.textContent = '@media (max-width:520px) { chat-spark-toggle { order:-1; margin-bottom:12px } }';
    document.head.appendChild(style);
  });
  for (const width of [900, 390, 900]) {
    await page.setViewportSize({ width, height: 600 });
    for (const action of ['Minimize usage', 'Show Gemini usage']) {
      await expect.poll(() => page.locator('#cum-bar').evaluate(el => {
        const card = document.querySelector('.input-area-fieldset').getBoundingClientRect();
        const toggle = document.querySelector('chat-spark-toggle').getBoundingClientRect();
        return Math.min(card.top, toggle.top) - el.getBoundingClientRect().bottom;
      })).toBeCloseTo(6, 0);
      await page.getByRole('button', { name: 'Task', exact: true }).click({ trial: true });
      await page.getByRole('button', { name: action, exact: true }).click();
    }
    expect((await page.locator('#cum-bar').boundingBox()).width).toBe(width - 64);
  }
});

test('ChatGPT model picker gets pointer and keyboard input only while it intersects the meter', async ({ page }) => {
  await page.goto('http://127.0.0.1:4173/provider?provider=codex');
  const bar = page.locator('#cum-bar');
  await expect(bar).toBeVisible();
  await page.evaluate(() => {
    const trigger = document.createElement('button');
    trigger.textContent = 'Choose model';
    document.querySelector('.toolbar').append(trigger);
    const menu = document.createElement('div');
    menu.setAttribute('role', 'menu');
    menu.hidden = true;
    menu.style.cssText = 'position:fixed;z-index:50;background:#333;padding:10px';
    const slider = document.createElement('input');
    slider.type = 'range';
    menu.append(slider);
    document.body.append(menu);
    trigger.onclick = () => {
      const box = document.querySelector('#cum-bar').getBoundingClientRect();
      Object.assign(menu.style, {right: (innerWidth - box.right) + 'px', top: (box.top - 5) + 'px'});
      menu.hidden = false;
      trigger.setAttribute('aria-expanded', 'true');
      slider.focus();
    };
    menu.onkeydown = event => {
      if (event.key !== 'Escape') return;
      menu.hidden = true;
      trigger.setAttribute('aria-expanded', 'false');
      trigger.focus();
    };
  });
  const trigger = page.getByRole('button', {name:'Choose model'});
  const slider = page.getByRole('slider');
  for (const width of [1000, 390]) {
    await page.setViewportSize({width, height:600});
    for (const action of ['Minimize usage', 'Show Codex usage']) {
      await trigger.click();
      await expect(bar).toBeHidden();
      await expect(slider).toBeFocused();
      await slider.click(); // Hit testing must reach the host rather than the bar.
      const value = Number(await slider.inputValue());
      await slider.press('ArrowRight');
      expect(Number(await slider.inputValue())).toBe(value + 1);
      await page.getByRole('menu').evaluate(el => el.style.top = '8px');
      await expect(bar).toBeVisible();
      await slider.press('Escape');
      await expect(trigger).toBeFocused();
      await page.getByRole('button', {name:action, exact:true}).click();
    }
  }
});

for (const provider of ['codex', 'gemini']) {
  test(provider + ' scroll-to-bottom control stays clickable and restores the meter when dismissed', async ({ page }) => {
    await page.goto('http://127.0.0.1:4173/provider?provider=' + provider);
    const bar = page.locator('#cum-bar');
    await expect(bar).toBeVisible();
    await page.evaluate(provider => {
      const wrap = document.createElement(provider === 'gemini' ? 'back-to-bottom-fab' : 'div');
      const button = document.createElement('button');
      button.className = provider === 'gemini' ? 'back-to-bottom-fab visible' : 'group/scroll-to-bottom';
      button.textContent = 'Scroll to bottom';
      const box = document.querySelector('#cum-bar').getBoundingClientRect();
      button.style.cssText = 'position:fixed;left:50%;top:' + (box.top - 32) + 'px;height:40px';
      button.onclick = () => {
        button.setAttribute('aria-hidden', 'true');
        button.style.pointerEvents = 'none';
        button.style.opacity = '0';
      };
      wrap.append(button);
      document.body.append(wrap);
    }, provider);
    await expect(bar).toBeHidden();
    const jump = page.getByRole('button', {name:'Scroll to bottom'});
    await jump.click({position:{x:12,y:36}});
    await expect(bar).toBeVisible();
  });
}

test('menu collision follows fixed positioning, top-layer clipping and retained closed nodes', async ({ page }) => {
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.goto('http://127.0.0.1:4173/provider?provider=codex');
  const bar = page.locator('#cum-bar');
  await expect(bar).toBeVisible();
  await page.evaluate(() => {
    const b = document.querySelector('#cum-bar').getBoundingClientRect();
    const clip = document.createElement('div');
    clip.id = 'clip';
    clip.style.cssText = 'overflow:hidden;width:200px;height:20px';
    const menu = document.createElement('div');
    menu.setAttribute('role', 'menu');
    menu.style.cssText = 'background:white;position:fixed;left:' + b.x + 'px;top:' + b.y + 'px;width:140px;height:30px';
    clip.append(menu);
    document.body.append(clip);
  });
  const menu = page.getByRole('menu');
  await expect(bar).toBeHidden();
  await menu.evaluate(el => {el.style.pointerEvents = 'none'; el.style.opacity = '0';});
  await expect(bar).toBeVisible();
  await page.evaluate(() => {
    const b = document.querySelector('#cum-bar').getBoundingClientRect();
    const pop = document.querySelector('#clip');
    pop.popover = 'manual';
    pop.style.cssText = 'position:fixed;inset:auto;margin:0;padding:0;border:0;left:' + b.x + 'px;top:' + (b.y - 50) + 'px;';
    const scroller = document.createElement('div');
    scroller.style.cssText = 'height:20px;width:200px;overflow:hidden';
    const el = pop.firstElementChild;
    el.style.cssText = 'margin-top:50px;width:140px;height:30px';
    scroller.append(el);
    pop.append(scroller);
    pop.showPopover();
  });
  await expect(menu).toBeAttached();
  // Its layout box intersects the bar, but its pixels are clipped inside the popover.
  expect(await menu.evaluate(el => el.getBoundingClientRect().top)).toBeCloseTo((await bar.boundingBox()).y, 0);
  await expect(bar).toBeVisible();
});

test('scrolling a listbox into view gives it the hit area before the next tick', async ({ page }) => {
  // Use native scroll events and frames, with the periodic layout tick disabled.
  await page.addInitScript(() => {
    const set = window.setInterval;
    window.setInterval = (fn, ms, ...args) => ms === 1000 ? 0 : set(fn, ms, ...args);
  });
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.goto('http://127.0.0.1:4173/provider?provider=codex');
  const bar = page.locator('#cum-bar');
  await expect(bar).toBeVisible();
  await page.evaluate(() => {
    const rect = document.querySelector('#cum-bar').getBoundingClientRect();
    const panel = document.createElement('div');
    panel.id = 'picker';
    panel.style.cssText = 'position:fixed;overflow:auto;width:180px;height:50px;left:' + rect.left + 'px;top:' + rect.top + 'px';
    panel.innerHTML = '<div style="height:90px"></div><div role="listbox" style="height:50px">Options</div>';
    document.body.append(panel);
    panel.scrollTop = 90;
  });
  await expect(bar).toBeHidden();
  await page.locator('#picker').evaluate(el => { el.scrollTop = 0; });
  await expect(bar).toBeVisible();
  await page.locator('#picker').evaluate(el => { el.scrollTop = 90; });
  await expect(bar).toBeHidden();
  expect(await page.getByRole('listbox').evaluate(el => {
    const r = el.getBoundingClientRect();
    return el.contains(document.elementFromPoint(r.left + 6, r.top + 6));
  })).toBe(true);
});

test('a retained inert and transparent menu stops obscuring the meter', async ({ page }) => {
  await page.goto('http://127.0.0.1:4173/provider?provider=codex');
  const bar = page.locator('#cum-bar');
  await expect(bar).toBeVisible();
  await bar.evaluate(el => {
    const r = el.getBoundingClientRect();
    const wrapper = document.createElement('div');
    wrapper.id = 'retained-menu';
    wrapper.style.cssText = 'position:fixed;left:' + r.left + 'px;top:' + r.top + 'px';
    wrapper.innerHTML = '<div role="menu">Open menu</div>';
    document.body.append(wrapper);
  });
  await expect(bar).toBeHidden();
  await page.locator('#retained-menu').evaluate(el => { el.inert = true; el.style.opacity = '0'; });
  await expect(bar).toBeVisible();
});

test('Gemini account navigation refreshes the account when a body portal requests immediate placement', async ({ page }) => {
  const time = new Date('2026-01-01T12:00:00Z');
  await page.clock.install({time});
  await page.clock.pauseAt(new Date(+time + 1000));
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.goto('http://127.0.0.1:4173/provider?provider=gemini');
  const reading = page.locator('.cum-pct').first();
  await expect(reading).toHaveText('38%');
  // Advance a few frames below, without firing the one-second UI tick.
  await page.evaluate(() => {
    UsageGemini.fetchUsage = async () => ({five:{pct:5}, at:Date.now()});
    history.pushState({}, '', '/u/1/app');
    document.body.append(document.createElement('aside'));
  });
  await page.clock.runFor(80);
  await expect(reading).toHaveText('5%');
});

test('an animated menu gains the overlapping hit area before the next quota tick', async ({ page }) => {
  // The menu moves with CSS only. Let the browser animate normally while
  // excluding the clock tick that would otherwise mask a missed layout.
  await page.addInitScript(() => {
    const set = window.setInterval;
    window.setInterval = (fn, ms, ...args) => ms === 1000 ? 0 : set(fn, ms, ...args);
  });
  await page.goto('http://127.0.0.1:4173/provider?provider=codex');
  const bar = page.locator('#cum-bar');
  await expect(bar).toBeVisible();
  await page.addStyleTag({content:'@keyframes host-menu-in { from { transform:translateY(-24px) } to { transform:translateY(0) } }'});
  const hit = await page.evaluate(async () => {
    const b = document.querySelector('#cum-bar').getBoundingClientRect();
    const wrap = document.createElement('div');
    wrap.style.cssText = 'position:fixed;z-index:50;left:' + b.x + 'px;top:' + (b.y - 27) + 'px;animation:host-menu-in 240ms linear both';
    const menu = document.createElement('div');
    menu.setAttribute('role','menu');
    menu.style.cssText = 'background:white;width:140px;height:30px';
    wrap.append(menu);
    const end = new Promise(resolve => wrap.addEventListener('animationend', resolve, {once:true}));
    document.body.append(wrap);
    await end;
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    return menu.contains(document.elementFromPoint(b.x + 16, b.y + 1));
  });
  expect(hit).toBe(true);
});
