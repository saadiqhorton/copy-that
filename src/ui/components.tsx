import {
  Fragment,
  useEffect,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type ChangeEvent,
  type CSSProperties,
  type InputHTMLAttributes,
  type KeyboardEvent,
  type MouseEvent,
  type ReactElement,
  type ReactNode,
} from "react";

/* ---------- Types (from index.d.ts) ---------- */

export type IconName =
  | "clipboard"
  | "search"
  | "lock"
  | "moon"
  | "sun"
  | "close"
  | "copy"
  | "download"
  | "upload"
  | "check"
  | "eyeOff"
  | "trash"
  | "clock"
  | "plus"
  | "google";
export type ItemKind = "image" | "file" | "text" | "secret";
export type Platform = "mac" | "other";

export interface LogoProps {
  /** Tile size in px; omit for the 30px header lockup. */
  size?: number;
  /** Show the "Copy That" wordmark. Default true. */
  showName?: boolean;
}
export interface IconProps {
  name: IconName;
  /** px, default 16 */
  size?: number;
  /** default 2 */
  strokeWidth?: number;
  className?: string;
}
export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: "primary" | "secondary" | "soft" | "ghost" | "danger";
  size?: "sm" | "md" | "lg";
  icon?: IconName;
  block?: boolean;
}
export interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  icon: IconName;
  /** Required accessible name and tooltip. */
  label: string;
  size?: "sm" | "md";
}
export interface KeycapProps {
  children: ReactNode;
}
export interface EncryptedPillProps {
  /** Default "Encrypted". */
  label?: string;
}
export interface SearchTriggerProps {
  placeholder?: string;
  /** Default: detected. */
  platform?: Platform;
  /** false hides the keycap (touch). */
  shortcut?: boolean;
  onClick?: () => void;
}
export interface SegmentedControlProps {
  options: Array<string | { value: string; label: string }>;
  value?: string;
  onChange?: (value: string) => void;
  label?: string;
}
export interface FileIconProps {
  /** File extension, e.g. "pdf"; picks the band colour. */
  ext: string;
  size?: "sm" | "md" | "lg";
}
export interface ItemCardProps {
  kind: ItemKind;
  name: string;
  meta: string;
  src?: string;
  imageHeight?: number;
  ext?: string;
  text?: string;
  expiringSoon?: boolean;
  /** 0–1 upload progress. */
  progress?: number;
  onOpen?: () => void;
  /** Enter on the focused card. */
  onCopy?: () => void;
  /** Delete or Backspace on the focused card. */
  onDelete?: () => void;
}
export interface PaletteRowProps {
  /** React key in CommandPalette; falls back to title. */
  id?: string;
  platform?: Platform;
  kind: ItemKind;
  title: string;
  meta: string;
  src?: string;
  ext?: string;
  selected?: boolean;
  action?: string;
  onClick?: () => void;
  onMouseEnter?: () => void;
  /** Alias of onClick, as used by CommandPalette. */
  onSelect?: () => void;
  /** Alias of onMouseEnter, as used by CommandPalette. */
  onHover?: () => void;
}
export interface CommandPaletteProps {
  platform?: Platform;
  groups: Array<{ label: string; items: PaletteRowProps[] }>;
  keys?: Array<[string, string]>;
  onClose?: () => void;
  onSelect?: (item: PaletteRowProps) => void;
  maxHeight?: number;
  animate?: boolean;
  /** Input placeholder. */
  placeholder?: string;
  /** Controlled search text. Omit for an uncontrolled input. */
  query?: string;
  onQueryChange?: (q: string) => void;
  /** Shown in the body when no group has items. */
  emptyText?: string;
}
export interface QuickLookProps {
  kind: ItemKind;
  name: string;
  meta: string;
  src?: string;
  ext?: string;
  text?: string;
  action?: string;
  onAction?: () => void;
  /** A second button, shown before the main one. */
  extra?: { label: string; icon: IconName; onClick: () => void };
  onClose?: () => void;
  animate?: boolean;
}
export interface OverlayProps {
  align?: "top" | "center";
  onDismiss?: () => void;
  children: ReactNode;
}
export interface ToastProps {
  icon?: IconName;
  children: ReactNode;
}
export interface TextFieldProps extends InputHTMLAttributes<HTMLInputElement> {
  label: string;
  hint?: string;
  error?: string;
}
export interface EmptyStateProps {
  platform?: Platform;
  icon?: IconName;
  title?: string;
  body?: string;
  children?: ReactNode;
}
export interface AppHeaderProps {
  platform?: Platform;
  /** Locks the clipboard: clears the key from memory and shows the unlock screen. */
  onLock?: () => void;
  theme?: "light" | "dark";
  onSearch?: () => void;
  onToggleTheme?: () => void;
}

