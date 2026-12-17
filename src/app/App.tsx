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
  const [trusted, setTrusted] = useState(false);
  const [checkedTrusted, setCheckedTrusted] = useState<string | null>(null);

  // A device the person trusts opens unlocked.
  useEffect(() => {
    if (!me || checkedTrusted === me.id) return;
    loadTrustedKey(me.id).then((k) => {
      if (k) { setKey(k); setTrusted(true); }
      setCheckedTrusted(me.id);
    });
  }, [me, checkedTrusted]);

  // Signing out forgets the key.
  useEffect(() => {
    if (!isLoading && !isAuthenticated) { setKey(null); setTrusted(false); setCheckedTrusted(null); }
  }, [isLoading, isAuthenticated]);

  const lock = useCallback(async () => {
    if (me) await clearTrustedKey(me.id);
    setTrusted(false);
    setKey(null);
  }, [me]);

  useIdleLock(!!key && !trusted, lock);

  if (isLoading || (isAuthenticated && (me === undefined || vault === undefined || checkedTrusted !== me?.id))) {
    return <Splash />;
  }
  if (!isAuthenticated || !me) return <SignIn />;
  if (vault === null) return <CreatePassphrase onCreated={setKey} />;
  if (!key && vault) {
    return (
      <Unlock
        me={me}
        vault={vault}
        onUnlocked={(k, keep) => { setKey(k); setTrusted(keep); }}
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
