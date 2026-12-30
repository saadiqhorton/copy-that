import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "../../convex/_generated/api";
import { blobFileId, encryptBlob, encryptJSON, encryptString, idAad, makeThumbnail, randomId } from "../crypto";
import { errorMessage, extOf, formatBytes, isTextFile, readText, timeLeft, typeLabel } from "../lib/format";
import type { Theme } from "../lib/theme";
import {
  AppHeader, Button, CommandPalette, EmptyState, IconButton, ItemCard, Overlay, QuickLook,
  SegmentedControl, Toast, shortcut, type ItemKind, type PaletteRowProps,
} from "../ui/components";
import { fetchPlainBlob, uploadEncrypted, useDecryptedItems, useNow, type ClipItem, type ItemMeta } from "./useItems";

type Filter = "all" | "images" | "files" | "text";
type Pending = { id: string; name: string; kind: ItemKind; ext: string; progress: number };

const HOUR = 3600_000;

export function Clipboard({ cryptoKey: key, theme, onToggleTheme, onLock }: {
  cryptoKey: CryptoKey;
  theme: Theme;
  onToggleTheme: () => void;
  onLock: () => void;
}) {
  const raw = useQuery(api.items.list);
  const usage = useQuery(api.items.usage);
  const items = useDecryptedItems(key, raw);
  const createUploadTicket = useMutation(api.items.createUploadTicket);
  const createItem = useMutation(api.items.create);
  const create = async (args: Parameters<typeof createItem>[0]) => {
    const res = await createItem(args);
    if ("error" in res) throw new Error(res.error);
    return res.id;
  };
  const remove = useMutation(api.items.remove);
  const now = useNow();

  const [filter, setFilter] = useState<Filter>("all");
  const [pending, setPending] = useState<Pending[]>([]);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [previewId, setPreviewId] = useState<string | null>(null);
  const [composeOpen, setComposeOpen] = useState(false);
  const [toast, setToast] = useState<{ text: string; icon?: "check" | "upload" | "trash" | "close" } | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const toastTimer = useRef<number>();

  const say = useCallback((text: string, icon?: "check" | "upload" | "trash" | "close") => {
    setToast({ text, icon });
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 2200);
  }, []);

  // ---------- adding items ----------
  const addText = useCallback(async (text: string, secret = false) => {
    if (!text.trim()) return;
    try {
      const meta: ItemMeta = { name: secret ? "Secret text" : "Text", mime: "text/plain", size: new TextEncoder().encode(text).length, lines: text.split("\n").length, tid: randomId() };
      await create({ kind: secret ? "secret" : "text", meta: await encryptJSON(key, meta), text: await encryptString(key, text, idAad(meta.tid!)) });
      say(secret ? "Secret saved" : "Text saved", "check");
    } catch (e) {
      say(errorMessage(e), "close");
    }
  }, [create, key, say]);

  const addFile = useCallback(async (file: File) => {
    const id = crypto.randomUUID();
    const name = file.name || (file.type.startsWith("image/") ? "Pasted image.png" : "Pasted file");
    const kind: ItemKind = file.type.startsWith("image/") ? "image" : "file";
    const max = usage?.maxFileBytes ?? 0;
    if (max > 0 && file.size > max) return say(`Files can be up to ${formatBytes(max)} here.`, "close");
    setPending((p) => [{ id, name, kind, ext: extOf(name), progress: 0 }, ...p]);
    const setProgress = (f: number) => setPending((p) => p.map((x) => (x.id === id ? { ...x, progress: f } : x)));
    try {
      const thumbPlain = kind === "image" ? await makeThumbnail(file) : null;
      const body = await encryptBlob(key, file, (f) => setProgress(f * 0.3));
      const blobTicket = await createUploadTicket({ token: randomId(), size: body.size });
      await uploadEncrypted(blobTicket, body, (f) => setProgress(0.3 + f * 0.65));
      const fid = await blobFileId(body);
      let thumbTicket: string | undefined;
      let thid: string | undefined;
      if (thumbPlain) {
        const tBody = await encryptBlob(key, thumbPlain);
        thid = await blobFileId(tBody);
        thumbTicket = await createUploadTicket({ token: randomId(), size: tBody.size });
        await uploadEncrypted(thumbTicket, tBody);
      }
      const meta: ItemMeta = { name, mime: file.type || "application/octet-stream", size: file.size, fid, thid };
      await create({ kind, meta: await encryptJSON(key, meta), blobTicket, thumbTicket });
      say("Encrypted and uploaded", "upload");
    } catch (e) {
      say(errorMessage(e), "close");
    } finally {
      setPending((p) => p.filter((x) => x.id !== id));
    }
  }, [create, createUploadTicket, key, say, usage?.maxFileBytes]);

  // Paste anywhere (outside text fields), and drop files anywhere.
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
      const files = Array.from(e.clipboardData?.files ?? []);
      if (files.length) { e.preventDefault(); files.forEach(addFile); return; }
      const text = e.clipboardData?.getData("text/plain");
      if (text) { e.preventDefault(); addText(text); }
    };
    const onDragOver = (e: DragEvent) => { if (e.dataTransfer?.types.includes("Files")) e.preventDefault(); };
    const onDrop = (e: DragEvent) => {
      const files = Array.from(e.dataTransfer?.files ?? []);
      if (files.length) { e.preventDefault(); files.forEach(addFile); }
    };
    document.addEventListener("paste", onPaste);
    window.addEventListener("dragover", onDragOver);
    window.addEventListener("drop", onDrop);
    return () => {
      document.removeEventListener("paste", onPaste);
      window.removeEventListener("dragover", onDragOver);
      window.removeEventListener("drop", onDrop);
    };
  }, [addFile, addText]);

  // ⌘K / Ctrl K opens search from anywhere.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setPaletteOpen((o) => !o); }
      if (e.key === "Escape") { setPaletteOpen(false); setPreviewId(null); setComposeOpen(false); }
      // Space closes an open preview. It leaves the search and compose panels, text fields and every
      // button in the preview (Copy, Reveal, Download, Delete) alone, so those keep working from the keyboard.
      if (e.key === " " && previewId && !paletteOpen && !composeOpen && !e.metaKey && !e.ctrlKey && !e.altKey && !e.shiftKey) {
        const t = e.target as HTMLElement | null;
        if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable || t.closest(".preview-wrap button"))) return;
        e.preventDefault();
        setPreviewId(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [previewId, paletteOpen, composeOpen]);

  // ---------- using items ----------
  const copyItem = useCallback(async (item: ClipItem) => {
    try {
      if (item.kind === "text" || item.kind === "secret") {
        await navigator.clipboard.writeText(item.plain ?? "");
        return say("Copied to clipboard", "check");
      }
      if (item.kind === "file" && isTextFile(item.m.name)) {
        await writeTextWhenReady(fetchPlainBlob(key, item).then(readText));
        return say("Copied to clipboard", "check");
      }
      const blob = await fetchPlainBlob(key, item);
      if (item.kind === "image" && "ClipboardItem" in window) {
        try {
          const png = blob.type === "image/png" ? blob : await toPng(blob);
          await navigator.clipboard.write([new ClipboardItem({ "image/png": png })]);
          return say("Copied to clipboard", "check");
        } catch { /* fall back to a download */ }
      }
      download(blob, item.m.name);
      say("Downloaded", "check");
    } catch (e) {
      say(errorMessage(e), "close");
    }
  }, [key, say]);

  const downloadItem = useCallback(async (item: ClipItem) => {
    try {
      const blob = await fetchPlainBlob(key, item);
      download(blob, item.m.name);
      say("Downloaded", "check");
    } catch (e) {
      say(errorMessage(e), "close");
    }
  }, [key, say]);

  const deleteItem = useCallback(async (item: ClipItem) => {
    try {
      await remove({ id: item._id });
      if (previewId === item._id) setPreviewId(null);
      say("Deleted", "trash");
    } catch (e) {
      say(errorMessage(e), "close");
    }
  }, [previewId, remove, say]);

  // ---------- view ----------
  const visible = useMemo(() => (items ?? []).filter((i) =>
    filter === "all" ? true
      : filter === "images" ? i.kind === "image"
        : filter === "files" ? i.kind === "file"
          : i.kind === "text" || i.kind === "secret"), [items, filter]);

  const metaLine = (i: ClipItem, revealed = false) => {
    const left = timeLeft(i.expiresAt, now);
    if (i.kind === "text" || (i.kind === "secret" && revealed)) return `${i.m.lines ?? 1} line${(i.m.lines ?? 1) === 1 ? "" : "s"} · ${left}`;
    if (i.kind === "secret") return `Hidden · ${left}`;
    return `${typeLabel(i.m.name, i.m.mime)} · ${formatBytes(i.m.size)} · ${left}`;
  };

  const preview = items?.find((i) => i._id === previewId) ?? null;
  const platformHint = `Press ${shortcut("V")} anywhere to paste`;
  const loading = items === undefined;
  const empty = !loading && items.length === 0 && pending.length === 0;
  // Items exist, but the chosen filter matches none of them.
  const filterEmpty = !empty && !loading && visible.length === 0 && pending.length === 0;
  const filterEmptyText: Record<Exclude<Filter, "all">, string> = {
    images: "No images here yet.",
    files: "No files here yet.",
    text: "No text here yet.",
  };

  return (
    <div className="ct-root app">
      <div className="app-inner">
        <AppHeader theme={theme} onToggleTheme={onToggleTheme} onSearch={() => setPaletteOpen(true)} onLock={onLock} />
        <div className="app-toolbar">
          <h1 className="app-title">Clipboard</h1>
          <SegmentedControl
            label="Show"
            value={filter}
            onChange={(v) => setFilter(v as Filter)}
            options={[{ value: "all", label: "All" }, { value: "images", label: "Images" }, { value: "files", label: "Files" }, { value: "text", label: "Text" }]}
          />
          <div className="ct-spacer" />
          <span className="app-hint">{platformHint}</span>
          <Button size="sm" icon="upload" onClick={() => fileInput.current?.click()}>Upload</Button>
          <Button size="sm" variant="primary" icon="plus" onClick={() => setComposeOpen(true)}>New text</Button>
        </div>

        {empty ? (
          <EmptyState>
            <Button icon="upload" onClick={() => fileInput.current?.click()}>Upload file</Button>
            <Button variant="primary" icon="plus" onClick={() => setComposeOpen(true)}>New text</Button>
          </EmptyState>
        ) : filterEmpty && filter !== "all" ? (
          <p className="app-filter-empty">{filterEmptyText[filter]}</p>
        ) : (
          <div className="ct-grid" aria-busy={loading}>
            {pending.map((p) => (
              <ItemCard key={p.id} kind={p.kind === "image" ? "file" : p.kind} ext={p.ext} name={p.name} meta={`Encrypting and uploading · ${Math.round(p.progress * 100)}%`} progress={p.progress} />
            ))}
            {visible.map((i) => (
              <ItemCard
                key={i._id}
                kind={i.kind === "image" && !i.thumbSrc ? "file" : i.kind}
                src={i.thumbSrc}
                ext={extOf(i.m.name)}
                text={i.kind === "text" ? i.plain : undefined}
                name={i.kind === "text" ? "Text" : i.m.name}
                meta={metaLine(i)}
                expiringSoon={i.expiresAt - now < HOUR}
                onOpen={() => setPreviewId(i._id)}
                onCopy={() => copyItem(i)}
                onDelete={() => deleteItem(i)}
              />
            ))}
          </div>
        )}
        {usage && usage.maxLiveBytes > 0 && (
          <p className="app-usage">{formatBytes(usage.usedBytes)} of {formatBytes(usage.maxLiveBytes)} used</p>
        )}
      </div>

      <input
        ref={fileInput}
        type="file"
        multiple
        hidden
        onChange={(e) => { Array.from(e.target.files ?? []).forEach(addFile); e.target.value = ""; }}
      />

      {paletteOpen && (
        <Overlay align="top" onDismiss={() => setPaletteOpen(false)}>
          <CommandPalette
            animate
            query={query}
            onQueryChange={setQuery}
            onClose={() => setPaletteOpen(false)}
            emptyText={query ? "Nothing matches that." : "Your clipboard is empty."}
            keys={[["↑↓", "Move"], ["Esc", "Close"]]}
            onSelect={(row) => { setPaletteOpen(false); setPreviewId(row.id ?? null); }}
            groups={paletteGroups(items ?? [], query, now, metaLine)}
          />
        </Overlay>
      )}

      {preview && (
        <Preview
          key={preview._id}
          item={preview}
          cryptoKey={key}
          meta={(revealed) => metaLine(preview, revealed)}
          onClose={() => setPreviewId(null)}
          onCopy={() => copyItem(preview)}
          onDownload={() => downloadItem(preview)}
          onDelete={() => deleteItem(preview)}
        />
      )}

      {composeOpen && <Compose onClose={() => setComposeOpen(false)} onSave={(t, s) => { setComposeOpen(false); addText(t, s); }} />}

      {toast && (
        <div className="app-toast" aria-live="polite">
          <Toast icon={toast.icon}>{toast.text}</Toast>
        </div>
      )}
    </div>
  );
}

