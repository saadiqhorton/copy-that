import { useEffect, useRef, useState } from "react";
import type { FunctionReturnType } from "convex/server";
import type { api } from "../../convex/_generated/api";
import { decryptBlob, decryptJSON, decryptString, idAad } from "../crypto";

export type ServerItem = FunctionReturnType<typeof api.items.list>[number];
export type ItemMeta = { name: string; mime: string; size: number; lines?: number; tid?: string; fid?: string; thid?: string };
export type ClipItem = ServerItem & { m: ItemMeta; plain?: string; thumbSrc?: string };

/** Decrypts metadata, text and thumbnails as items arrive. Results are cached per item. */
export function useDecryptedItems(key: CryptoKey, items: ServerItem[] | undefined): ClipItem[] | undefined {
  const cache = useRef(new Map<string, { m: ItemMeta; plain?: string; thumbSrc?: string }>());
  const pending = useRef(new Set<string>());
  const [, bump] = useState(0);

  useEffect(() => {
    if (!items) return;
    const live = new Set(items.map((i) => i._id as string));
    for (const [id, v] of cache.current) {
      if (!live.has(id)) {
        if (v.thumbSrc) URL.revokeObjectURL(v.thumbSrc);
        cache.current.delete(id);
      }
    }
    for (const item of items) {
      const id = item._id as string;
      if (cache.current.has(id) || pending.current.has(id)) continue;
      pending.current.add(id);
      (async () => {
        try {
          const m = await decryptJSON<ItemMeta>(key, item.meta);
          if (item.text && !m.tid) throw new Error("Corrupted item");
          if (item.thumbUrl && !m.thid) throw new Error("Corrupted item");
          const plain = item.text ? await decryptString(key, item.text, idAad(m.tid!)) : undefined;
          cache.current.set(id, { m, plain });
          bump((n) => n + 1);
          if (item.thumbUrl) {
            const res = await fetch(item.thumbUrl);
            const blob = await decryptBlob(key, await res.blob(), "image/webp", undefined, m.thid);
            const entry = cache.current.get(id);
            if (entry) { entry.thumbSrc = URL.createObjectURL(blob); bump((n) => n + 1); }
          }
        } catch {
          cache.current.set(id, { m: { name: "Couldn't decrypt", mime: "", size: 0 } });
          bump((n) => n + 1);
        } finally {
          pending.current.delete(id);
        }
      })();
    }
  }, [items, key]);

  useEffect(() => () => {
    for (const v of cache.current.values()) if (v.thumbSrc) URL.revokeObjectURL(v.thumbSrc);
  }, []);

  if (!items) return undefined;
  return items.flatMap((i) => {
    const d = cache.current.get(i._id as string);
    return d ? [{ ...i, ...d }] : [];
  });
}

/** Downloads and decrypts an item's file body. */
export async function fetchPlainBlob(key: CryptoKey, item: ClipItem, onProgress?: (f: number) => void): Promise<Blob> {
  if (!item.blobUrl) throw new Error("This item has no file.");
  if (!item.m.fid) throw new Error("This item is corrupted.");
  const res = await fetch(item.blobUrl);
  if (!res.ok) throw new Error("Couldn't download it. Try again.");
  return decryptBlob(key, await res.blob(), item.m.mime || "application/octet-stream", onProgress, item.m.fid);
}

/** Uploads already-encrypted bytes to a Convex upload URL, with progress. */
export function uploadEncrypted(url: string, body: Blob, onProgress?: (f: number) => void): Promise<string> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", url);
    xhr.setRequestHeader("Content-Type", "application/octet-stream");
    xhr.upload.onprogress = (e) => { if (e.lengthComputable) onProgress?.(e.loaded / e.total); };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        try { resolve(JSON.parse(xhr.responseText).storageId); } catch { reject(new Error("Upload failed.")); }
      } else reject(new Error(`Upload failed (${xhr.status}).`));
    };
    xhr.onerror = () => reject(new Error("Upload failed. Check your connection."));
    xhr.send(body);
  });
}

export function useNow(intervalMs = 30_000) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), intervalMs);
    return () => window.clearInterval(t);
  }, [intervalMs]);
  return now;
}