/* ---------- Helpers ---------- */

function cx(...args: Array<string | false | null | undefined>): string {
  const out: string[] = [];
  for (let i = 0; i < args.length; i++) if (args[i]) out.push(args[i] as string);
  return out.join(" ");
}

function omit<T extends object, K extends keyof T>(obj: T, keys: readonly K[]): Omit<T, K> {
  const r: Record<string, unknown> = {};
  for (const k in obj) {
    if (Object.prototype.hasOwnProperty.call(obj, k) && (keys as readonly string[]).indexOf(k) < 0) {
      r[k] = obj[k];
    }
  }
  return r as Omit<T, K>;
}

/* ---------- Platform-aware shortcuts: Command on Apple devices, Ctrl everywhere else ---------- */

let forced: Platform | null = null;

function detectMac(): boolean {
  if (typeof navigator === "undefined") return false;
  const nav = navigator as Navigator & { userAgentData?: { platform?: string } };
  const plat = nav.userAgentData?.platform || navigator.platform || navigator.userAgent || "";
  return /mac|iphone|ipad|ipod/i.test(plat);
}

export function isMac(platform?: Platform): boolean {
  const pf = platform || forced;
  if (pf) return pf === "mac";
  return detectMac();
}

/* shortcut('K') gives the Command glyph + K on Apple devices and "Ctrl K" elsewhere. */
export function shortcut(key: string, platform?: Platform): string {
  return isMac(platform) ? "\u2318" + key : "Ctrl " + key;
}

/* setPlatform('mac' | 'other') forces one look for every component; null goes back to detecting. */
export function setPlatform(pf: Platform | null): void {
  forced = pf || null;
}

/* ---------- Icons: 24px grid, 2px stroke, round caps ---------- */

type PathShape =
  | string
  | { rect: [number, number, number, number, number] }
  | { circle: [number, number, number] };

const PATHS: Record<IconName, PathShape[] | null> = {
  clipboard: ["M16 5h2a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h2", { rect: [8, 3, 8, 4, 1] }],
  search: ["m20 20-3.5-3.5", { circle: [11, 11, 7] }],
  lock: ["M8 11V7a4 4 0 0 1 8 0v4", { rect: [5, 11, 14, 10, 2] }],
  moon: ["M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8Z"],
  sun: ["M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4", { circle: [12, 12, 4] }],
  close: ["M6 6l12 12M18 6 6 18"],
  copy: ["M5 15V5a2 2 0 0 1 2-2h10", { rect: [9, 9, 11, 11, 2] }],
  download: ["M12 4v12m0 0-4-4m4 4 4-4M4 20h16"],
  upload: ["M12 16V4m0 0-4 4m4-4 4 4M4 20h16"],
  check: ["M5 12.5 10 17 19 7"],
  eyeOff: ["M3 3l18 18M10.6 5.1A10 10 0 0 1 22 12a17 17 0 0 1-3 3.9M6.1 6.1A17 17 0 0 0 2 12s3.6 7 10 7a9.7 9.7 0 0 0 5.4-1.6"],
  trash: ["M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"],
  clock: ["M12 7v5l3 2", { circle: [12, 12, 9] }],
  plus: ["M12 5v14M5 12h14"],
  google: null,
};

export function Icon(p: IconProps) {
  const size = p.size || 16;
  const name = p.name || "clipboard";
  const def = PATHS[name] || PATHS.clipboard!;
  const kids: ReactElement[] = [];
  if (name === "google") {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
        <path fill="#4285F4" d="M22.6 12.3c0-.8-.1-1.5-.2-2.2H12v4.2h6a5 5 0 0 1-2.2 3.3v2.7h3.5c2-1.9 3.3-4.7 3.3-8Z" />
        <path fill="#34A853" d="M12 23c3 0 5.5-1 7.3-2.7l-3.5-2.7c-1 .7-2.3 1.1-3.8 1.1a6.6 6.6 0 0 1-6.2-4.6H2.2v2.8A11 11 0 0 0 12 23Z" />
        <path fill="#FBBC05" d="M5.8 14.1a6.6 6.6 0 0 1 0-4.2V7.1H2.2a11 11 0 0 0 0 9.8l3.6-2.8Z" />
        <path fill="#EA4335" d="M12 5.4c1.6 0 3.1.6 4.2 1.7l3.1-3.1A11 11 0 0 0 2.2 7.1l3.6 2.8A6.6 6.6 0 0 1 12 5.4Z" />
      </svg>
    );
  }
  def.forEach((d, i) => {
    if (typeof d === "string") kids.push(<path key={"p" + i} d={d} />);
    else if ("rect" in d)
      kids.push(<rect key={"r" + i} x={d.rect[0]} y={d.rect[1]} width={d.rect[2]} height={d.rect[3]} rx={d.rect[4]} />);
    else if ("circle" in d)
      kids.push(<circle key={"c" + i} cx={d.circle[0]} cy={d.circle[1]} r={d.circle[2]} />);
  });
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={p.strokeWidth || 2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={p.className}
    >
      {kids}
    </svg>
  );
}

