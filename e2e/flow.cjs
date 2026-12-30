// End-to-end browser test. Needs a fresh instance (no owner yet).
// Usage: npm run verify:ui   (starts everything this test needs, then runs it: the supported way)
//        BASE=http://localhost:8080 npm run e2e   (CI: against an app that is already running)
// This is the only place UI behavior is checked in the live app. A fix that was only looked at in
// a static HTML page, or by reading the code, is not checked. Add a step here for every UI change.
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const OUT = path.join(__dirname, 'out');
fs.mkdirSync(OUT, { recursive: true });
const BASE = process.env.BASE || 'http://localhost:5173';
(async () => {
  // Fail with the fix, not with a timeout, when nothing is serving the app.
  try { await fetch(BASE); } catch {
    console.error(`e2e: nothing is serving ${BASE}.\nRun: npm run verify:ui   (it starts Docker if needed, a fresh backend and the dev server, then runs this test).`);
    process.exit(1);
  }
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 }, permissions: ['clipboard-read', 'clipboard-write'] });
  const page = await ctx.newPage();
  const errs = [];
  // Set only while a step sends bad credentials on purpose: the browser logs the server's 401 as a console error.
  let expect401 = false;
  page.on('pageerror', e => errs.push('pageerror: ' + e.message));
  page.on('console', m => { if (m.type() === 'error' && !(expect401 && /status of 401/.test(m.text()))) errs.push('console: ' + m.text()); });
  // A promise nobody awaits that rejects (a waitForEvent whose click threw) would kill Node before
  // step() writes fail.png. Write the evidence first, then exit. Use downloadAfter() for downloads.
  process.on('unhandledRejection', async (e) => {
    console.log('FAIL unhandled rejection -', String((e && e.message) || e).split('\n')[0]);
    try { await page.screenshot({ path: path.join(OUT, 'fail.png') }); } catch {}
    process.exit(1);
  });
  let steps = 0;
  const step = async (name, fn) => { try { await fn(); steps++; console.log('ok  ', name); } catch (e) { console.log('FAIL', name, '-', e.message.split('\n')[0]); await page.screenshot({ path: path.join(OUT, 'fail.png') }); throw e; } };
  const email = 'owner@example.com', password = 'correct-horse-1', pass = 'my clipboard passphrase';

  // New contexts get the same page/console error watch as the main page, so errors there fail the run too.
  const watch = (p) => {
    p.on('pageerror', e => errs.push('pageerror: ' + e.message));
    p.on('console', m => { if (m.type() === 'error' && !(expect401 && /status of 401/.test(m.text()))) errs.push('console: ' + m.text()); });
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
  // The one way to wait for a download: starts listening, runs the action, returns the download.
  // If the action throws, the wait is dropped quietly and the step fails with the action's error.
  const downloadAfter = async (p, action) => {
    const wait = p.waitForEvent('download');
    wait.catch(() => {});
    await action();
    return wait;
  };
  // A button in the preview's actions bar: Reveal, Hide, the image Download and Delete. The bar sits just
  // below the dialog, not inside it, so never scope these to the dialog locator. (Copy text and a file's
  // Download are the dialog's own primary action and are found inside the dialog.)
  const previewAction = (p, name) => p.getByRole('button', { name, exact: true });
  const sha256 = (b) => require('crypto').createHash('sha256').update(b).digest('hex');

  // Key hints. Every key the screen names ("Ctrl K", "Space or Esc to close", ...) must be pressed in a
  // step below and do what the text says. collectHints records what a screen shows; verified() records
  // that a step exercised it; the last step fails on any hint that was shown but never exercised.
  const KEYWORD = /\b(Esc|Escape|Space|Enter|Return|Tab|Del|Delete|Backspace|Ctrl|Cmd|Shift|Alt)\b|[\u2318\u21b5\u232b\u2191\u2193]/;
  // A keycap inside a search footer entry ("↑↓" in "↑↓ Move") is part of that entry, not a hint of its own, so
  // one hint is recorded once, in one form. Keycaps in any other hint are still collected on their own.
  const HINT_SELECTORS = '.ct-key:not(.ct-palette-foot .ct-hint .ct-key), .ct-palette-foot .ct-hint, .ct-sheet-foot > span, .app-hint';
  const seenHints = new Set(), verifiedHints = new Set();
  const hintsOf = (p, sel) => p.$$eval(sel, (els) => els.map((e) => [...e.childNodes].map((n) => n.textContent).join(' ').replace(/\s+/g, ' ').trim()));
  const collectHints = async (p) => {
    (await hintsOf(p, HINT_SELECTORS)).filter((t) => t && KEYWORD.test(t)).forEach((t) => seenHints.add(t));
  };
  const verified = (...texts) => texts.forEach((t) => verifiedHints.add(t));

  await step('sign-up screen shown for first visit', async () => {
    await page.goto(BASE);
    await page.getByRole('heading', { name: 'Set up your clipboard' }).waitFor({ timeout: 15000 });
  });
  await step('sign-up refuses a password under 10 characters', async () => {
    await page.getByLabel('Email').fill(email);
    await page.getByLabel('Password').fill('short');
    await page.getByRole('button', { name: 'Create account' }).click();
    if (!(await page.getByLabel('Password').evaluate((el) => el.validity.tooShort))) throw new Error('short password was not flagged');
    await page.getByRole('heading', { name: 'Set up your clipboard' }).waitFor({ timeout: 5000 });
  });
  await step('create owner account', async () => {
    await page.getByLabel('Email').fill(email);
    await page.getByLabel('Password').fill(password);
    await page.getByRole('button', { name: 'Create account' }).click();
    await page.getByRole('heading', { name: 'Create your clipboard passphrase' }).waitFor({ timeout: 15000 });
  });
  await step('passphrase screen refuses a short or mismatched passphrase', async () => {
    await page.getByLabel('Passphrase', { exact: true }).fill('too short');
    await page.getByLabel('Type it again').fill('too short');
    await page.getByRole('button', { name: 'Create passphrase' }).click();
    await page.getByText('Use at least 12 characters.').waitFor({ timeout: 5000 });
    await page.getByLabel('Passphrase', { exact: true }).fill(pass);
    await page.getByLabel('Type it again').fill(pass + ' typo');
    await page.getByRole('button', { name: 'Create passphrase' }).click();
    await page.getByText("Those don't match.").waitFor({ timeout: 5000 });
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
    const d = await downloadAfter(page, () => page.getByRole('dialog', { name: /Preview/ }).getByRole('button', { name: 'Download' }).click());
    const p = await d.path(); const buf = fs.readFileSync(p);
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
    await previewAction(page, 'Reveal').click();
    await dlg.getByText('S3cret-token-9f2a').waitFor({ timeout: 5000 });
    await dlg.getByRole('button', { name: 'Copy text' }).click();
    const t = await page.evaluate(() => navigator.clipboard.readText());
    if (t !== secret) throw new Error('clipboard has ' + JSON.stringify(t));
    await page.keyboard.press('Escape');
  });
  await step('search never shows or matches the text of a secret item', async () => {
    // The step above leaves one secret item whose text is "S3cret-token-9f2a". Search lists items by
    // name, and a secret's name is "Secret text"; it must not match, show, or leak what it holds.
    await page.keyboard.press('Control+k');
    const palette = page.getByRole('dialog', { name: 'Search clipboard' });
    await palette.waitFor({ timeout: 5000 });
    await page.getByPlaceholder(/Search/).fill('S3cret-token');
    await palette.getByText('Nothing matches that.').waitFor({ timeout: 5000 });
    if (await palette.getByText('S3cret-token').count()) throw new Error('secret text shown in search');
    await page.getByPlaceholder(/Search/).fill('Secret text');
    await palette.getByText('Secret text', { exact: true }).first().waitFor({ timeout: 5000 });
    if (await palette.getByText('S3cret-token').count()) throw new Error('secret text shown in search results');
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
    await page.waitForFunction(() => document.activeElement?.matches('[aria-label="Text preview"]'));
    for (const key of ['Tab', 'Tab', 'Tab', 'Shift+Tab', 'Shift+Tab', 'Shift+Tab']) {
      await page.keyboard.press(key);
      if (!await page.evaluate(() => !!document.activeElement?.closest('.preview-wrap'))) throw new Error('focus escaped preview on ' + key);
    }
    await body.focus();
    for (const key of ['Shift+Space', 'Control+Space', 'Alt+Space', 'Meta+Space']) {
      await page.keyboard.press(key);
      if (!await body.isVisible()) throw new Error(key + ' closed the preview');
    }
    const m = () => body.evaluate((e) => ({ top: e.scrollTop, over: e.scrollHeight - e.clientHeight, first: e.querySelector('.ct-sheet-text').getBoundingClientRect().top - e.getBoundingClientRect().top }));
    let r = await m();
    if (r.top !== 0 || r.first !== 0 || r.over <= 0) throw new Error('preview does not start at the top of scrollable text: ' + JSON.stringify(r));
    await body.hover();
    await page.mouse.wheel(0, 600);
    await page.waitForFunction(() => document.querySelector('[aria-label="Text preview"]').scrollTop > 0, null, { timeout: 5000 });
    await page.keyboard.press('Space');
    await page.getByRole('dialog', { name: /Preview/ }).waitFor({ state: 'detached', timeout: 5000 });
    if (!await card.evaluate((el) => el === document.activeElement)) throw new Error('focus did not return to the card');
    // Space on a button inside the preview must press that button, not close the preview.
    await page.getByRole('button', { name: 'Preview Secret text' }).click();
    const dlg = page.getByRole('dialog', { name: /Preview/ });
    await dlg.waitFor({ timeout: 5000 });
    await previewAction(page, 'Reveal').focus();
    await page.keyboard.press('Space');
    await dlg.getByText('S3cret-token-9f2a').waitFor({ timeout: 5000 });
    await page.keyboard.press('Escape');
    await dlg.waitFor({ state: 'detached', timeout: 5000 });
  });
  await step('key hints on screen do what they say', async () => {
    const closed = async (what) => {
      await page.waitForTimeout(250);
      if (await page.getByRole('dialog').count()) throw new Error(what + ' did not close the dialog');
    };
    await page.getByText('pasted hello world').first().waitFor({ timeout: 10000 });
    await collectHints(page);
    // Ctrl K opens search, and again closes it. The header names it.
    await page.keyboard.press('Control+k');
    const palette = page.getByRole('dialog', { name: 'Search clipboard' });
    await palette.waitFor({ timeout: 5000 });
    await collectHints(page);
    await page.keyboard.press('Control+k');
    await closed('Ctrl K');
    verified(...await hintsOf(page, '.ct-trigger .ct-key'));
    // The search box and its footer name Esc.
    await page.keyboard.press('Control+k');
    await palette.waitFor({ timeout: 5000 });
    const escHints = (await hintsOf(page, '.ct-palette-foot .ct-hint, .ct-palette-input .ct-key')).filter((t) => /^Esc\b/.test(t));
    await page.keyboard.press('Escape');
    await closed('Esc in search');
    verified(...escHints);
    // The arrow keys move the highlight through the results. Enter opens the highlighted one.
    await page.mouse.move(0, 0); // rows select on hover: a pointer resting over the list would move the highlight under the arrow keys
    await page.keyboard.press('Control+k');
    await palette.waitFor({ timeout: 5000 });
    await page.getByPlaceholder(/Search/).fill('');
    const rows = palette.locator('.ct-prow');
    await rows.nth(1).waitFor({ timeout: 5000 }).catch(() => {});
    if ((await rows.count()) < 2) throw new Error('the arrow keys need at least two search rows to test; found ' + (await rows.count()));
    await collectHints(page);
    const arrowHints = (await hintsOf(page, '.ct-palette-foot .ct-hint')).filter((t) => t.startsWith('\u2191\u2193'));
    const selectedIndex = () => palette.locator('.ct-prow').evaluateAll((els) => els.findIndex((e) => e.getAttribute('aria-selected') === 'true'));
    if ((await selectedIndex()) !== 0) throw new Error('a new search should start on the first row');
    await page.keyboard.press('ArrowDown');
    if ((await selectedIndex()) !== 1) throw new Error('ArrowDown did not move the highlight to the second row');
    await page.keyboard.press('ArrowUp');
    if ((await selectedIndex()) !== 0) throw new Error('ArrowUp did not move the highlight back to the first row');
    await page.keyboard.press('ArrowDown');
    if ((await selectedIndex()) !== 1) throw new Error('the highlight moved off the second row before Enter');
    const secondTitle = (await rows.nth(1).locator('.ct-prow-title').innerText()).trim();
    await page.keyboard.press('Enter');
    const quick = page.getByRole('dialog', { name: /Preview/ });
    await quick.waitFor({ timeout: 5000 });
    // A file or secret names itself in the dialog label; a text item shows its text in the dialog body.
    const opened = ((await quick.getAttribute('aria-label')) || '') + ' ' + (await quick.innerText());
    if (!opened.includes(secondTitle)) throw new Error('Enter did not open the second row "' + secondTitle + '"; opened: ' + opened.slice(0, 120));
    await page.keyboard.press('Escape');
    await closed('Escape after Enter on the second row');
    verified(...arrowHints);
    // The highlighted row shows an Enter keycap. Enter must open it.
    await page.keyboard.press('Control+k');
    await palette.waitFor({ timeout: 5000 });
    await page.getByPlaceholder(/Search/).fill('pasted hello');
    await page.locator('.ct-prow-action .ct-key').first().waitFor({ timeout: 5000 });
    await collectHints(page);
    const enterHints = await hintsOf(page, '.ct-prow-action .ct-key');
    // Simulate the Enter that accepts an IME candidate, then press a normal Enter.
    const search = palette.getByRole('textbox');
    const accepted = await search.evaluate((input) => input.dispatchEvent(new KeyboardEvent('keydown', {
      key: 'Enter', isComposing: true, bubbles: true, cancelable: true,
    })));
    if (!accepted || !await palette.isVisible()) throw new Error('search intercepted IME confirmation');
    await page.keyboard.press('Enter');
    await page.getByRole('dialog', { name: /Preview/ }).waitFor({ timeout: 5000 });
    verified(...enterHints);
    await page.keyboard.press('Escape');
    // The preview footer names the keys that close it ("Space or Esc to close"). Press each one.
    const KEY = { Esc: 'Escape', Space: 'Space' };
    await page.getByText('pasted hello world').first().click();
    const dlg = page.getByRole('dialog', { name: /Preview/ });
    await dlg.waitFor({ timeout: 5000 });
    await collectHints(page);
    const promise = (await dlg.locator('.ct-sheet-foot > span').allInnerTexts()).find((t) => / to close$/.test(t));
    if (!promise) throw new Error('the preview no longer says how to close it; update this step with the new text');
    const names = promise.replace(/ to close$/, '').split(/ or |, /);
    for (const n of names) {
      if (!KEY[n]) throw new Error('the preview says "' + n + '" closes it, and this test does not know that key. Add it to KEY in this step.');
      await page.keyboard.press(KEY[n]);
      await closed(n);
      await page.getByText('pasted hello world').first().click();
      await dlg.waitFor({ timeout: 5000 });
    }
    verified(promise);
    await page.keyboard.press('Escape');
    // Ctrl V pastes anywhere. The toolbar names it. Use the real key, not a synthetic event.
    await page.evaluate(() => navigator.clipboard.writeText('pasted with the real key'));
    await page.keyboard.press('Control+v');
    await page.getByText('pasted with the real key').first().waitFor({ timeout: 10000 });
    verified(...await hintsOf(page, '.app-hint'));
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
  await step('ticketed multi-chunk file uploads and downloads byte for byte', async () => {
    const big = require('crypto').randomBytes(9 * 1024 * 1024); // CTB2 chunk is 4 MiB, so this is three chunks
    await page.setInputFiles('input[type=file]', [{ name: 'big-random.bin', mimeType: 'application/octet-stream', buffer: big }]);
    await page.getByText('big-random.bin').first().waitFor({ timeout: 60000 });
    await page.waitForFunction(() => !document.body.innerText.includes('Encrypting and uploading'), null, { timeout: 60000 });
    await page.keyboard.press('Control+k');
    await page.getByPlaceholder(/Search/).fill('big-random');
    await page.getByText('big-random.bin').last().click();
    const dlg = page.getByRole('dialog', { name: /Preview/ });
    await dlg.waitFor({ timeout: 5000 });
    const d = await downloadAfter(page, () => dlg.getByRole('button', { name: 'Download' }).click());
    const got = fs.readFileSync(await d.path());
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
  await step('image preview Download confirms with a toast', async () => {
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAEAAAAAwCAIAAADUq2gEAAAAQklEQVR4nO3PMQ0AIBDAQMC/58cCI8NNSO4M9NqzZ78cH7TeA6ZIkCRJkiRJkiRJkiRJkiRJkiRJkiRJkiRJkiRJ+i8XVd4BsCbtzaIAAAAASUVORK5CYII=', 'base64');
    await page.setInputFiles('input[type=file]', [{ name: 'toast-check.png', mimeType: 'image/png', buffer: png }]);
    await page.getByText('toast-check.png').first().waitFor({ timeout: 30000 });
    await page.keyboard.press('Control+k');
    await page.getByPlaceholder(/Search/).fill('toast-check');
    await page.getByText('toast-check.png').last().click();
    const preview = page.getByRole('dialog', { name: /Preview/ });
    await preview.waitFor({ timeout: 5000 });
    await downloadAfter(page, () => previewAction(page, 'Download').click());
    await page.getByText('Downloaded').first().waitFor({ timeout: 5000 });
    await page.keyboard.press('Escape');
    await preview.waitFor({ state: 'detached', timeout: 5000 });
  });
  await step('sign-up closed for a second person', async () => {
    const r = await fetch(new URL('/api/auth/sign-up/email', BASE), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'x@example.com', password: 'another-password-1', name: 'x' }),
    });
    if (r.status < 400) throw new Error('sign-up allowed: ' + r.status);
  });
  await step('Quick Look caption follows Reveal and Hide', async () => {
    await page.getByRole('button', { name: 'Preview Secret text' }).first().click();
    const dlg = page.getByRole('dialog', { name: /Preview/ });
    await dlg.waitFor({ timeout: 5000 });
    await dlg.getByText(/Hidden/).first().waitFor({ timeout: 5000 });
    await previewAction(page, 'Reveal').click();
    await dlg.getByText('S3cret-token-9f2a').waitFor({ timeout: 5000 });
    if (await dlg.getByText(/Hidden ·/).count()) throw new Error('caption still says Hidden after Reveal');
    await previewAction(page, 'Hide').click();
    await dlg.getByText(/Hidden ·/).first().waitFor({ timeout: 5000 });
    await page.keyboard.press('Escape');
    await dlg.waitFor({ state: 'hidden', timeout: 5000 });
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
  await step('sign-in with a wrong password or unknown email shows an error and stays put', async () => {
    const { c, p } = await newPage({ viewport: { width: 1280, height: 860 } });
    await p.goto(BASE);
    await p.getByRole('heading', { name: 'Your clipboard, everywhere' }).waitFor({ timeout: 15000 });
    expect401 = true;
    for (const [mail, pw] of [[email, 'not-the-password-1'], ['nobody@example.com', password]]) {
      await p.getByLabel('Email').fill(mail);
      await p.getByLabel('Password').fill(pw);
      await p.getByRole('button', { name: 'Sign in', exact: true }).click();
      await p.locator('.ct-field-error').waitFor({ timeout: 15000 });
      await p.getByRole('heading', { name: 'Your clipboard, everywhere' }).waitFor({ timeout: 5000 });
      if (await p.getByRole('heading', { name: 'Welcome back' }).count()) throw new Error('signed in with bad credentials');
    }
    expect401 = false;
    await c.close();
  });
  await step('search field has its own accessible name', async () => {
    await page.keyboard.press('Control+k');
    const dialog = page.getByRole('dialog', { name: 'Search clipboard' });
    await dialog.waitFor({ timeout: 5000 });
    await page.getByRole('textbox', { name: 'Search clipboard' }).waitFor({ timeout: 5000 });
    if (!(await dialog.getByRole('textbox', { name: 'Search clipboard' }).isVisible())) throw new Error('search field is not visible in the search dialog');
    if ((await dialog.getByRole('button', { name: 'Close search' }).count()) !== 1) throw new Error('expected exactly one Close search button in the search dialog');
    if ((await dialog.getByRole('textbox', { name: 'Close search' }).count()) !== 0) throw new Error('search field is named Close search');
    await page.keyboard.press('Escape');
  });
  await step('search with no match says so', async () => {
    await page.keyboard.press('Control+k');
    await page.getByRole('dialog', { name: 'Search clipboard' }).waitFor({ timeout: 5000 });
    await page.getByPlaceholder(/Search/).fill('zzz-no-such-item');
    await page.getByText('Nothing matches that.').waitFor({ timeout: 5000 });
    await page.keyboard.press('Escape');
  });
  await step('text cards have different accessible names', async () => {
    await page.getByRole('button', { name: 'Preview Text: pasted hello world', exact: true }).waitFor({ timeout: 10000 });
    await page.getByRole('button', { name: 'Preview Text: ssh deploy@203.0.113.7 -p 2222', exact: true }).waitFor({ timeout: 10000 });
    if (await page.getByRole('button', { name: 'Preview Text', exact: true }).count()) throw new Error('a text card still has the plain name "Preview Text"');
  });
  await step('forgot-passphrase screen refuses a short passphrase and Cancel goes back', async () => {
    const { c, p } = await newPage({ viewport: { width: 1280, height: 860 } });
    await signInUI(p);
    await p.getByRole('button', { name: 'Forgot your passphrase?' }).click();
    await p.getByRole('heading', { name: 'Reset your passphrase' }).waitFor({ timeout: 5000 });
    await p.getByLabel('New passphrase').fill('short');
    await p.getByRole('button', { name: 'Delete items and reset' }).click();
    await p.getByText('Use at least 12 characters.').waitFor({ timeout: 5000 });
    await p.getByRole('button', { name: 'Cancel' }).click();
    await p.getByRole('heading', { name: 'Welcome back' }).waitFor({ timeout: 5000 });
    await unlockUI(p); // nothing was reset: the old passphrase still works
    await p.getByText('pasted hello world').first().waitFor({ timeout: 15000 });
    await c.close();
  });
  await step('a filter with no matches says so', async () => {
    // Earlier steps leave files behind (dropped-note.txt, big-random.bin). Delete every file through the UI so the
    // Files filter has no match, whatever those steps left. Later steps upload any file they need.
    const show = page.getByRole('group', { name: 'Show' });
    await show.getByRole('button', { name: 'Files' }).click();
    const cards = page.locator('.ct-card');
    for (let i = 0; i < 10 && await cards.count(); i++) {
      await cards.first().click();
      await page.getByRole('dialog', { name: /Preview/ }).waitFor({ timeout: 5000 });
      await page.getByRole('button', { name: 'Delete' }).click();
      await page.getByRole('dialog', { name: /Preview/ }).waitFor({ state: 'detached', timeout: 10000 });
    }
    await page.getByText('No files here yet.').waitFor({ timeout: 5000 });
    await show.getByRole('button', { name: 'All' }).click();
    await page.getByText('pasted hello world').first().waitFor({ timeout: 5000 });
  });
  await step('txt and md files copy their text exactly', async () => {
    const md = '# Title\n\n  - indented **bold** item\n\tcode\twith tabs   \n\n\n```sh\necho "caf\u00e9 \u2713"\n```\n';
    const txt = 'first line\r\n    second line\r\n';
    const wide = 'saved as UTF-16\n  still indented';
    await page.setInputFiles('input[type=file]', [
      { name: 'format-check.md', mimeType: 'text/markdown', buffer: Buffer.from(md) },
      { name: 'windows-notes.TXT', mimeType: 'text/plain', buffer: Buffer.from(txt) },
      { name: 'wide-notes.txt', mimeType: 'text/plain', buffer: Buffer.from('\ufeff' + wide, 'utf16le') },
      { name: 'not-really.txt', mimeType: 'text/plain', buffer: Buffer.from([0xc3, 0x28, 0x00, 0xff]) },
    ]);
    const card = (name) => page.getByRole('button', { name: 'Preview ' + name, exact: true });
    const dlg = page.getByRole('dialog', { name: /Preview/ });
    const clip = () => page.evaluate(() => navigator.clipboard.readText());
    // The copy finishes after the file downloads and decrypts, so poll until the clipboard changes.
    const expectClip = async (want, what) => {
      let got = await clip();
      for (let i = 0; i < 100 && got === 'untouched'; i++) { await page.waitForTimeout(100); got = await clip(); }
      if (got !== want) throw new Error(what + ': clipboard has ' + JSON.stringify(got));
    };
    // Wait for all four uploads: each new card reflows the grid under the pointer.
    for (const name of ['format-check.md', 'windows-notes.TXT', 'wide-notes.txt', 'not-really.txt']) await card(name).waitFor({ timeout: 30000 });
    await page.waitForFunction(() => !document.body.innerText.includes('Encrypting and uploading'), null, { timeout: 60000 });
    const copyFrom = async (name) => {
      await page.evaluate(() => navigator.clipboard.writeText('untouched'));
      await card(name).click();
      await dlg.getByRole('button', { name: 'Copy text' }).click();
    };
    for (const [name, want] of [['format-check.md', md], ['windows-notes.TXT', txt], ['wide-notes.txt', wide]]) {
      await copyFrom(name);
      await expectClip(want, name);
      await page.keyboard.press('Escape');
      await dlg.waitFor({ state: 'detached', timeout: 5000 });
    }
    // Download stays the main button, next to Copy text, with the same bytes.
    await card('format-check.md').click();
    const main = dlg.getByRole('button', { name: 'Download' });
    if (!await main.evaluate((el) => el.classList.contains('ct-btn-primary'))) throw new Error('Download is not the main button');
    const d = await downloadAfter(page, () => main.click());
    if (fs.readFileSync(await d.path(), 'utf8') !== md) throw new Error('downloaded markdown differs');
    await page.keyboard.press('Escape');
    // Enter on a focused card copies, the same as for a text item.
    await page.evaluate(() => navigator.clipboard.writeText('untouched'));
    await card('format-check.md').press('Enter');
    await expectClip(md, 'Enter on the markdown card');
    // A file that is not really text says so and leaves the clipboard alone.
    await copyFrom('not-really.txt');
    await page.getByText("This file isn't readable as text. Download it instead.").waitFor({ timeout: 10000 });
    if (await clip() !== 'untouched') throw new Error('unreadable file changed the clipboard: ' + JSON.stringify(await clip()));
    await page.keyboard.press('Escape');
    await dlg.waitFor({ state: 'detached', timeout: 5000 });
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
    await p.getByRole('button', { name: /Preview/ }).filter({ hasText: 'Scroll check line 1' }).first().tap();
    const region = p.getByRole('region', { name: 'Text preview' });
    await region.waitFor();
    await p.setViewportSize({ width: 844, height: 390 });
    await p.waitForTimeout(400);
    await noScroll('in landscape preview');
    for (const label of ['Copy text', 'Close preview', 'Delete']) {
      const control = p.locator('.preview-wrap').getByRole('button', { name: label, exact: true });
      const box = await control.boundingBox();
      if (!box || box.y < 0 || box.y + box.height > 390) throw new Error(label + ' clipped in landscape');
      await inView(control, label);
    }
    const box = await region.boundingBox();
    if (!box || box.height < 60) throw new Error('text area collapsed in landscape');
    const session = await c.newCDPSession(p);
    for (const [type, fraction] of [['touchStart', 0.85], ['touchMove', 0.5], ['touchMove', 0.15], ['touchEnd', 0]]) {
      const touchPoints = fraction ? [{ x: box.x + box.width / 2, y: box.y + box.height * fraction }] : [];
      await session.send('Input.dispatchTouchEvent', { type, touchPoints });
      await p.waitForTimeout(50);
    }
    await p.waitForFunction(() => document.querySelector('[aria-label="Text preview"]')?.scrollTop > 0, null, { timeout: 5000 });
    await p.getByRole('button', { name: 'Close preview' }).tap();
    await c.close();
  });
  await step('every screen in light and Midnight, on desktop and phone', async () => {
    // The same screens in all four combinations. A new screen or dialog belongs in this list.
    // Checks: the theme applied, no horizontal scroll, no text that is hard to read against its
    // background, and a screenshot of each (e2e/out/matrix-*.png) to look at.
    const devices = require('playwright').devices;
    const VIEWPORTS = { desktop: { viewport: { width: 1280, height: 860 } }, phone: { ...devices['iPhone 13'] } };
    const readability = () => {
      const canvas = document.createElement('canvas'); canvas.width = canvas.height = 1;
      const g = canvas.getContext('2d', { willReadFrequently: true });
      const rgba = (css) => { g.clearRect(0, 0, 1, 1); g.fillStyle = '#000'; g.fillStyle = css; g.fillRect(0, 0, 1, 1); const d = g.getImageData(0, 0, 1, 1).data; return d; };
      const lum = (d) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(d[0]) + 0.7152 * f(d[1]) + 0.0722 * f(d[2]); };
      const bgOf = (el) => {
        for (let e = el; e; e = e.parentElement) {
          const css = getComputedStyle(e).backgroundColor;
          if (css && css !== 'transparent') { g.clearRect(0, 0, 1, 1); g.fillStyle = css; g.fillRect(0, 0, 1, 1); const d = g.getImageData(0, 0, 1, 1).data; if (d[3] > 200) return d; }
        }
        return [255, 255, 255, 255];
      };
      const bad = [];
      for (const el of document.body.querySelectorAll('*')) {
        const own = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
        if (!own || el.closest('[disabled], script, style')) continue;
        const cs = getComputedStyle(el);
        if (cs.visibility === 'hidden' || cs.display === 'none' || !el.getClientRects().length) continue;
        let op = 1; for (let e = el; e; e = e.parentElement) op *= Number(getComputedStyle(e).opacity);
        if (op < 0.5) continue;
        const fg = rgba(cs.color), bg = bgOf(el);
        const a = lum(fg), b = lum(bg);
        const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
        if (ratio < 3) bad.push(el.tagName.toLowerCase() + '.' + String(el.className).split(' ')[0] + ' "' + el.textContent.trim().slice(0, 24) + '" ' + ratio.toFixed(1) + ':1');
      }
      return [...new Set(bad)];
    };
    const problems = [];
    for (const theme of ['light', 'dark']) for (const [vp, opts] of Object.entries(VIEWPORTS)) {
      const { c, p } = await newPage({ ...opts, colorScheme: theme });
      const at = async (screen) => {
        await p.waitForTimeout(400); // let enter animations finish
        const label = theme + ' ' + vp + ' ' + screen;
        const m = await p.evaluate(() => ({ t: document.documentElement.dataset.theme, sw: document.documentElement.scrollWidth, iw: window.innerWidth }));
        if (m.t !== theme) problems.push(label + ': theme is ' + m.t);
        if (m.sw > m.iw) problems.push(label + ': horizontal scroll ' + m.sw + ' > ' + m.iw);
        for (const b of await p.evaluate(readability)) problems.push(label + ': hard to read, ' + b);
        await collectHints(p);
        await p.screenshot({ path: path.join(OUT, 'matrix-' + theme + '-' + vp + '-' + screen.replace(/\W+/g, '-') + '.png') });
      };
      await p.goto(BASE);
      await p.getByRole('heading', { name: 'Your clipboard, everywhere' }).waitFor({ timeout: 15000 });
      await at('sign-in');
      await p.getByLabel('Email').fill(email);
      await p.getByLabel('Password').fill(password);
      await p.getByRole('button', { name: 'Sign in', exact: true }).click();
      await p.getByRole('heading', { name: 'Welcome back' }).waitFor({ timeout: 15000 });
      await at('unlock');
      await p.getByRole('button', { name: 'Forgot your passphrase?' }).click();
      await p.getByRole('heading', { name: 'Reset your passphrase' }).waitFor({ timeout: 5000 });
      await at('reset passphrase');
      await p.getByRole('button', { name: 'Cancel' }).click();
      await p.getByRole('heading', { name: 'Welcome back' }).waitFor({ timeout: 5000 });
      await unlockUI(p);
      await p.getByText('pasted hello world').first().waitFor({ timeout: 15000 });
      await at('clipboard');
      await p.getByRole('button', { name: 'New text' }).first().click();
      await p.getByPlaceholder('Type or paste text').fill('matrix check');
      await at('composer');
      await p.keyboard.press('Escape');
      await p.getByText('pasted hello world').first().click();
      await p.getByRole('dialog', { name: /Preview/ }).waitFor({ timeout: 5000 });
      await at('preview');
      await p.keyboard.press('Escape');
      await p.getByRole('button', { name: 'Preview format-check.md', exact: true }).click();
      await p.getByRole('dialog', { name: /Preview/ }).getByRole('button', { name: 'Copy text' }).waitFor({ timeout: 5000 });
      await at('text file preview');
      await p.keyboard.press('Escape');
      await p.locator('.ct-trigger').click();
      await p.getByRole('dialog', { name: 'Search clipboard' }).waitFor({ timeout: 5000 });
      await at('search');
      await c.close();
    }
    if (problems.length) throw new Error(problems.length + ' problem(s): ' + problems.join(' | '));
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
  await step('every key hint on screen was pressed by a step above', async () => {
    const missing = [...seenHints].filter((t) => !verifiedHints.has(t));
    if (missing.length) {
      throw new Error('the UI shows key hints that no step presses: ' + missing.map((t) => '"' + t + '"').join(', ') +
        '. Either remove the hint from the UI, or make the key really do it and press it in "key hints on screen do what they say".');
    }
  });
  await browser.close();
  // A page or console error fails the run even when every step passed: a blocked font, a CSP
  // violation or a crypto error in the browser is a real bug.
  if (errs.length) {
    console.log('FAIL page errors:\n' + [...new Set(errs)].join('\n'));
    process.exit(1);
  }
  console.log('no page errors');
  console.log(`e2e: ${steps} steps passed against ${BASE}`);
})().catch((e) => { console.error(e); process.exit(1); });
