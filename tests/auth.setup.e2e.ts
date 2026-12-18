import { test } from '@e2e-dev/web';
import { expect, credentials } from 'e2e';

// Explore and bug bash start from this session. It needs a FRESH instance (no owner yet), which
// scripts/explore.sh provides. It creates the owner and the passphrase, then locks the clipboard
// and saves the signed-in session. The saved session holds the sign-in cookie only: the "keep
// unlocked" key is a CryptoKey in IndexedDB and cannot survive a saved session, so the explorer
// opens the Unlock screen and types the passphrase (credential "vault") itself.
test.setup('create the owner and set the passphrase', { sessions: ['owner'] }, async ({ app, screen, session }) => {
  const owner = credentials.user('owner');
  const vault = credentials.user('vault');

  await app.open('/');
  await screen.getByLabel('Email').fill(owner.username);
  await screen.getByLabel('Password').fill(owner.password);
  await screen.getByRole('button', 'Create account').tap();

  await screen.getByLabel('Passphrase').fill(vault.password);
  await screen.getByLabel('Type it again').fill(vault.password);
  await screen.getByRole('button', 'Create passphrase').tap();
  await screen.getByRole('button', 'Lock clipboard').tap();

  await expect(screen.getByRole('heading', 'Welcome back')).toBeVisible();
  await session.save('owner');
});
