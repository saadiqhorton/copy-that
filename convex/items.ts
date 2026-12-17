import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { internalMutation, mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { authComponent } from "./auth";
import { config } from "./lib/config";
import { requireUserId } from "./lib/auth";

/** Delete an item's storage files, then the doc. */
export async function deleteItemDoc(ctx: MutationCtx, doc: Doc<"items">) {
  if (doc.blob) await ctx.storage.delete(doc.blob);
  if (doc.thumb) await ctx.storage.delete(doc.thumb);
  await ctx.db.delete(doc._id);
}

async function liveItems(ctx: QueryCtx, userId: string) {
  return await ctx.db
    .query("items")
    .withIndex("by_user_created", (q) => q.eq("userId", userId))
    .filter((q) => q.gt(q.field("expiresAt"), Date.now()))
    .collect();
}

const usedBytes = async (ctx: QueryCtx, userId: string) =>
  (await liveItems(ctx, userId)).reduce((sum, i) => sum + i.bytes, 0);

const mb = (n: number) => Math.round((n / (1024 * 1024)) * 10) / 10;

export const list = query({
  args: {},
  handler: async (ctx) => {
    const user = await authComponent.safeGetAuthUser(ctx);
    if (!user) return [];
    const docs = await ctx.db
      .query("items")
      .withIndex("by_user_created", (q) => q.eq("userId", user._id as string))
      .order("desc")
      .filter((q) => q.gt(q.field("expiresAt"), Date.now()))
      .take(500);
    return await Promise.all(
      docs.map(async (d) => ({
        _id: d._id,
        kind: d.kind,
        meta: d.meta,
        text: d.text ?? null,
        thumbUrl: d.thumb ? await ctx.storage.getUrl(d.thumb) : null,
        blobUrl: d.blob ? await ctx.storage.getUrl(d.blob) : null,
        bytes: d.bytes,
        createdAt: d.createdAt,
        expiresAt: d.expiresAt,
      })),
    );
  },
});

export const usage = query({
  args: {},
  handler: async (ctx) => {
    const { maxFileBytes, maxLiveBytes, itemTtlMs } = config();
    const user = await authComponent.safeGetAuthUser(ctx);
    const used = user ? await usedBytes(ctx, user._id as string) : 0;
    return { usedBytes: used, maxFileBytes, maxLiveBytes, itemTtlMs };
  },
});

export const generateUploadUrl = mutation({
  args: { size: v.number() },
  handler: async (ctx, { size }) => {
    const userId = await requireUserId(ctx);
    const { maxFileBytes, maxLiveBytes } = config();
    if (maxFileBytes > 0 && size > maxFileBytes)
      throw new ConvexError(`Files can be up to ${mb(maxFileBytes)} MB here.`);
    if (maxLiveBytes > 0 && (await usedBytes(ctx, userId)) + size > maxLiveBytes)
      throw new ConvexError("Your clipboard is full. Delete something or wait for items to expire.");
    return await ctx.storage.generateUploadUrl();
  },
});

export const create = mutation({
  args: {
    kind: v.union(v.literal("text"), v.literal("secret"), v.literal("image"), v.literal("file")),
    meta: v.string(),
    text: v.optional(v.string()),
    blob: v.optional(v.id("_storage")),
    thumb: v.optional(v.id("_storage")),
  },
  handler: async (ctx, args) => {
    const userId = await requireUserId(ctx);
    const { maxFileBytes, maxLiveBytes, maxTextBytes, itemTtlMs } = config();
    const cleanup = async () => {
      if (args.blob) await ctx.storage.delete(args.blob);
      if (args.thumb) await ctx.storage.delete(args.thumb);
    };
    // Returns rather than throws: a throw would roll back the cleanup and strand the upload.
    const fail = async (msg: string) => {
      await cleanup();
      return { error: msg } as const;
    };

    const isText = args.kind === "text" || args.kind === "secret";
    if (isText && (args.text === undefined || args.blob)) return fail("Invalid item.");
    if (!isText && !args.blob) return fail("Invalid item.");
    if (args.text !== undefined && args.text.length > maxTextBytes) return fail("That text is too long.");

    const sizeOf = async (id?: Id<"_storage">) => {
      if (!id) return 0;
      const f = await ctx.db.system.get(id);
      return f ? f.size : null;
    };
    const blobSize = await sizeOf(args.blob);
    const thumbSize = await sizeOf(args.thumb);
    if (blobSize === null || thumbSize === null) return fail("Upload not found. Please try again.");
    if (maxFileBytes > 0 && blobSize > maxFileBytes)
      return fail(`Files can be up to ${mb(maxFileBytes)} MB here.`);

    const bytes = args.meta.length + (args.text?.length ?? 0) + blobSize + thumbSize;
    if (maxLiveBytes > 0 && (await usedBytes(ctx, userId)) + bytes > maxLiveBytes)
      return fail("Your clipboard is full. Delete something or wait for items to expire.");

    const now = Date.now();
    const id = await ctx.db.insert("items", {
      userId,
      kind: args.kind,
      meta: args.meta,
      text: args.text,
      blob: args.blob,
      thumb: args.thumb,
      bytes,
      createdAt: now,
      expiresAt: now + itemTtlMs,
    });
    return { id };
  },
});

export const remove = mutation({
  args: { id: v.id("items") },
  handler: async (ctx, { id }) => {
    const userId = await requireUserId(ctx);
    const doc = await ctx.db.get(id);
    if (!doc || doc.userId !== userId) throw new ConvexError("Not found");
    await deleteItemDoc(ctx, doc);
  },
});

export const removeAll = mutation({
  args: {},
  handler: async (ctx) => {
    const userId = await requireUserId(ctx);
    const docs = await ctx.db
      .query("items")
      .withIndex("by_user_created", (q) => q.eq("userId", userId))
      .collect();
    for (const doc of docs) await deleteItemDoc(ctx, doc);
  },
});

export const purgeExpired = internalMutation({
  args: {},
  handler: async (ctx) => {
    const docs = await ctx.db
      .query("items")
      .withIndex("by_expires", (q) => q.lte("expiresAt", Date.now()))
      .take(100);
    for (const doc of docs) await deleteItemDoc(ctx, doc);
    if (docs.length === 100) await ctx.scheduler.runAfter(0, internal.items.purgeExpired, {});
  },
});

// Files uploaded but never attached to an item (tab closed or network dropped
// between upload and create) are not visited by purgeExpired; sweep them here.
export const purgeOrphanUploads = internalMutation({
  args: { cursor: v.optional(v.string()) },
  handler: async (ctx, { cursor }) => {
    const cutoff = Date.now() - 3600_000;
    const page = await ctx.db.system
      .query("_storage")
      .order("asc")
      .paginate({ cursor: cursor ?? null, numItems: 100 });
    for (const file of page.page) {
      if (file._creationTime >= cutoff) return; // ascending: the rest are younger
      const byBlob = await ctx.db.query("items").withIndex("by_blob", (q) => q.eq("blob", file._id)).first();
      if (byBlob) continue;
      const byThumb = await ctx.db.query("items").withIndex("by_thumb", (q) => q.eq("thumb", file._id)).first();
      if (byThumb) continue;
      await ctx.storage.delete(file._id);
    }
    if (!page.isDone) {
      await ctx.scheduler.runAfter(0, internal.items.purgeOrphanUploads, { cursor: page.continueCursor });
    }
  },
});