export function Logo(p: LogoProps) {
  const showName = p.showName !== false;
  return (
    <span className="ct-logo">
      <span
        className="ct-logo-tile"
        style={p.size ? { width: p.size, height: p.size, borderRadius: Math.round(p.size * 0.3) } : undefined}
      >
        <Icon name="clipboard" size={p.size ? Math.round(p.size * 0.53) : 16} strokeWidth={2.2} />
      </span>
      {showName ? <span>Copy That</span> : null}
    </span>
  );
}

export function Button(p: ButtonProps) {
  const rest = omit(p, ["variant", "size", "icon", "block", "children", "className"]);
  return (
    <button
      type="button"
      {...rest}
      className={cx(
        "ct-btn",
        p.variant && p.variant !== "secondary" && "ct-btn-" + p.variant,
        p.size && p.size !== "md" && "ct-btn-" + p.size,
        p.block && "ct-btn-block",
        p.className,
      )}
    >
      {p.icon ? <Icon name={p.icon} size={p.size === "sm" ? 14 : 16} /> : null}
      {p.children}
    </button>
  );
}

export function IconButton(p: IconButtonProps) {
  const rest = omit(p, ["icon", "label", "size", "className"]);
  return (
    <button
      type="button"
      aria-label={p.label}
      title={p.label}
      {...rest}
      className={cx("ct-iconbtn", p.size === "sm" && "ct-iconbtn-sm", p.className)}
    >
      <Icon name={p.icon} size={p.size === "sm" ? 14 : 17} />
    </button>
  );
}

export function Keycap(p: KeycapProps) {
  return <kbd className="ct-key">{p.children}</kbd>;
}

export function EncryptedPill(p: EncryptedPillProps) {
  return (
    <span className="ct-pill">
      <Icon name="lock" size={13} strokeWidth={2.4} />
      {p.label || "Encrypted"}
    </span>
  );
}

export function SearchTrigger(p: SearchTriggerProps) {
  return (
    <button type="button" className="ct-trigger" onClick={p.onClick} aria-label={p.placeholder || "Search or paste"}>
      <Icon name="search" size={16} />
      <span className="ct-grow">{p.placeholder || "Search or paste"}</span>
      {p.shortcut === false ? null : <Keycap>{shortcut("K", p.platform)}</Keycap>}
    </button>
  );
}

type SegOption = string | { value: string; label: string };
const optValue = (o: SegOption): string => (typeof o === "string" ? o : o.value);
const optLabel = (o: SegOption): string => (typeof o === "string" ? o : o.label);

export function SegmentedControl(p: SegmentedControlProps) {
  const opts = p.options || [];
  const val = p.value;
  const set = useState<string | undefined>(val || (opts[0] ? optValue(opts[0]) : undefined));
  const current = val !== undefined ? val : set[0];
  return (
    <div className="ct-seg" role="group" aria-label={p.label || "Filter"}>
      {opts.map((o) => {
        const v = optValue(o);
        return (
          <button
            key={v}
            type="button"
            aria-pressed={v === current ? "true" : "false"}
            onClick={() => {
              set[1](v);
              if (p.onChange) p.onChange(v);
            }}
          >
            {optLabel(o)}
          </button>
        );
      })}
    </div>
  );
}

