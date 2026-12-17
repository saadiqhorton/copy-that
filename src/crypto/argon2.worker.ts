import { deriveInThread, type KdfParams } from "./kdf";

self.onmessage = async (e: MessageEvent<{ passphrase: string; salt: Uint8Array; kdf: KdfParams }>) => {
  try {
    const out = await deriveInThread(e.data.passphrase, e.data.salt, e.data.kdf);
    (self as unknown as Worker).postMessage({ ok: true, out });
  } catch (err) {
    (self as unknown as Worker).postMessage({ ok: false, error: String(err) });
  }
};
