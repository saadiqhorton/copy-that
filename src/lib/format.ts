export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1).replace(/\.0$/, "")} MB`;
  return `${(n / (1024 * 1024 * 1024)).toFixed(1)} GB`;
}

/** "23h left", "48m left" (rounded down; minutes in the last hour). */
export function timeLeft(expiresAt: number, now = Date.now()): string {
  const ms = Math.max(0, expiresAt - now);
  const h = Math.floor(ms / 3600_000);
  if (h >= 1) return `${h}h left`;
  return `${Math.max(1, Math.floor(ms / 60_000))}m left`;
}

const KIND_BY_EXT: Record<string, string> = {
  pdf: "PDF", doc: "Document", docx: "Document", txt: "Text file", md: "Text file", rtf: "Document",
  xls: "Spreadsheet", xlsx: "Spreadsheet", csv: "Spreadsheet", numbers: "Spreadsheet",
  ppt: "Slides", pptx: "Slides", key: "Slides",
  mp4: "Video", mov: "Video", webm: "Video", mkv: "Video", mp3: "Audio", wav: "Audio", m4a: "Audio", flac: "Audio",
  zip: "Archive", rar: "Archive", "7z": "Archive", gz: "Archive", tar: "Archive", dmg: "Disk image", iso: "Disk image",
  js: "Code", ts: "Code", json: "Code", py: "Code", html: "Code", css: "Code", sh: "Code",
};

export function extOf(name: string): string {
  const m = /\.([a-z0-9]{1,8})$/i.exec(name);
  return m ? m[1].toLowerCase() : "file";
}

export function typeLabel(name: string, mime: string): string {
  if (mime.startsWith("image/")) return "Image";
  return KIND_BY_EXT[extOf(name)] ?? (mime.startsWith("video/") ? "Video" : mime.startsWith("audio/") ? "Audio" : "File");
}

export function errorMessage(e: unknown): string {
  const data = (e as { data?: unknown })?.data;
  if (typeof data === "string") return data;
  const msg = (e as { message?: string })?.message;
  return msg && msg.length < 200 ? msg : "Something went wrong. Try again.";
}