const EXT: Record<string, string> = {
  pdf: "pdf", doc: "doc", docx: "doc", txt: "doc", rtf: "doc", pages: "doc", md: "doc",
  xls: "sheet", xlsx: "sheet", csv: "sheet", numbers: "sheet",
  ppt: "slides", pptx: "slides", key: "slides",
  mov: "video", mp4: "video", webm: "video",
  mp3: "audio", wav: "audio", m4a: "audio",
  js: "code", ts: "code", json: "code", py: "code", html: "code",
  zip: "archive", rar: "archive", "7z": "archive", gz: "archive", dmg: "archive",
};
const SIZES: Record<"sm" | "md" | "lg", [number, number, number]> = {
  sm: [26, 7, 11],
  md: [84, 12, 22],
  lg: [200, 22, 40],
};

export function FileIcon(p: FileIconProps) {
  const ext = String(p.ext || "file").toLowerCase();
  const kind = EXT[ext] || "archive";
  const s = SIZES[p.size || "md"];
  return (
    <span className="ct-fileicon" style={{ width: s[0] }} role="img" aria-label={ext.toUpperCase() + " file"}>
      <span className="ct-doc" style={{ display: "block" }}>
        <span
          className="ct-doc-band"
          style={{ background: "var(--file-" + kind + ")", fontSize: s[1], lineHeight: s[2] + "px" }}
        >
          {ext.toUpperCase().slice(0, 4)}
        </span>
      </span>
    </span>
  );
}

// Accessible name for a card. Text cards add the first non-empty line of their
// text so each one is announced differently. Secret text never passes `text`,
// so its label stays "Preview Secret text".
function itemCardLabel(p: ItemCardProps, kind: ItemKind): string {
  const base = "Preview " + (p.name || "item");
  if (kind !== "text" || !p.text) return base;
  const line = p.text.split("\n").map((s) => s.trim()).find((s) => s.length > 0);
  if (!line) return base;
  const cut = line.length > 40 ? line.slice(0, 40).trimEnd() + "…" : line;
  return base + ": " + cut;
}

export function ItemCard(p: ItemCardProps) {
  const kind = p.kind || "file";
  let top: ReactNode = null;
  if (kind === "image") {
    top = (
      <img
        className="ct-card-img"
        src={p.src}
        alt=""
        style={p.imageHeight ? { height: p.imageHeight, objectFit: "cover" } : undefined}
      />
    );
  } else if (kind === "text") {
    top = <div className="ct-card-text">{p.text}</div>;
  } else if (kind === "secret") {
    top = (
      <div className="ct-card-secret">
        <div className="ct-card-bars">
          <i style={{ width: 52 }} />
          <i style={{ width: 34 }} />
          <i style={{ width: 60 }} />
          <i style={{ width: 40 }} />
        </div>
        <div className="ct-hint" style={{ fontSize: 13 }}>
          <Icon name="eyeOff" size={14} />
          Hidden until you reveal it
        </div>
      </div>
    );
  } else {
    top = (
      <div className="ct-card-file">
        <FileIcon ext={p.ext as string} />
      </div>
    );
  }

  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === "Enter" && p.onCopy) {
      e.preventDefault();
      p.onCopy();
    } else if ((e.key === "Delete" || e.key === "Backspace") && p.onDelete) {
      e.preventDefault();
      p.onDelete();
    }
    // Space and click fall through to the native button and call onOpen.
  };

  return (
    <button
      type="button"
      className="ct-card"
      onClick={p.onOpen}
      onKeyDown={onKeyDown}
      aria-label={itemCardLabel(p, kind)}
    >
      {top}
      {p.progress != null ? (
        <div className="ct-progress" style={{ marginTop: 12 }}>
          <i style={{ width: Math.round(p.progress * 100) + "%" }} />
        </div>
      ) : null}
      <div className="ct-card-foot">
        <div className="ct-name">{p.name}</div>
        <div className={cx("ct-meta", p.expiringSoon && "ct-meta-warn")}>{p.meta}</div>
      </div>
    </button>
  );
}

export function PaletteRow(p: PaletteRowProps) {
  const kind = p.kind || "file";
  let thumb: ReactNode;
  if (kind === "image") thumb = <img src={p.src} alt="" />;
  else if (kind === "text") thumb = ">_";
  else if (kind === "secret") thumb = <Icon name="lock" size={16} />;
  else thumb = <FileIcon ext={p.ext as string} size="sm" />;

  const titleStyle: CSSProperties = {
    display: "block",
    fontFamily: kind === "text" ? "var(--font-mono)" : undefined,
    fontSize: kind === "text" ? 14 : undefined,
  };

  return (
    <button
      type="button"
      className="ct-prow"
      aria-selected={p.selected ? "true" : "false"}
      onClick={p.onSelect ?? p.onClick}
      onMouseEnter={p.onHover ?? p.onMouseEnter}
    >
      <span className="ct-prow-thumb">{thumb}</span>
      <span className="ct-prow-body">
        <span className="ct-prow-title" style={titleStyle}>
          {p.title}
        </span>
        <span className="ct-prow-meta" style={{ display: "block" }}>
          {p.meta}
        </span>
      </span>
      {p.selected && p.action ? (
        <span className="ct-prow-action">
          {p.action}
          <Keycap>{isMac(p.platform) ? "↵" : "Enter"}</Keycap>
        </span>
      ) : null}
    </button>
  );
}

