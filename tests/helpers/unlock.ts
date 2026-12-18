import { credentials } from 'e2e';
import type { App, Screen } from 'e2e';

// Opens the app and unlocks the clipboard with the test passphrase. Every test in tests/regressions
// calls this first. The passphrase is a credential handle: it goes only into fill().
export async function unlockClipboard(app: App, screen: Screen): Promise<void> {
  await app.open('/');
  await screen.getByLabel('Passphrase').fill(credentials.user('vault').password);
  await screen.getByRole('button', 'Unlock').tap();
  await screen.getByRole('button', 'Lock clipboard').waitFor();
}
