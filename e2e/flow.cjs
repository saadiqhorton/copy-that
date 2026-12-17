// End-to-end browser test. Needs a fresh instance (no owner yet).
// Usage: BASE=http://localhost:8080 npm run e2e
// Needs Chromium for Playwright once: npx playwright install chromium
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const OUT = path.join(__dirname, 'out');
fs.mkdirSync(OUT, { recursive: true });
const BASE = process.env.BASE || 'http://localhost:5173';
(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 }, permissions: ['clipboard-read', 'clipboard-write'] });
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', e => errs.push('pageerror: ' + e.message));
  page.on('console', m => { if (m.type() === 'error') errs.push('console: ' + m.text()); });
  const step = async (name, fn) => { try { await fn(); console.log('ok  ', name); } catch (e) { console.log('FAIL', name, '-', e.message.split('\n')[0]); await page.screenshot({ path: path.join(OUT, 'fail.png') }); throw e; } };
  const email = 'owner@example.com', password = 'correct-horse-1', pass = 'my clipboard passphrase';

  // New contexts get the same page/console error watch as the main page, so errors there fail the run too.
  const watch = (p) => {
    p.on('pageerror', e => errs.push('pageerror: ' + e.message));
    p.on('console', m => { if (m.type() === 'error') errs.push('console: ' + m.text()); });
  };
  const newPage = async (opts = {}) => {
    const c = await browser.newContext(opts);
    c.on('page', watch);
    return { c, p: await c.newPage() };
  };
  // Fresh sign-in through the UI (own session, so signing out here never touches the main page's session).
  const signInUI = async (p) => {
    await p.goto(BASE);
    await p.getByRole('heading', { name: 'Your clipboard, everywhere' }).waitFor({ timeout: 15000 });
    await p.getByLabel('Email').fill(email);
    await p.getByLabel('Password').fill(password);
    await p.getByRole('button', { name: 'Sign in', exact: true }).click();
    await p.getByRole('heading', { name: 'Welcome back' }).waitFor({ timeout: 15000 });
  };
  const unlockUI = async (p, keep = false) => {
    await p.getByLabel('Passphrase').fill(pass);
    if (keep) await p.getByLabel('Keep unlocked on this device').check();
    await p.getByRole('button', { name: 'Unlock' }).click();
    await p.getByRole('button', { name: 'New text' }).first().waitFor({ timeout: 30000 });
  };
  const sha256 = (b) => require('crypto').createHash('sha256').update(b).digest('hex');

  await step('sign-up screen shown for first visit', async () => {
    await page.goto(BASE);
    await page.getByRole('heading', { name: 'Set up your clipboard' }).waitFor({ timeout: 15000 });
  });
  await step('create owner account', async () => {
    await page.getByLabel('Email').fill(email);
    await page.getByLabel('Password').fill(password);
    await page.getByRole('button', { name: 'Create account' }).click();
    await page.getByRole('heading', { name: 'Create your clipboard passphrase' }).waitFor({ timeout: 15000 });
  });
  await step('create passphrase', async () => {
    await page.getByLabel('Passphrase', { exact: true }).fill(pass);
    await page.getByLabel('Type it again').fill(pass);
    await page.getByRole('button', { name: 'Create passphrase' }).click();
    await page.getByRole('heading', { name: 'Clipboard' }).waitFor({ timeout: 30000 });
  });
  await page.screenshot({ path: path.join(OUT, '1-empty.png') });
  await step('add text via composer', async () => {
    await page.getByRole('button', { name: 'New text' }).first().click();
    await page.getByPlaceholder('Type or paste text').fill('ssh deploy@203.0.113.7 -p 2222\ncd /srv/app');
    await page.getByRole('button', { name: 'Save' }).click();
    await page.getByText('ssh deploy@203.0.113.7').first().waitFor({ timeout: 10000 });
  });
  await step('paste text anywhere', async () => {
    await page.evaluate(() => {
      const dt = new DataTransfer(); dt.setData('text/plain', 'pasted hello world');
      document.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true }));
    });
    await page.getByText('pasted hello world').first().waitFor({ timeout: 10000 });
  });
  await step('upload an image and a file', async () => {
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAEAAAAAwCAIAAADUq2gEAAAAQklEQVR4nO3PMQ0AIBDAQMC/58cCI8NNSO4M9NqzZ78cH7TeA6ZIkCRJkiRJkiRJkiRJkiRJkiRJkiRJkiRJkiRJ+i8XVd4BsCbtzaIAAAAASUVORK5CYII=', 'base64');
    await page.setInputFiles('input[type=file]', [
      { name: 'screenshot.png', mimeType: 'image/png', buffer: png },
      { name: 'Q4-invoice.pdf', mimeType: 'application/pdf', buffer: Buffer.alloc(6 * 1024 * 1024, 7) },
    ]);
    await page.getByText('Q4-invoice.pdf').first().waitFor({ timeout: 30000 });
    await page.getByText('screenshot.png').first().waitFor({ timeout: 30000 });
    await page.waitForTimeout(1500);
  });
  await page.screenshot({ path: path.join(OUT, '2-items.png') });
  await step('second device sees items live', async () => {
    const ctx2 = await browser.newContext({ storageState: await ctx.storageState() });
    const p2 = await ctx2.newPage();
    await p2.goto(BASE);
    await p2.getByRole('heading', { name: 'Welcome back' }).waitFor({ timeout: 15000 });
    await p2.getByLabel('Passphrase').fill('wrong passphrase');
    await p2.getByRole('button', { name: 'Unlock' }).click();
    await p2.getByText("That passphrase didn't unlock your clipboard.").waitFor({ timeout: 15000 });
    await p2.getByLabel('Passphrase').fill(pass);
    await p2.getByRole('button', { name: 'Unlock' }).click();
    await p2.getByText('Q4-invoice.pdf').first().waitFor({ timeout: 15000 });
    // live: add on device 1, appears on device 2
    await page.evaluate(() => {
      const dt = new DataTransfer(); dt.setData('text/plain', 'live sync check');
      document.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true }));
    });
    await p2.getByText('live sync check').first().waitFor({ timeout: 10000 });
    await ctx2.close();
  });
  await step('search palette finds the pdf and opens Quick Look', async () => {
    await page.keyboard.press('Control+k');
    await page.getByPlaceholder(/Search/).fill('invoice');
    await page.getByText('Q4-invoice.pdf').last().click();
    await page.getByRole('dialog', { name: /Preview/ }).waitFor({ timeout: 5000 });
  });
  await page.screenshot({ path: path.join(OUT, '3-quicklook.png') });
  await step('download decrypts the file correctly', async () => {
    const dl = page.waitForEvent('download');
    await page.getByRole('dialog', { name: /Preview/ }).getByRole('button', { name: 'Download' }).click();
    const d = await dl; const p = await d.path(); const buf = fs.readFileSync(p);
    if (buf.length !== 6 * 1024 * 1024 || buf[123] !== 7) throw new Error('bad bytes ' + buf.length);
  });
  await step('delete an item', async () => {
    await page.getByRole('button', { name: 'Delete' }).click();
    await page.waitForTimeout(1000);
    if (await page.getByText('Q4-invoice.pdf').count()) throw new Error('still there');
  });
  await step('copy text back', async () => {
    await page.getByText('pasted hello world').first().click();
    await page.getByRole('button', { name: 'Copy text' }).click();
    const t = await page.evaluate(() => navigator.clipboard.readText());
    if (t !== 'pasted hello world') throw new Error('clipboard has ' + t);
    await page.keyboard.press('Escape');
  });
  await step('secret text is hidden, reveals and copies back', async () => {
    const secret = 'S3cret-token-9f2a\nline two';
    await page.getByRole('button', { name: 'New text' }).first().click();
    await page.getByPlaceholder('Type or paste text').fill(secret);
    await page.getByLabel('Hide until revealed').check();
    await page.getByRole('button', { name: 'Save' }).click();
    const card = page.getByRole('button', { name: 'Preview Secret text' });
    await card.waitFor({ timeout: 10000 });
    await card.getByText('Hidden until you reveal it').waitFor();
    if (await page.getByText('S3cret-token-9f2a').count()) throw new Error('secret shown in the list');
    await card.click();
    const dlg = page.getByRole('dialog', { name: /Preview/ });
    await dlg.waitFor({ timeout: 5000 });
    if (await dlg.getByText('S3cret-token-9f2a').count()) throw new Error('secret shown before Reveal');
    await page.getByRole('button', { name: 'Reveal' }).click(); // sits just below the dialog
    await dlg.getByText('S3cret-token-9f2a').waitFor({ timeout: 5000 });
    await dlg.getByRole('button', { name: 'Copy text' }).click();
    const t = await page.evaluate(() => navigator.clipboard.readText());
    if (t !== secret) throw new Error('clipboard has ' + JSON.stringify(t));
    await page.keyboard.press('Escape');
  });
  await step('long text preview starts at the top, scrolls, and Space closes it', async () => {
    const long = Array.from({ length: 83 }, (_, i) => 'Scroll check line ' + (i + 1)).join('\n');
    await page.getByRole('button', { name: 'New text' }).first().click();
    await page.getByPlaceholder('Type or paste text').fill(long);
    await page.getByRole('button', { name: 'Save' }).click();
    const card = page.getByRole('button', { name: /Preview/ }).filter({ hasText: 'Scroll check line 1' }).first();
    await card.waitFor({ timeout: 10000 });
    await card.click();
    const body = page.getByRole('region', { name: 'Text preview' });
    await body.waitFor({ timeout: 5000 });
    const m = () => body.evaluate((e) => ({ top: e.scrollTop, over: e.scrollHeight - e.clientHeight, first: e.querySelector('.ct-sheet-text').getBoundingClientRect().top - e.getBoundingClientRect().top }));
    let r = await m();
    if (r.top !== 0 || r.first !== 0 || r.over <= 0) throw new Error('preview does not start at the top of scrollable text: ' + JSON.stringify(r));
    await body.hover();
    await page.mouse.wheel(0, 600);
    await page.waitForFunction(() => document.querySelector('[aria-label="Text preview"]').scrollTop > 0, null, { timeout: 5000 });
    await page.keyboard.press('Space');
    await page.getByRole('dialog', { name: /Preview/ }).waitFor({ state: 'detached', timeout: 5000 });
    // Space on a button inside the preview must press that button, not close the preview.
    await page.getByRole('button', { name: 'Preview Secret text' }).click();
    const dlg = page.getByRole('dialog', { name: /Preview/ });
    await dlg.waitFor({ timeout: 5000 });
    await page.getByRole('button', { name: 'Reveal' }).focus();
    await page.keyboard.press('Space');
    await dlg.getByText('S3cret-token-9f2a').waitFor({ timeout: 5000 });
    await page.keyboard.press('Escape');
    await dlg.waitFor({ state: 'detached', timeout: 5000 });
  });
  await step('drag and drop a file onto the page', async () => {
    await page.evaluate(() => {
      const dt = new DataTransfer();
      dt.items.add(new File(['dropped file contents'], 'dropped-note.txt', { type: 'text/plain' }));
      window.dispatchEvent(new DragEvent('dragover', { dataTransfer: dt, bubbles: true, cancelable: true }));
      window.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
    });
    await page.getByText('dropped-note.txt').first().waitFor({ timeout: 15000 });
  });
  await step('multi-chunk file uploads and downloads byte for byte', async () => {
    const big = require('crypto').randomBytes(9 * 1024 * 1024); // CTB2 chunk is 4 MiB, so this is three chunks
    await page.setInputFiles('input[type=file]', [{ name: 'big-random.bin', mimeType: 'application/octet-stream', buffer: big }]);
    await page.getByText('big-random.bin').first().waitFor({ timeout: 60000 });
    await page.waitForFunction(() => !document.body.innerText.includes('Encrypting and uploading'), null, { timeout: 60000 });
    await page.keyboard.press('Control+k');
    await page.getByPlaceholder(/Search/).fill('big-random');
    await page.getByText('big-random.bin').last().click();
    const dlg = page.getByRole('dialog', { name: /Preview/ });
    await dlg.waitFor({ timeout: 5000 });
    const dl = page.waitForEvent('download');
    await dlg.getByRole('button', { name: 'Download' }).click();
    const d = await dl; const got = fs.readFileSync(await d.path());
    if (got.length !== big.length) throw new Error('size ' + got.length + ' != ' + big.length);
    if (sha256(got) !== sha256(big)) throw new Error('downloaded bytes differ from the upload');
    await page.keyboard.press('Escape');
  });
  await step('session stays signed in', async () => {
    const html = await page.evaluate(async () => (await fetch('/api/auth/get-session')).status);
    if (html !== 200) throw new Error('session ' + html);
  });
  await step('lock then unlock with passphrase only', async () => {
    await page.getByRole('button', { name: 'Lock clipboard' }).click();
    await page.getByRole('heading', { name: 'Welcome back' }).waitFor({ timeout: 5000 });
    await page.screenshot({ path: path.join(OUT, '4-unlock.png') });
    await page.getByLabel('Passphrase').fill(pass);
    await page.getByRole('button', { name: 'Unlock' }).click();
    await page.getByText('pasted hello world').first().waitFor({ timeout: 15000 });
  });
  await step('sign-up closed for a second person', async () => {
    const c3 = await browser.newContext(); const p3 = await c3.newPage();
    await p3.goto(BASE);
    await p3.getByRole('heading', { name: 'Your clipboard, everywhere' }).waitFor({ timeout: 15000 });
    const r = await p3.evaluate(async () => (await fetch('/api/auth/sign-up/email', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'x@example.com', password: 'another-password-1', name: 'x' }) })).status);
    if (r < 400) throw new Error('sign-up allowed: ' + r);
    await c3.close();
  });
  await step('Midnight theme toggle', async () => {
    const read = () => page.evaluate(() => ({ theme: document.documentElement.dataset.theme, bg: getComputedStyle(document.body).backgroundColor, stored: localStorage.getItem('copy-that-theme') }));
    const before = await read();
    await page.getByRole('button', { name: 'Switch light or dark' }).click();
    await page.waitForTimeout(300);
    const after = await read();
    if (after.theme !== 'dark' || after.stored !== 'dark') throw new Error('theme not applied: ' + JSON.stringify(after));
    if (before.theme === after.theme || before.bg === after.bg) throw new Error('theme did not change the page: ' + JSON.stringify({ before, after }));
    await page.screenshot({ path: path.join(OUT, '5-dark.png') });
  });
  await step('Midnight clipboard, Quick Look and unlock screens', async () => {
    const dark = async () => { if (await page.evaluate(() => document.documentElement.dataset.theme) !== 'dark') throw new Error('not dark'); };
    await dark();
    await page.screenshot({ path: path.join(OUT, '6-dark-clipboard.png') });
    await page.getByText('pasted hello world').first().click();
    await page.getByRole('dialog', { name: /Preview/ }).waitFor({ timeout: 5000 });
    await dark();
    await page.waitForTimeout(400);
    await page.screenshot({ path: path.join(OUT, '7-dark-quicklook.png') });
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Lock clipboard' }).click();
    await page.getByRole('heading', { name: 'Welcome back' }).waitFor({ timeout: 5000 });
    await dark();
    await page.screenshot({ path: path.join(OUT, '8-dark-unlock.png') });
    await page.getByLabel('Passphrase').fill(pass);
    await page.getByRole('button', { name: 'Unlock' }).click();
    await page.getByText('pasted hello world').first().waitFor({ timeout: 15000 });
  });
  await step('switch link on the unlock screen goes to sign-in', async () => {
    const { c, p } = await newPage({ viewport: { width: 1280, height: 860 } });
    await signInUI(p);
    await p.getByRole('button', { name: 'Switch' }).click();
    await p.getByRole('heading', { name: 'Your clipboard, everywhere' }).waitFor({ timeout: 15000 });
    await p.getByLabel('Email').waitFor();
    await c.close();
  });
  await step('keep unlocked survives a reload until Lock is pressed', async () => {
    const { c, p } = await newPage({ viewport: { width: 1280, height: 860 } });
    await signInUI(p);
    await unlockUI(p, true);
    await p.reload();
    await p.getByRole('button', { name: 'New text' }).first().waitFor({ timeout: 30000 });
    if (await p.getByRole('heading', { name: 'Welcome back' }).count()) throw new Error('asked for the passphrase after reload');
    await p.getByRole('button', { name: 'Lock clipboard' }).click();
    await p.getByRole('heading', { name: 'Welcome back' }).waitFor({ timeout: 5000 });
    await p.reload();
    await p.getByRole('heading', { name: 'Welcome back' }).waitFor({ timeout: 15000 });
    if (await p.getByRole('button', { name: 'New text' }).count()) throw new Error('clipboard opened after Lock + reload');
    await c.close();
  });
  await step('phone layout: list and add controls work, no horizontal scroll', async () => {
    const { c, p } = await newPage({ ...require('playwright').devices['iPhone 13'] });
    await signInUI(p);
    await p.screenshot({ path: path.join(OUT, '9-phone-unlock.png') });
    await unlockUI(p);
    const noScroll = async (where) => {
      const m = await p.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth }));
      if (m.sw > m.iw) throw new Error('horizontal scroll ' + where + ': ' + m.sw + ' > ' + m.iw);
    };
    const inView = async (loc, what) => {
      const b = await loc.boundingBox();
      const iw = await p.evaluate(() => window.innerWidth);
      if (!b || b.x < 0 || b.x + b.width > iw) throw new Error(what + ' is outside the viewport: ' + JSON.stringify(b));
    };
    await p.getByText('pasted hello world').first().waitFor({ timeout: 15000 });
    await noScroll('with items');
    await inView(p.getByRole('button', { name: 'New text' }).first(), 'New text');
    await inView(p.getByRole('button', { name: 'Upload' }).first(), 'Upload');
    await p.screenshot({ path: path.join(OUT, '10-phone-clipboard.png') });
    await p.getByRole('button', { name: 'New text' }).first().tap();
    await p.getByPlaceholder('Type or paste text').fill('added from a phone');
    await noScroll('in the composer');
    await p.screenshot({ path: path.join(OUT, '11-phone-compose.png') });
    await p.getByRole('button', { name: 'Save' }).tap();
    await p.getByText('added from a phone').first().waitFor({ timeout: 10000 });
    await p.getByText('pasted hello world').first().tap();
    await p.getByRole('dialog', { name: /Preview/ }).waitFor({ timeout: 5000 });
    await noScroll('in Quick Look');
    await p.screenshot({ path: path.join(OUT, '12-phone-quicklook.png') });
    await p.keyboard.press('Escape');
    await noScroll('after adding');
    await c.close();
  });
  await step('idle lock after 30 minutes', async () => {
    const { c, p } = await newPage({ viewport: { width: 1280, height: 860 } });
    await p.clock.install();
    await signInUI(p);
    await unlockUI(p);
    await p.clock.fastForward('31:00');
    await p.getByRole('heading', { name: 'Welcome back' }).waitFor({ timeout: 15000 });
    if (await p.getByRole('button', { name: 'New text' }).count()) throw new Error('clipboard still open after idle');
    await c.close();
  });
  await step('passphrase reset on another device locks this one', async () => {
    const ctxB = await browser.newContext({ storageState: await ctx.storageState() });
    const pb = await ctxB.newPage();
    await pb.goto(BASE);
    await pb.getByRole('heading', { name: 'Welcome back' }).waitFor({ timeout: 15000 });
    await pb.getByRole('button', { name: 'Forgot your passphrase?' }).click();
    await pb.getByLabel('New passphrase').fill('a brand new passphrase');
    await pb.locator('button[type=submit]').click();
    await pb.getByRole('button', { name: 'New text' }).first().waitFor({ timeout: 30000 });
    await page.getByRole('heading', { name: 'Welcome back' }).waitFor({ timeout: 15000 });
    await page.getByLabel('Passphrase').fill(pass);
    await page.getByRole('button', { name: 'Unlock' }).click();
    await page.getByText("That passphrase didn't unlock your clipboard.").waitFor({ timeout: 15000 });
    await page.getByLabel('Passphrase').fill('a brand new passphrase');
    await page.getByRole('button', { name: 'Unlock' }).click();
    await page.getByRole('button', { name: 'New text' }).first().waitFor({ timeout: 15000 });
    await ctxB.close();
  });
  await browser.close();
  // A page or console error fails the run even when every step passed: a blocked font, a CSP
  // violation or a crypto error in the browser is a real bug.
  if (errs.length) {
    console.log('FAIL page errors:\n' + [...new Set(errs)].join('\n'));
    process.exit(1);
  }
  console.log('no page errors');
})().catch(() => process.exit(1));
