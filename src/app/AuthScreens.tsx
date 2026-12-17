import { useState, type FormEvent, type ReactNode } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "../../convex/_generated/api";
import { createVault, saveTrustedKey, unlockVault, WrongPassphraseError, type VaultRecord } from "../crypto";
import { authClient } from "../lib/auth-client";
import { errorMessage } from "../lib/format";
import { Button, EncryptedPill, Icon, Logo, TextField } from "../ui/components";

function Card({ children }: { children: ReactNode }) {
  return (
    <main className="ct-root auth-page">
      <div className="auth-card">{children}</div>
    </main>
  );
}

function Title({ title, body }: { title: string; body: string }) {
  return (
    <div>
      <h1 className="auth-title">{title}</h1>
      <p className="auth-body">{body}</p>
    </div>
  );
}

export function Splash() {
  return (
    <main className="ct-root auth-page" aria-busy="true">
      <Logo size={44} showName={false} />
    </main>
  );
}

export function SignIn() {
  const info = useQuery(api.auth.authInfo);
  const [mode, setMode] = useState<"in" | "up" | null>(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const creating = (mode ?? (info && !info.hasOwner ? "up" : "in")) === "up";

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(undefined);
    const res = creating
      ? await authClient.signUp.email({ email, password, name: email.split("@")[0] })
      : await authClient.signIn.email({ email, password });
    setBusy(false);
    if (res.error) setError(res.error.message ?? "That didn't work. Check your details and try again.");
  };

  const google = async () => {
    setError(undefined);
    const res = await authClient.signIn.social({ provider: "google", callbackURL: window.location.origin });
    if (res?.error) setError(res.error.message);
  };

  return (
    <Card>
      <Logo size={44} showName={false} />
      <Title
        title={creating ? "Set up your clipboard" : "Your clipboard, everywhere"}
        body={
          creating
            ? "Create the account for this Copy That. Paste on one device, grab it on another, end-to-end encrypted and gone after 24 hours."
            : "Paste on one device, grab it on another. Everything is end-to-end encrypted and gone after 24 hours."
        }
      />
      {info?.google && (
        <Button size="lg" block icon="google" onClick={google}>
          Continue with Google
        </Button>
      )}
      <form className="auth-form" onSubmit={submit}>
        <TextField label="Email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        <TextField
          label="Password"
          type="password"
          autoComplete={creating ? "new-password" : "current-password"}
          required
          minLength={10}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          hint={creating ? "At least 10 characters. This signs you in; your passphrase comes next." : undefined}
          error={error}
        />
        <Button variant="primary" size="lg" block type="submit" disabled={busy}>
          {busy ? "One moment…" : creating ? "Create account" : "Sign in"}
        </Button>
      </form>
      {info?.signupOpen && info.hasOwner && (
        <button type="button" className="auth-link" onClick={() => setMode(creating ? "in" : "up")}>
          {creating ? "Already have an account? Sign in" : "New here? Create an account"}
        </button>
      )}
      <p className="auth-note">You only do this once on each device. After that, your passphrase is all you need.</p>
      <div className="auth-center"><EncryptedPill label="End-to-end encrypted" /></div>
    </Card>
  );
}

export function CreatePassphrase({ onCreated }: { onCreated: (key: CryptoKey, vault: string) => void }) {
  const create = useMutation(api.vault.create);
  const [pass, setPass] = useState("");
  const [again, setAgain] = useState("");
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (pass.length < 12) return setError("Use at least 12 characters.");
    if (pass !== again) return setError("Those don't match.");
    setBusy(true);
    setError(undefined);
    try {
      const { record, key } = await createVault(pass);
      await create(record);
      onCreated(key, record.wrappedKey);
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  };

  return (
    <Card>
      <div className="auth-badge"><Icon name="lock" size={22} /></div>
      <Title
        title="Create your clipboard passphrase"
        body="From now on this is how you open your clipboard. It encrypts everything in your browser, and only you know it."
      />
      <form className="auth-form" onSubmit={submit}>
        <TextField label="Passphrase" type="password" autoComplete="new-password" autoFocus placeholder="At least 12 characters" value={pass} onChange={(e) => setPass(e.target.value)} />
        <TextField
          label="Type it again"
          type="password"
          autoComplete="new-password"
          value={again}
          onChange={(e) => setAgain(e.target.value)}
          hint="We can't recover it. If you forget it, you reset it and lose at most the last 24 hours of items."
          error={error}
        />
        <Button variant="primary" size="lg" block type="submit" disabled={busy}>
          {busy ? "Encrypting…" : "Create passphrase"}
        </Button>
      </form>
    </Card>
  );
}

