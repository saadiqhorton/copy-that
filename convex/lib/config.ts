/** Instance settings. File uploads are capped at 16 MiB so the HTTP action stays within memory limits. */
export function config() {
  const num = (name: string, fallback: number) => {
    const raw = process.env[name];
    const n = raw === undefined || raw === "" ? fallback : Number(raw);
    return Number.isFinite(n) && n >= 0 ? n : fallback;
  };
  const configuredMaxFileMb = num("MAX_FILE_MB", 16);
  const maxFileBytes = Math.min(configuredMaxFileMb > 0 ? configuredMaxFileMb * 1024 * 1024 : 16 * 1024 * 1024, 16 * 1024 * 1024);
  return {
    signupMode: process.env.SIGNUP_MODE === "open" ? ("open" as const) : ("owner" as const),
    itemTtlMs: num("ITEM_TTL_HOURS", 24) * 3600_000,
    maxFileBytes,
    maxLiveBytes: num("MAX_LIVE_MB", 0) * 1024 * 1024,
    maxTextBytes: 512 * 1024,
  };
}
