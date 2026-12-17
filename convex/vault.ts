import { ConvexError, v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { authComponent } from "./auth";
import { requireUserId } from "./lib/auth";
import { deleteItemDoc } from "./items";

const vaultArgs = {
  salt: v.string(),
  kdf: v.object({ m: v.number(), t: v.number(), p: v.number() }),
  wrappedKey: v.string(),
};

export const get = query({
  args: {},
  handler: async (ctx) => {
    const user = await authComponent.safeGetAuthUser(ctx);
    if (!user) return null;
    const vault = await ctx.db
      .query("vaults")
      .withIndex("by_user", (q) => q.eq("userId", user._id as string))
      .first();
    return vault ? { salt: vault.salt, kdf: vault.kdf, wrappedKey: vault.wrappedKey } : null;
  },
});

export const create = mutation({
  args: vaultArgs,
  handler: async (ctx, args) => {
    const userId = await requireUserId(ctx);
    const existing = await ctx.db
      .query("vaults")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .first();
    if (existing) throw new ConvexError("Vault already exists");
    await ctx.db.insert("vaults", { userId, ...args, createdAt: Date.now() });
  },
});

export const reset = mutation({
  args: vaultArgs,
  handler: async (ctx, args) => {
    const userId = await requireUserId(ctx);
    const items = await ctx.db
      .query("items")
      .withIndex("by_user_created", (q) => q.eq("userId", userId))
      .collect();
    for (const item of items) await deleteItemDoc(ctx, item);
    const vaults = await ctx.db
      .query("vaults")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .collect();
    for (const vault of vaults) await ctx.db.delete(vault._id);
    await ctx.db.insert("vaults", { userId, ...args, createdAt: Date.now() });
  },
});