function paletteGroups(items: ClipItem[], query: string, now: number, metaLine: (i: ClipItem) => string) {
  const q = query.trim().toLowerCase();
  const rows = items
    .filter((i) => !q || i.m.name.toLowerCase().includes(q) || (i.kind === "text" && (i.plain ?? "").toLowerCase().includes(q)))
    .map((i): PaletteRowProps & { createdAt: number } => ({
      id: i._id,
      kind: i.kind,
      src: i.thumbSrc,
      ext: extOf(i.m.name),
      title: i.kind === "text" ? (i.plain ?? "").split("\n")[0].slice(0, 120) : i.m.name,
      meta: metaLine(i),
      action: i.kind === "file" ? "Open" : "Open",
      createdAt: i.createdAt,
    }));
  const recent = rows.filter((r) => now - r.createdAt < HOUR);
  const earlier = rows.filter((r) => now - r.createdAt >= HOUR);
  return [
    ...(recent.length ? [{ label: "Last hour", items: recent }] : []),
    ...(earlier.length ? [{ label: "Earlier today", items: earlier }] : []),
  ];
}

function Preview({ item, cryptoKey, meta, onClose, onCopy, onDownload, onDelete }: {
  item: ClipItem; cryptoKey: CryptoKey; meta: (revealed: boolean) => string;
  onClose: () => void; onCopy: () => void; onDownload: () => void; onDelete: () => void;
}) {
  const [src, setSrc] = useState<string>();
  const [revealed, setRevealed] = useState(item.kind !== "secret");
  const wrapRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap) return;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const sheet = wrap.querySelector<HTMLElement>(".ct-sheet");
    (wrap.querySelector<HTMLElement>(".ct-sheet-body-text") ?? sheet)?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Tab") return;
      const controls = wrap.querySelectorAll<HTMLElement>('button:not(:disabled), [tabindex="0"]');
      const first = controls[0];
      const last = controls[controls.length - 1];
      if (event.shiftKey && (event.target === first || event.target === sheet)) {
        event.preventDefault();
        last?.focus();
      } else if (!event.shiftKey && event.target === last) {
        event.preventDefault();
        first?.focus();
      }
    };
    wrap.addEventListener("keydown", onKeyDown);
    return () => {
      wrap.removeEventListener("keydown", onKeyDown);
      if (previous?.isConnected && previous !== document.body && previous !== document.documentElement) previous.focus();
      else document.querySelector<HTMLElement>(".ct-trigger")?.focus();
    };
  }, [item.kind]);
  useEffect(() => {
    if (item.kind !== "image") return;
    let url: string | undefined;
    fetchPlainBlob(cryptoKey, item).then((b) => { url = URL.createObjectURL(b); setSrc(url); }).catch(() => setSrc(item.thumbSrc));
    return () => { if (url) URL.revokeObjectURL(url); };
  }, [item, cryptoKey]);

  const isText = item.kind === "text" || item.kind === "secret";
  const textFile = item.kind === "file" && isTextFile(item.m.name);
  return (
    <Overlay align="center" onDismiss={onClose}>
      <div className="preview-wrap" ref={wrapRef}>
        <QuickLook
          animate
          kind={item.kind === "secret" ? "text" : item.kind}
          name={item.kind === "text" ? "Text" : item.m.name}
          meta={meta(revealed)}
          src={src ?? item.thumbSrc}
          ext={extOf(item.m.name)}
          text={isText ? (revealed ? item.plain : "•••••••• Hidden. Choose Reveal to show it.") : undefined}
          action={isText ? "Copy text" : item.kind === "image" ? "Copy image" : "Download"}
          onAction={textFile ? onDownload : onCopy}
          extra={textFile ? { label: "Copy text", icon: "copy", onClick: onCopy } : undefined}
          onClose={onClose}
        />
        <div className="preview-actions">
          {item.kind === "secret" && (
            <Button size="sm" variant="ghost" icon="eyeOff" onClick={() => setRevealed((r) => !r)}>{revealed ? "Hide" : "Reveal"}</Button>
          )}
          {item.kind === "image" && (
            <Button size="sm" variant="ghost" icon="download" onClick={onDownload}>Download</Button>
          )}
          <div className="ct-spacer" />
          <Button size="sm" variant="danger" icon="trash" onClick={onDelete}>Delete</Button>
        </div>
      </div>
    </Overlay>
  );
}

