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
    await page.getByRole('button', { name: 'Switch light or dark' }).click();
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(OUT, '5-dark.png') });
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
