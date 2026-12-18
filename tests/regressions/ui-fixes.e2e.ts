import { randomUUID } from 'node:crypto';
import { describe, test } from '@e2e-dev/web';
import { expect } from 'e2e';
import type { Screen } from 'e2e';
import { unlockClipboard } from '../helpers/unlock';

// One 1x1-ish PNG, enough for the image preview and the download.
const PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAEAAAAAwCAIAAADUq2gEAAAAQklEQVR4nO3PMQ0AIBDAQMC/58cCI8NNSO4M9NqzZ78cH7TeA6ZIkCRJkiRJkiRJkiRJkiRJkiRJkiRJkiRJkiRJ+i8XVd4BsCbtzaIAAAAASUVORK5CYII=';

// Short run-unique suffix. Card labels cut text at 40 characters, so keep the text short.
const shortId = () => randomUUID().slice(0, 8);

// Adds a text item and waits for its card. The empty clipboard shows a second "New text" button,
// and the toolbar copy comes first in the page, so take the first one.
async function addTextItem(screen: Screen, text: string): Promise<void> {
  await screen.getByRole('button', 'New text').nth(0).tap();
  await screen.getByPlaceholder('Type or paste text').fill(text);
  await screen.getByRole('button', 'Save').tap();
  await screen.getByRole('button', `Preview Text: ${text}`).waitFor();
}

// Adds a secret text item. Secret cards all share one label, so this waits for any of them.
async function addSecretItem(screen: Screen): Promise<void> {
  await screen.getByRole('button', 'New text').nth(0).tap();
  await screen.getByPlaceholder('Type or paste text').fill(`secret ${shortId()}`);
  await screen.getByLabel('Hide until revealed', { exact: false }).check();
  await screen.getByRole('button', 'Save').tap();
  // Earlier runs may have left secret cards behind, so this matches the first one listed.
  await screen.getByRole('button', 'Preview Secret text').nth(0).waitFor();
}

describe('search, cards and previews', { tags: ['regression'], session: 'owner' }, () => {
  test('the search field has its own accessible name', async ({ app, screen }) => {
    await unlockClipboard(app, screen);

    await screen.getByRole('button', 'Search or paste').tap();

    const dialog = screen.getByRole('dialog', 'Search clipboard');
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('textbox', 'Search clipboard')).toBeVisible();
    await expect(dialog.getByRole('button', 'Close search')).toHaveCount(1);
    await expect(dialog.getByRole('textbox', 'Close search')).toHaveCount(0);
  });

  test('text cards have different accessible names', async ({ app, screen }) => {
    await unlockClipboard(app, screen);
    const one = `alpha card one ${shortId()}`;
    const two = `beta card two ${shortId()}`;

    await addTextItem(screen, one);
    await addTextItem(screen, two);

    await expect(screen.getByRole('button', `Preview Text: ${one}`)).toBeVisible();
    await expect(screen.getByRole('button', `Preview Text: ${two}`)).toBeVisible();
    await expect(screen.getByRole('button', 'Preview Text')).toHaveCount(0);
  });

  // Needs a backend with no image items. Other tests upload an image, and items persist,
  // so this fails once any image exists.
  test('a filter with no matches says so', { tags: ['regression', 'needs-clean-backend'] }, async ({ app, screen }) => {
    await unlockClipboard(app, screen);
    await addTextItem(screen, `filter check ${shortId()}`);

    await screen.getByRole('button', 'Images').tap();

    await expect(screen.getByText('No images here yet.')).toBeVisible();
  });

  test('the secret preview caption drops Hidden after Reveal', async ({ app, screen }) => {
    await unlockClipboard(app, screen);
    await addSecretItem(screen);
    await screen.getByRole('button', 'Preview Secret text').nth(0).tap();
    const dialog = screen.getByRole('dialog', 'Preview Secret text');
    await dialog.getByText(/Hidden ·/).waitFor();

    // Reveal sits in the actions bar just below the dialog, so find it on the screen.
    await screen.getByRole('button', 'Reveal').tap();
    await dialog.getByText(/1 line ·/).waitFor();

    await expect(dialog).toContainText(/1 line ·/);
    await expect(dialog).not.toContainText(/Hidden ·/);
  });

  test('the secret preview caption shows Hidden again after Hide', async ({ app, screen }) => {
    await unlockClipboard(app, screen);
    await addSecretItem(screen);
    await screen.getByRole('button', 'Preview Secret text').nth(0).tap();
    const dialog = screen.getByRole('dialog', 'Preview Secret text');
    await dialog.getByText(/Hidden ·/).waitFor();
    await screen.getByRole('button', 'Reveal').tap();
    await dialog.getByText(/1 line ·/).waitFor();

    await screen.getByRole('button', 'Hide').tap();

    await expect(dialog).toContainText(/Hidden ·/);
  });

  test('downloading from an image preview confirms with a toast', async ({ app, browser, screen }) => {
    await unlockClipboard(app, screen);
    const fileName = `regression-download-${shortId()}.png`;
    await screen.getByRole('button', 'Upload').setInputFiles({
      name: fileName,
      mimeType: 'image/png',
      buffer: Buffer.from(PNG_BASE64, 'base64'),
    });
    // While it uploads, a placeholder card has the same "Preview ..." label but cannot be opened.
    await expect(screen.getByText(/Encrypting and uploading/)).toHaveCount(0);
    await screen.getByRole('button', `Preview ${fileName}`).tap();
    await screen.getByRole('dialog', `Preview ${fileName}`).waitFor();

    // Download sits in the actions bar below the dialog, not inside it.
    await browser.waitForDownload(() => screen.getByRole('button', 'Download').tap());

    await expect(screen.getByText('Downloaded')).toBeVisible();
  });

  test('ArrowDown moves the search highlight to the next row', async ({ app, screen, browser }) => {
    await unlockClipboard(app, screen);
    const token = shortId();
    await addTextItem(screen, `arrow one ${token}`);
    await addTextItem(screen, `arrow two ${token}`);
    await screen.getByRole('button', 'Search or paste').tap();
    const dialog = screen.getByRole('dialog', 'Search clipboard');
    // Narrow to the two items of this test so the rows are known.
    await dialog.getByRole('textbox', 'Search clipboard').fill(token);
    const rows = dialog.getByRole('button', { name: new RegExp(token) });
    await rows.nth(1).waitFor();

    await browser.keyboard.press('ArrowDown');

    // Rows keep their search order: nth(0) is the first row, nth(1) the second.
    await expect(rows.nth(0)).toHaveAttribute('aria-selected', 'false');
    await expect(rows.nth(1)).toHaveAttribute('aria-selected', 'true');
  });

  test('ArrowUp on the first row wraps to the last row', async ({ app, screen, browser }) => {
    await unlockClipboard(app, screen);
    const token = shortId();
    await addTextItem(screen, `wrap one ${token}`);
    await addTextItem(screen, `wrap two ${token}`);
    await screen.getByRole('button', 'Search or paste').tap();
    const dialog = screen.getByRole('dialog', 'Search clipboard');
    await dialog.getByRole('textbox', 'Search clipboard').fill(token);
    const rows = dialog.getByRole('button', { name: new RegExp(token) });
    await rows.nth(1).waitFor();

    await browser.keyboard.press('ArrowUp');

    await expect(rows.nth(0)).toHaveAttribute('aria-selected', 'false');
    await expect(rows.nth(1)).toHaveAttribute('aria-selected', 'true');
  });
});