function defaultKeys(platform?: Platform): Array<[string, string]> {
  const mac = isMac(platform);
  return [
    ["↑↓", "Move"],
    [mac ? "↵" : "Enter", "Copy"],
    ["Space", "Preview"],
    [mac ? "⌫" : "Del", "Delete"],
  ];
}

export function CommandPalette(p: CommandPaletteProps) {
  const groups = p.groups || [];
  const flat: PaletteRowProps[] = [];
  groups.forEach((g) => {
    (g.items || []).forEach((it) => {
      flat.push(it);
    });
  });
  const [sel, setSel] = useState(0);
  // A new search starts on the first row again, so Enter always opens the row that is highlighted.
  useEffect(() => setSel(0), [p.query]);
  const bodyRef = useRef<HTMLDivElement>(null);
  // Keep the highlighted row in view while the arrow keys move through the list.
  useEffect(() => {
    const row = bodyRef.current?.querySelector<HTMLElement>('[aria-selected="true"]');
    row?.scrollIntoView({ block: "nearest" });
  }, [sel]);
  const controlled = p.query !== undefined;
  let idx = -1;

  return (
    <div
      className={cx("ct-palette", p.animate && "ct-enter")}
      role="dialog"
      aria-label="Search clipboard"
    >
      <div className="ct-palette-input">
        <Icon name="search" size={18} />
        <input
          autoFocus
          aria-label="Search clipboard"
          onKeyDown={(e: KeyboardEvent<HTMLInputElement>) => {
            // ArrowDown and ArrowUp move the highlight, wrapping at both ends.
            if ((e.key === "ArrowDown" || e.key === "ArrowUp") && !e.nativeEvent.isComposing && flat.length > 0) {
              e.preventDefault();
              const step = e.key === "ArrowDown" ? 1 : -1;
              const cur = Math.min(sel, flat.length - 1);
              setSel((cur + step + flat.length) % flat.length);
              return;
            }
            // Enter opens the highlighted row. The row shows an Enter keycap, so this must work.
            if (e.key === "Enter" && !e.nativeEvent.isComposing && e.nativeEvent.keyCode !== 229 && flat[sel] && p.onSelect) {
              e.preventDefault();
              p.onSelect(flat[sel]);
            }
          }}
          placeholder={p.placeholder || "Search, or press " + shortcut("V", p.platform) + " to paste"}
          {...(controlled
            ? {
                value: p.query,
                onChange: (e: ChangeEvent<HTMLInputElement>) => {
                  if (p.onQueryChange) p.onQueryChange(e.target.value);
                },
              }
            : { defaultValue: undefined })}
        />
        <button
          type="button"
          className="ct-key"
          style={{ cursor: "pointer", height: 26, padding: "0 8px", background: "var(--tile)", color: "var(--muted)" }}
          onClick={p.onClose}
          aria-label="Close search"
        >
          Esc
        </button>
      </div>
      <div ref={bodyRef} className="ct-palette-body" style={p.maxHeight ? { maxHeight: p.maxHeight } : undefined}>
        {groups.map((g) => (
          <Fragment key={g.label}>
            <div className="ct-palette-label">{g.label}</div>
            {(g.items || []).map((it) => {
              idx++;
              const my = idx;
              return (
                <PaletteRow
                  key={it.id || it.title}
                  platform={p.platform}
                  {...it}
                  selected={my === sel}
                  onHover={() => setSel(my)}
                  onSelect={() => {
                    if (p.onSelect) p.onSelect(flat[my]);
                  }}
                />
              );
            })}
          </Fragment>
        ))}
        {flat.length === 0 && p.emptyText ? <div className="ct-hint">{p.emptyText}</div> : null}
      </div>
      <div className="ct-palette-foot">
        {(p.keys || defaultKeys(p.platform)).map((k) => (
          <span key={k[1]} className="ct-hint">
            <Keycap>{k[0]}</Keycap>
            {k[1]}
          </span>
        ))}
      </div>
    </div>
  );
}

