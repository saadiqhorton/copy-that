/** Instance settings, read from Convex environment variables. 0 means unlimited. */
export function config() {
  const num = (name: string, fallback: number) => {
    const raw = process.env[name];
    const n = raw === undefined || raw === "" ? fallback : Number(raw);
    return Number.isFinite(n) && n >= 0 ? n : fallback;
  };
  return {
    signupMode: process.env.SIGNUP_MODE === "open" ? ("open" as const) : ("owner" as const),
    itemTtlMs: num("ITEM_TTL_HOURS", 24) * 3600_000,
    maxFileBytes: num("MAX_FILE_MB", 0) * 1024 * 1024,
    maxLiveBytes: num("MAX_LIVE_MB", 0) * 1024 * 1024,
    maxTextBytes: 512 * 1024,
  };
}
