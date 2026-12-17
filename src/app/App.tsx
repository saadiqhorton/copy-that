import { useCallback, useEffect, useRef, useState } from "react";
import { useConvexAuth, useQuery } from "convex/react";
import { api } from "../../convex/_generated/api";
import { clearTrustedKey, loadTrustedKey } from "../crypto";
import { useTheme } from "../lib/theme";
import { SignIn, CreatePassphrase, Unlock, Splash } from "./AuthScreens";
import { Clipboard } from "./Clipboard";

const IDLE_LOCK_MS = 30 * 60_000;

/**
 * The flow: sign in once per device (the session lasts 90 days), then the passphrase is the
 * only thing typed. The decrypted master key lives only in memory, or in IndexedDB as a
 * non-extractable key when "Keep unlocked on this device" is ticked.
 */
export function App() {
  const { theme, toggle } = useTheme();
  const { isLoading, isAuthenticated } = useConvexAuth();
  const me = useQuery(api.auth.me, isAuthenticated ? {} : "skip");
  const vault = useQuery(api.vault.get, isAuthenticated ? {} : "skip");
  const [key, setKey] = useState<CryptoKey | null>(null);
  // The vault (by its wrappedKey) that `key` opens. A passphrase reset on another device
  // replaces the vault, and this device must not keep writing with the old key.
  const [keyVault, setKeyVault] = useState<string | null>(null);
  const [trusted, setTrusted] = useState(false);
  const [checkedTrusted, setCheckedTrusted] = useState<string | null>(null);

  // A device the person trusts opens unlocked.
  useEffect(() => {
    if (!me || vault === undefined || checkedTrusted === me.id) return;
    loadTrustedKey(me.id).then(async (t) => {
      if (t && vault && t.vault === vault.wrappedKey) {
        setKey(t.key); setKeyVault(t.vault); setTrusted(true);
      } else if (t) {
        await clearTrustedKey(me.id);
      }
      setCheckedTrusted(me.id);
    });
  }, [me, vault, checkedTrusted]);

  // The vault changed under us (reset elsewhere): forget the old key and ask again.
  useEffect(() => {
    if (!me || !key || vault === undefined || !keyVault) return;
    if (vault === null || vault.wrappedKey !== keyVault) {
      setKey(null); setKeyVault(null); setTrusted(false);
      void clearTrustedKey(me.id);
    }
  }, [me, key, keyVault, vault]);

  // Signing out forgets the key.
  useEffect(() => {
    if (!isLoading && !isAuthenticated) { setKey(null); setKeyVault(null); setTrusted(false); setCheckedTrusted(null); }
  }, [isLoading, isAuthenticated]);

  const lock = useCallback(async () => {
    if (me) await clearTrustedKey(me.id);
    setTrusted(false);
    setKey(null);
    setKeyVault(null);
  }, [me]);

  useIdleLock(!!key && !trusted, lock);

  if (isLoading || (isAuthenticated && (me === undefined || vault === undefined || checkedTrusted !== me?.id))) {
    return <Splash />;
  }
  if (!isAuthenticated || !me) return <SignIn />;
  if (vault === null) return <CreatePassphrase onCreated={(k, v) => { setKey(k); setKeyVault(v); }} />;
  if (!key && vault) {
    return (
      <Unlock
        me={me}
        vault={vault}
        onUnlocked={(k, keep, v) => { setKey(k); setKeyVault(v); setTrusted(keep); }}
      />
    );
  }
  if (!key) return <Splash />;
  return <Clipboard cryptoKey={key} theme={theme} onToggleTheme={toggle} onLock={lock} />;
}

function useIdleLock(active: boolean, lock: () => void) {
  const last = useRef(Date.now());
  useEffect(() => {
    if (!active) return;
    last.current = Date.now();
    const bump = () => { last.current = Date.now(); };
    const events = ["pointerdown", "keydown", "paste", "drop", "wheel"] as const;
    events.forEach((e) => window.addEventListener(e, bump, { passive: true }));
    const timer = window.setInterval(() => {
      if (Date.now() - last.current > IDLE_LOCK_MS) lock();
    }, 30_000);
    return () => {
      events.forEach((e) => window.removeEventListener(e, bump));
      window.clearInterval(timer);
    };
  }, [active, lock]);
}
