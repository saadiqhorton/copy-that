import { describe, expect, it } from "vitest";
import {
  WrongPassphraseError, createVault, unlockVault, encryptString, decryptString, encryptJSON, decryptJSON,
  encryptBlob, decryptBlob, blobFileId, toB64, fromB64,
} from "./index";

const kdf = { m: 1024, t: 1, p: 1 };
const MiB = 1024 * 1024;
const bytes = (n: number) => {
  const a = new Uint8Array(n);
  for (let i = 0; i < n; i++) a[i] = (i * 31 + (i >> 8)) & 255;
  return a;
};
const bufOf = async (b: Blob) => new Uint8Array(await b.arrayBuffer());

describe("vault", () => {
  it("roundtrips and rejects wrong passphrase", async () => {
    const { record, key } = await createVault("correct horse", kdf);
    const ct = await encryptString(key, "hello");
    const k2 = await unlockVault("correct horse", record);
    expect(await decryptString(k2, ct)).toBe("hello");
    await expect(unlockVault("nope", record)).rejects.toBeInstanceOf(WrongPassphraseError);
  });
  it("returns non-extractable keys", async () => {
    const { record, key } = await createVault("pw", kdf);
    expect(key.extractable).toBe(false);
    expect((await unlockVault("pw", record)).extractable).toBe(false);
    await expect(crypto.subtle.exportKey("raw", key)).rejects.toThrow();
  });
  it("rejects KDF settings above the supported resource limit", async () => {
    const { record } = await createVault("pw", kdf);
    const unbounded = { ...record, kdf: { ...record.kdf, m: Number.MAX_SAFE_INTEGER } };
    await expect(unlockVault("pw", unbounded)).rejects.toThrow("unsupported encryption settings");
  });
});

describe("strings/json", () => {
  it("roundtrips", async () => {
    const { key } = await createVault("pw", kdf);
    expect(await decryptString(key, await encryptString(key, "héllo ✓"))).toBe("héllo ✓");
    const v = { a: 1, b: [true, null, "x"] };
    expect(await decryptJSON(key, await encryptJSON(key, v))).toEqual(v);
  });
});

describe("blobs", { timeout: 30_000 }, () => {
  it.each([0, 1, 4 * MiB, 4 * MiB + 1, 9 * MiB])("roundtrips %i bytes", async (n) => {
    const { key } = await createVault("pw", kdf);
    const src = bytes(n);
    const progress: number[] = [];
    const encd = await encryptBlob(key, new Blob([src]), (f) => progress.push(f));
    expect(progress.at(-1)).toBe(1);
    const out = await decryptBlob(key, encd, "text/plain");
    expect(out.type).toBe("text/plain");
    expect(await bufOf(out)).toEqual(src);
  });
  it("detects tampering and dropped chunks", async () => {
    const { key } = await createVault("pw", kdf);
    const encd = await bufOf(await encryptBlob(key, new Blob([bytes(9 * MiB)])));
    const bad = encd.slice();
    bad[5000] ^= 1;
    await expect(decryptBlob(key, new Blob([bad]))).rejects.toThrow();
    const stride = 12 + 4 * MiB + 16;
    const head = encd.length - 9 * MiB - 3 * 28;
    const dropped = encd.slice(0, head + 2 * stride); // last chunk removed
    await expect(decryptBlob(key, new Blob([dropped]))).rejects.toThrow("Corrupted file");
  });
  it("rejects chunks spliced in from another file", async () => {
    const { key } = await createVault("pw", kdf);
    const n = 4 * MiB + 1;
    const a = await bufOf(await encryptBlob(key, new Blob([bytes(n)])));
    const b = await bufOf(await encryptBlob(key, new Blob([bytes(n).map((x) => x ^ 0xff)])));
    const head = a.length - n - 2 * 28;
    const stride = 12 + 4 * MiB + 16;
    // A's header and first chunk, B's final chunk: same key, same positions.
    const mixed = new Uint8Array(a.length);
    mixed.set(a.subarray(0, head + stride));
    mixed.set(b.subarray(head + stride), head + stride);
    await expect(decryptBlob(key, new Blob([mixed]))).rejects.toThrow("Corrupted file");
  });
});

describe("base64", () => {
  it("roundtrips 1 MB", () => {
    const b = bytes(1_000_000);
    expect(fromB64(toB64(b))).toEqual(b);
  });
});

describe("item binding", () => {
  it("blobFileId matches and decryptBlob rejects a mismatched expectId", async () => {
    const { key } = await createVault("pw", kdf);
    const a = await encryptBlob(key, new Blob([bytes(100)]));
    const b = await encryptBlob(key, new Blob([bytes(100)]));
    const ida = await blobFileId(a);
    expect(ida).toMatch(/^[0-9a-f]{32}$/);
    expect(await blobFileId(b)).not.toBe(ida);
    expect(await bufOf(await decryptBlob(key, a, undefined, undefined, ida))).toEqual(bytes(100));
    await expect(decryptBlob(key, a, undefined, undefined, await blobFileId(b))).rejects.toThrow("Corrupted file");
    await expect(blobFileId(new Blob([bytes(40)]))).rejects.toThrow("Corrupted file");
  });
  it("decryptString rejects the wrong AAD", async () => {
    const { key } = await createVault("pw", kdf);
    const ct = await encryptString(key, "hi", new TextEncoder().encode("id1"));
    expect(await decryptString(key, ct, new TextEncoder().encode("id1"))).toBe("hi");
    await expect(decryptString(key, ct, new TextEncoder().encode("id2"))).rejects.toThrow();
    await expect(decryptString(key, ct)).rejects.toThrow();
  });
});