export function QuickLook(p: QuickLookProps) {
  const kind = p.kind || "file";
  let body: ReactNode;
  if (kind === "image") body = <img src={p.src} alt={p.name || ""} />;
  else if (kind === "text") body = <div className="ct-sheet-text">{p.text}</div>;
  else body = <FileIcon ext={p.ext as string} size="lg" />;

  return (
    <div className={cx("ct-sheet", p.animate && "ct-enter")} role="dialog" aria-label={"Preview " + (p.name || "")} tabIndex={-1}>
      <div className={cx("ct-sheet-head", p.extra && "ct-sheet-head-pair")}>
        <div className="ct-sheet-title">
          <div className="ct-name" style={{ fontSize: 15 }}>
            {p.name}
          </div>
          <div className="ct-meta">{p.meta}</div>
        </div>
        {p.extra ? (
          <Button size="sm" icon={p.extra.icon} className="ct-sheet-extra" onClick={p.extra.onClick}>
            {p.extra.label}
          </Button>
        ) : null}
        <Button
          variant="primary"
          size="sm"
          icon={kind === "file" ? "download" : "copy"}
          onClick={p.onAction}
        >
          {p.action || (kind === "file" ? "Download" : "Copy")}
        </Button>
        <IconButton icon="close" label="Close preview" size="sm" onClick={p.onClose} />
      </div>
      <div className={cx("ct-sheet-body", kind === "text" && "ct-sheet-body-text")} tabIndex={kind === "text" ? 0 : undefined}
        role={kind === "text" ? "region" : undefined}
        aria-label={kind === "text" ? "Text preview" : undefined}>
        {body}
      </div>
      <div className="ct-sheet-foot">
        <span>Decrypted on this device only</span>
        <span>Space or Esc to close</span>
      </div>
    </div>
  );
}

export function Overlay(p: OverlayProps) {
  return (
    <div
      className={cx("ct-overlay", p.align === "center" ? "ct-overlay-center" : "ct-overlay-top")}
      onClick={(e: MouseEvent<HTMLDivElement>) => {
        if (e.target === e.currentTarget && p.onDismiss) p.onDismiss();
      }}
    >
      {p.children}
    </div>
  );
}

export function Toast(p: ToastProps) {
  return (
    <div className="ct-toast" role="status">
      <Icon name={p.icon || "check"} size={16} strokeWidth={2.4} />
      {p.children}
    </div>
  );
}

export function TextField(p: TextFieldProps) {
  const id = p.id || "f-" + String(p.label || "field").toLowerCase().replace(/[^a-z0-9]+/g, "-");
  const rest = omit(p, ["label", "hint", "error", "id"]);
  return (
    <div className={cx("ct-field", p.error && "ct-field-error")}>
      <label htmlFor={id}>{p.label}</label>
      <input
        id={id}
        className="ct-input"
        aria-invalid={p.error ? "true" : undefined}
        aria-describedby={p.error || p.hint ? id + "-hint" : undefined}
        {...rest}
      />
      {p.error || p.hint ? <div id={id + "-hint"} className="ct-field-hint">{p.error || p.hint}</div> : null}
    </div>
  );
}

export function EmptyState(p: EmptyStateProps) {
  return (
    <div className="ct-empty">
      <div className="ct-empty-icon">
        <Icon name={p.icon || "upload"} size={24} />
      </div>
      <h2>{p.title || "Paste anything"}</h2>
      <p>
        {p.body ||
          "Press " +
            shortcut("V", p.platform) +
            " anywhere on this page, or drop files here. Items are encrypted before they leave this device and disappear after 24 hours."}
      </p>
      {p.children ? (
        <div className="ct-row" style={{ padding: 0, justifyContent: "center", marginTop: 8 }}>
          {p.children}
        </div>
      ) : null}
    </div>
  );
}

export function AppHeader(p: AppHeaderProps) {
  return (
    <header className="ct-header">
      <Logo />
      <SearchTrigger onClick={p.onSearch} platform={p.platform} />
      <div className="ct-spacer" />
      <EncryptedPill />
      <IconButton icon="lock" label="Lock clipboard" onClick={p.onLock} />
      <IconButton
        icon={p.theme === "dark" ? "sun" : "moon"}
        label="Switch light or dark"
        onClick={p.onToggleTheme}
      />
    </header>
  );
}
