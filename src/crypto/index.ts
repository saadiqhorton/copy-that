import { deriveInThread, type KdfParams } from "./kdf";
import { z } from "zod";

export type { KdfParams };
export class WrongPassphraseError extends Error {}
export type VaultRecord = { salt: string; kdf: KdfParams; wrappedKey: string };
export const DEFAULT_KDF: KdfParams = { m: 65536, t: 3, p: 1 };
const KdfParamsSchema = z.object({
  m: z.number().int().min(8).max(DEFAULT_KDF.m),
  t: z.number().int().min(1).max(DEFAULT_KDF.t),
  p: z.literal(DEFAULT_KDF.p),
}).strict();

function parseKdfParams(value: unknown): KdfParams {
  const result = KdfParamsSchema.safeParse(value);
  if (!result.success) throw new Error("This vault uses unsupported encryption settings.");
  return result.data;
}

const subtle = () => globalThis.crypto.subtle;
const rand = (n: number) => globalThis.crypto.getRandomValues(new Uint8Array(n));
const enc = new TextEncoder();
const dec = new TextDecoder();

// ---- base64 ----
export function toB64(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(s);
}
export function fromB64(s: string): Uint8Array {
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

const concat = (a: Uint8Array, b: Uint8Array) => {
  const o = new Uint8Array(a.length + b.length);
  o.set(a);
  o.set(b, a.length);
  return o;
};

// ---- KDF (worker when available) ----
function derive(passphrase: string, salt: Uint8Array, kdf: KdfParams): Promise<Uint8Array> {
  if (typeof Worker === "undefined") return deriveInThread(passphrase, salt, kdf);
  return new Promise((resolve, reject) => {
    const w = new Worker(new URL("./argon2.worker.ts", import.meta.url), { type: "module" });
    w.onmessage = (e: MessageEvent<{ ok: boolean; out?: Uint8Array; error?: string }>) => {
      w.terminate();
      if (e.data.ok) resolve(e.data.out!);
      else reject(new Error(e.data.error));
    };
    w.onerror = (e) => {
      w.terminate();
      reject(new Error(e.message));
    };
    w.postMessage({ passphrase, salt, kdf });
  });
}

async function wrappingKey(passphrase: string, salt: Uint8Array, kdf: KdfParams) {
  const raw = await derive(passphrase, salt, kdf);
  return subtle().importKey("raw", raw as BufferSource, "AES-GCM", false, ["encrypt", "decrypt"]);
}

const importMaster = (raw: Uint8Array) =>
  subtle().importKey("raw", raw as BufferSource, "AES-GCM", false, ["encrypt", "decrypt"]);

// ---- vault ----
export async function createVault(passphrase: string, kdf: KdfParams = DEFAULT_KDF) {
  const params = parseKdfParams(kdf);
  const salt = rand(16);
  const wrap = await wrappingKey(passphrase, salt, params);
  let raw: Uint8Array | null = rand(32);
  const iv = rand(12);
  const ct = new Uint8Array(await subtle().encrypt({ name: "AES-GCM", iv }, wrap, raw as BufferSource));
  const key = await importMaster(raw);
  raw.fill(0);
  raw = null;
  return { record: { salt: toB64(salt), kdf: params, wrappedKey: toB64(concat(iv, ct)) }, key };
}

export async function unlockVault(passphrase: string, record: VaultRecord): Promise<CryptoKey> {
  const kdf = parseKdfParams(record.kdf);
  const wrap = await wrappingKey(passphrase, fromB64(record.salt), kdf);
  const w = fromB64(record.wrappedKey);
  let raw: Uint8Array;
  try {
    raw = new Uint8Array(
      await subtle().decrypt({ name: "AES-GCM", iv: w.slice(0, 12) }, wrap, w.slice(12) as BufferSource),
    );
  } catch {
    throw new WrongPassphraseError("Wrong passphrase");
  }
  const key = await importMaster(raw);
  raw.fill(0);
  return key;
}

// ---- strings / JSON ----
export const randomId = () => Array.from(rand(16), (b) => b.toString(16).padStart(2, "0")).join("");
export const idAad = (id: string) => enc.encode(id);

export async function encryptString(key: CryptoKey, s: string, aad?: Uint8Array): Promise<string> {
  const iv = rand(12);
  const ct = new Uint8Array(
    await subtle().encrypt({ name: "AES-GCM", iv, ...(aad ? { additionalData: aad as BufferSource } : {}) }, key, enc.encode(s)),
  );
  return toB64(concat(iv, ct));
}
export async function decryptString(key: CryptoKey, b64: string, aad?: Uint8Array): Promise<string> {
  const b = fromB64(b64);
  const pt = await subtle().decrypt(
    { name: "AES-GCM", iv: b.slice(0, 12), ...(aad ? { additionalData: aad as BufferSource } : {}) },
    key,
    b.slice(12) as BufferSource,
  );
  return dec.decode(pt);
}
export const encryptJSON = (key: CryptoKey, value: unknown) => encryptString(key, JSON.stringify(value));
export async function decryptJSON<T>(key: CryptoKey, b64: string): Promise<T> {
  return JSON.parse(await decryptString(key, b64)) as T;
}

// ---- blobs (CTB2) ----
// Layout: "CTB2" | chunk size (u32 BE) | random file ID (16 bytes) | chunks of (IV | ciphertext+tag).
// Each chunk authenticates the whole header plus its index and a last-chunk flag, so chunks
// can't be reordered, dropped, or spliced in from another file encrypted with the same key.
const CHUNK = 4 * 1024 * 1024;
const TAG = 16;
const HEADER = 24;

function aad(header: Uint8Array, index: number, last: boolean): Uint8Array {
  const a = new Uint8Array(HEADER + 5);
  a.set(header);
  new DataView(a.buffer).setUint32(HEADER, index, false);
  a[HEADER + 4] = last ? 1 : 0;
  return a;
}

export async function encryptBlob(
  key: CryptoKey,
  data: Blob,
  onProgress?: (fraction: number) => void,
): Promise<Blob> {
  const header = new Uint8Array(HEADER);
  header.set([0x43, 0x54, 0x42, 0x32]); // "CTB2"
  new DataView(header.buffer).setUint32(4, CHUNK, false);
  header.set(rand(16), 8);
  const parts: BlobPart[] = [header as BufferSource];
  const n = Math.max(1, Math.ceil(data.size / CHUNK));
  for (let i = 0; i < n; i++) {
    const plain = await data.slice(i * CHUNK, (i + 1) * CHUNK).arrayBuffer();
    const iv = rand(12);
    const ct = await subtle().encrypt(
      { name: "AES-GCM", iv, additionalData: aad(header, i, i === n - 1) as BufferSource },
      key,
      plain,
    );
    parts.push(iv as BufferSource, ct);
    onProgress?.((i + 1) / n);
  }
  return new Blob(parts, { type: "application/octet-stream" });
}

/** Hex of the random file ID in a CTB2 header; stored in item meta to bind the file to its item. */
export async function blobFileId(encBlob: Blob): Promise<string> {
  const header = new Uint8Array(await encBlob.slice(0, HEADER).arrayBuffer());
  if (header.length < HEADER || String.fromCharCode(...header.subarray(0, 4)) !== "CTB2") {
    throw new Error("Corrupted file");
  }
  return Array.from(header.subarray(8, 24), (b) => b.toString(16).padStart(2, "0")).join("");
}

export async function decryptBlob(
  key: CryptoKey,
  data: Blob,
  type?: string,
  onProgress?: (fraction: number) => void,
  expectId?: string,
): Promise<Blob> {
  const header = new Uint8Array(await data.slice(0, HEADER).arrayBuffer());
  if (expectId !== undefined && (await blobFileId(data)) !== expectId) throw new Error("Corrupted file");
  if (header.length < HEADER || String.fromCharCode(...header.subarray(0, 4)) !== "CTB2") {
    throw new Error("Corrupted file");
  }
  const chunk = new DataView(header.buffer).getUint32(4, false);
  if (chunk === 0) throw new Error("Corrupted file");
  const stride = 12 + chunk + TAG;
  const total = data.size - HEADER;
  if (total < 12 + TAG) throw new Error("Corrupted file");
  const n = Math.ceil(total / stride);
  const parts: BlobPart[] = [];
  for (let i = 0; i < n; i++) {
    const last = i === n - 1;
    const buf = new Uint8Array(await data.slice(HEADER + i * stride, HEADER + (i + 1) * stride).arrayBuffer());
    try {
      const pt = await subtle().decrypt(
        { name: "AES-GCM", iv: buf.slice(0, 12), additionalData: aad(header, i, last) as BufferSource },
        key,
        buf.slice(12) as BufferSource,
      );
      parts.push(pt);
    } catch {
      // Tampering, truncation (wrong last flag) or a chunk from another file all land here.
      throw new Error("Corrupted file");
    }
    onProgress?.((i + 1) / n);
  }
  return new Blob(parts, { type });
}

// ---- thumbnails ----
export async function makeThumbnail(file: Blob, maxSide = 480): Promise<Blob | null> {
  try {
    if (!file.type.startsWith("image/") || file.type === "image/svg+xml") return null;
    if (typeof createImageBitmap === "undefined") return null;
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
    const w = Math.max(1, Math.round(bmp.width * scale));
    const h = Math.max(1, Math.round(bmp.height * scale));
    let toBlob: (type: string, q: number) => Promise<Blob | null>;
    if (typeof OffscreenCanvas !== "undefined") {
      const c = new OffscreenCanvas(w, h);
      c.getContext("2d")!.drawImage(bmp, 0, 0, w, h);
      toBlob = (t, q) => c.convertToBlob({ type: t, quality: q });
    } else if (typeof document !== "undefined") {
      const c = document.createElement("canvas");
      c.width = w;
      c.height = h;
      c.getContext("2d")!.drawImage(bmp, 0, 0, w, h);
      toBlob = (t, q) => new Promise((res) => c.toBlob(res, t, q));
    } else return null;
    bmp.close?.();
    let out = await toBlob("image/webp", 0.8);
    if (!out || out.type !== "image/webp") out = await toBlob("image/jpeg", 0.8);
    return out;
  } catch {
    return null;
  }
}

// ---- trusted keys (IndexedDB) ----
const DB = "copy-that";
const STORE = "keys";

function openDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === "undefined") return Promise.resolve(null);
  return new Promise((resolve) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => resolve(null);
  });
}

async function withStore<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T | null> {
  const db = await openDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE, mode);
      const req = fn(tx.objectStore(STORE));
      tx.oncomplete = () => {
        db.close();
        resolve(req.result ?? null);
      };
      tx.onerror = tx.onabort = () => {
        db.close();
        resolve(null);
      };
    } catch {
      db.close();
      resolve(null);
    }
  });
}

/** A kept key is stored with the vault it opens (its wrappedKey), so a reset elsewhere voids it. */
export async function saveTrustedKey(userId: string, key: CryptoKey, vault: string): Promise<void> {
  await withStore("readwrite", (s) => s.put({ key, vault }, userId));
}
export async function loadTrustedKey(userId: string): Promise<{ key: CryptoKey; vault: string } | null> {
  const v = await withStore<unknown>("readonly", (s) => s.get(userId));
  if (v && typeof v === "object" && "key" in v && "vault" in v) return v as { key: CryptoKey; vault: string };
  return null;
}
export async function clearTrustedKey(userId: string): Promise<void> {
  await withStore("readwrite", (s) => s.delete(userId));
}