type Me = { id: string; email: string; name: string; image: string | null };

export function Unlock({ me, vault, onUnlocked }: { me: Me; vault: VaultRecord; onUnlocked: (key: CryptoKey, keep: boolean, vault: string) => void }) {
  const reset = useMutation(api.vault.reset);
  const [pass, setPass] = useState("");
  const [keep, setKeep] = useState(false);
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [resetting, setResetting] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!pass) return;
    setBusy(true);
    setError(undefined);
    try {
      const key = await unlockVault(pass, vault);
      if (keep) await saveTrustedKey(me.id, key, vault.wrappedKey);
      onUnlocked(key, keep, vault.wrappedKey);
    } catch (err) {
      setError(err instanceof WrongPassphraseError ? "That passphrase didn't unlock your clipboard." : errorMessage(err));
      setBusy(false);
    }
  };

  if (resetting) return <ResetPassphrase onCancel={() => setResetting(false)} onDone={(k, v) => onUnlocked(k, false, v)} reset={reset} />;

  return (
    <Card>
      <Logo size={44} showName={false} />
      <Title title="Welcome back" body="Enter your passphrase to unlock your clipboard." />
      <div className="auth-account">
        <div className="auth-avatar">{(me.name || me.email).slice(0, 1).toUpperCase()}</div>
        <div className="auth-account-text">
          <div className="auth-account-email">{me.email}</div>
          <div className="auth-account-sub">Signed in on this device</div>
        </div>
        <button type="button" className="auth-link" onClick={() => authClient.signOut()}>Switch</button>
      </div>
      <form className="auth-form" onSubmit={submit}>
        <TextField label="Passphrase" type="password" autoComplete="current-password" autoFocus value={pass} onChange={(e) => setPass(e.target.value)} error={error} />
        <label className="auth-check">
          <input type="checkbox" checked={keep} onChange={(e) => setKeep(e.target.checked)} />
          <span>
            Keep unlocked on this device
            <small>Skip this screen next time. Only on a device you trust.</small>
          </span>
        </label>
        <Button variant="primary" size="lg" block type="submit" icon="lock" disabled={busy}>
          {busy ? "Unlocking…" : "Unlock"}
        </Button>
      </form>
      <div className="auth-center">
        <button type="button" className="auth-link" onClick={() => setResetting(true)}>Forgot your passphrase?</button>
      </div>
    </Card>
  );
}

function ResetPassphrase({ onCancel, onDone, reset }: {
  onCancel: () => void;
  onDone: (key: CryptoKey, vault: string) => void;
  reset: (args: VaultRecord) => Promise<unknown>;
}) {
  const [pass, setPass] = useState("");
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (pass.length < 12) return setError("Use at least 12 characters.");
    setBusy(true);
    try {
      const { record, key } = await createVault(pass);
      await reset(record);
      onDone(key, record.wrappedKey);
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  };
  return (
    <Card>
      <div className="auth-badge danger"><Icon name="trash" size={22} /></div>
      <Title
        title="Reset your passphrase"
        body="Nobody can recover the old one, so resetting deletes everything currently in your clipboard. Items only last 24 hours, so that's all you lose."
      />
      <form className="auth-form" onSubmit={submit}>
        <TextField label="New passphrase" type="password" autoComplete="new-password" autoFocus placeholder="At least 12 characters" value={pass} onChange={(e) => setPass(e.target.value)} error={error} />
        <Button variant="danger" size="lg" block type="submit" disabled={busy}>
          {busy ? "Resetting…" : "Delete items and reset"}
        </Button>
      </form>
      <div className="auth-center"><button type="button" className="auth-link" onClick={onCancel}>Cancel</button></div>
    </Card>
  );
}
