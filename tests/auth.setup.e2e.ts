import { test } from '@e2e-dev/web';
import { expect, credentials } from 'e2e';

// Explore and bug bash start from this session. Saved sessions last one run, so this runs before
// every explore. E2E_SETUP=create (the default) makes the owner and the passphrase on a FRESH
// instance, which scripts/explore.sh provides. E2E_SETUP=signin signs in to an owner that already
// exists, for repeat runs against the same backend (a bug bash).
// Either way the clipboard ends up locked, with the sign-in saved. The "keep unlocked" key is a
// CryptoKey in IndexedDB and cannot survive a saved session, so the explorer types the passphrase
// (credential "vault") on the Unlock screen itself.
test.setup('create or sign in the owner, leaving the clipboard locked', { sessions: ['owner'] }, async ({ app, screen, session }) => {
  const owner = credentials.user('owner');
  const vault = credentials.user('vault');
  const signin = process.env.E2E_SETUP === 'signin';

  await app.open('/');
  await screen.getByLabel('Email').fill(owner.username);
  await screen.getByLabel('Password').fill(owner.password);

  if (signin) {
    await screen.getByRole('button', 'Sign in').tap();
  } else {
    await screen.getByRole('button', 'Create account').tap();
    await screen.getByLabel('Passphrase').fill(vault.password);
    await screen.getByLabel('Type it again').fill(vault.password);
    await screen.getByRole('button', 'Create passphrase').tap();
    await screen.getByRole('button', 'Lock clipboard').tap();
  }

  await expect(screen.getByRole('heading', 'Welcome back')).toBeVisible();
  await session.save('owner');
});