function Compose({ onClose, onSave }: { onClose: () => void; onSave: (text: string, secret: boolean) => void }) {
  const [text, setText] = useState("");
  const [secret, setSecret] = useState(false);
  return (
    <Overlay align="center" onDismiss={onClose}>
      <form className="compose ct-enter" onSubmit={(e) => { e.preventDefault(); onSave(text, secret); }}>
        <div className="compose-head">
          <strong>New text</strong>
          <IconButton icon="close" label="Close" size="sm" onClick={onClose} type="button" />
        </div>
        <textarea autoFocus value={text} onChange={(e) => setText(e.target.value)} placeholder="Type or paste text" rows={8}
          onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); onSave(text, secret); } }} />
        <div className="compose-foot">
          <label className="auth-check">
            <input type="checkbox" checked={secret} onChange={(e) => setSecret(e.target.checked)} />
            <span>Hide until revealed<small>For passwords and codes.</small></span>
          </label>
          <div className="ct-spacer" />
          <Button variant="primary" type="submit" disabled={!text.trim()}>Save</Button>
        </div>
      </form>
    </Overlay>
  );
}

/**
 * Copies text that is still being fetched. The clipboard is claimed right away, while the click
 * still counts as a user gesture: Safari refuses a write that starts after a download.
 */
async function writeTextWhenReady(text: Promise<string>): Promise<void> {
  if (!("ClipboardItem" in window)) return navigator.clipboard.writeText(await text);
  const data = text.then((t) => new Blob([t], { type: "text/plain" }));
  try {
    await navigator.clipboard.write([new ClipboardItem({ "text/plain": data })]);
  } catch (e) {
    await data; // if the file was the problem, report that and not the clipboard's error
    throw e;
  }
}

function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

async function toPng(blob: Blob): Promise<Blob> {
  const bmp = await createImageBitmap(blob);
  const canvas = document.createElement("canvas");
  canvas.width = bmp.width;
  canvas.height = bmp.height;
  canvas.getContext("2d")!.drawImage(bmp, 0, 0);
  return new Promise((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error("Couldn't copy that image."))), "image/png"));
}
