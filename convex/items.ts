import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc } from "./_generated/dataModel";
import { internalMutation, mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { authComponent } from "./auth";
import { config } from "./lib/config";
import { requireUserId } from "./lib/auth";

/** Delete an item's storage files, then the doc. */
export async function deleteItemDoc(ctx: MutationCtx, doc: Doc<"items">) {
  const storageIds = new Set([doc.blob, doc.thumb].filter((id): id is NonNullable<typeof id> => id !== undefined));
  for (const id of storageIds) {
    const blobs = await ctx.db.query("items").withIndex("by_blob", (q) => q.eq("blob", id)).collect();
    const thumbs = await ctx.db.query("items").withIndex("by_thumb", (q) => q.eq("thumb", id)).collect();
    if (blobs.some((item) => item._id !== doc._id) || thumbs.some((item) => item._id !== doc._id)) continue;
    await ctx.storage.delete(id);
  }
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

export const createUploadTicket = mutation({
  args: { token: v.string(), size: v.number() },
  handler: async (ctx, { token, size }) => {
    const userId = await requireUserId(ctx);
    if (!/^[0-9a-f]{32}$/.test(token)) throw new ConvexError("Invalid upload ticket.");
    const { maxFileBytes, maxLiveBytes } = config();
    if (!Number.isSafeInteger(size) || size <= 0 || size > maxFileBytes) {
      throw new ConvexError(`Files can be up to ${mb(maxFileBytes)} MB here.`);
    }
    const existing = await ctx.db.query("uploadTickets").withIndex("by_token", (q) => q.eq("token", token)).first();
    if (existing) throw new ConvexError("Invalid upload ticket.");
    const current = await ctx.db.query("uploadTickets").withIndex("by_user", (q) => q.eq("userId", userId)).collect();
    if (current.length >= 10) throw new ConvexError("Too many pending uploads. Try again shortly.");
    const now = Date.now();
    const pendingBytes = current.reduce((sum, ticket) => sum + (ticket.expiresAt > now
      ? ticket.status === "uploaded" ? (ticket.bytes ?? 0) : (ticket.maxBytes ?? 0)
      : 0), 0);
    if (maxLiveBytes > 0 && (await usedBytes(ctx, userId)) + pendingBytes + size > maxLiveBytes) {
      throw new ConvexError("Your clipboard is full. Delete something or wait for items to expire.");
    }
    await ctx.db.insert("uploadTickets", {
      token,
      userId,
      status: "issued",
      expiresAt: now + 15 * 60_000,
      maxBytes: size,
    });
    return token;
  },
});

export const beginUpload = internalMutation({
  args: { token: v.string() },
  handler: async (ctx, { token }) => {
    const ticket = await ctx.db.query("uploadTickets").withIndex("by_token", (q) => q.eq("token", token)).first();
    const now = Date.now();
    if (!ticket || ticket.status !== "issued" || ticket.expiresAt <= now) {
      throw new ConvexError("Upload ticket expired or already used. Try again.");
    }

    const userTickets = await ctx.db
      .query("uploadTickets")
      .withIndex("by_user", (q) => q.eq("userId", ticket.userId))
      .collect();
    const pendingBytes = userTickets.reduce(
      (sum, t) => sum + (t.token !== token && t.expiresAt > now ? (t.status === "uploaded" ? (t.bytes ?? 0) : (t.maxBytes ?? 0)) : 0),
      0,
    );
    const { maxFileBytes, maxLiveBytes } = config();
    const quotaLeft = maxLiveBytes > 0 ? maxLiveBytes - (await usedBytes(ctx, ticket.userId)) - pendingBytes : Infinity;
    const maxBytes = ticket.maxBytes;
    if (maxBytes === undefined || maxBytes <= 0 || maxBytes > maxFileBytes || maxBytes > quotaLeft) {
      throw new ConvexError("Your clipboard is full. Delete something or wait for items to expire.");
    }

    await ctx.db.patch(ticket._id, { status: "uploading" });
    return maxBytes;
  },
});

export const completeUpload = internalMutation({
  args: { token: v.string(), storageId: v.id("_storage"), bytes: v.number() },
  handler: async (ctx, { token, storageId, bytes }) => {
    const ticket = await ctx.db.query("uploadTickets").withIndex("by_token", (q) => q.eq("token", token)).first();
    if (!ticket) throw new ConvexError("Upload ticket expired. Try again.");
    if (ticket.status !== "uploading" || ticket.expiresAt <= Date.now()) {
      throw new ConvexError("Upload ticket expired. Try again.");
    }
    if (bytes <= 0 || (ticket.maxBytes !== undefined && bytes > ticket.maxBytes)) {
      throw new ConvexError("Upload exceeds the allowed size.");
    }
    await ctx.db.patch(ticket._id, { status: "uploaded", storageId, bytes, maxBytes: undefined });
  },
});

export const abortUpload = internalMutation({
  args: { token: v.string() },
  handler: async (ctx, { token }) => {
    const ticket = await ctx.db.query("uploadTickets").withIndex("by_token", (q) => q.eq("token", token)).first();
    if (!ticket) return;
    if (ticket.storageId) await ctx.storage.delete(ticket.storageId);
    await ctx.db.delete(ticket._id);
  },
});

export const create = mutation({
  args: {
    kind: v.union(v.literal("text"), v.literal("secret"), v.literal("image"), v.literal("file")),
    meta: v.string(),
    text: v.optional(v.string()),
    blobTicket: v.optional(v.string()),
    thumbTicket: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const userId = await requireUserId(ctx);
    const { maxFileBytes, maxLiveBytes, maxTextBytes, itemTtlMs } = config();
    const blobTicket = args.blobTicket ? await ctx.db.query("uploadTickets").withIndex("by_token", (q) => q.eq("token", args.blobTicket!)).first() : null;
    const thumbTicket = args.thumbTicket ? await ctx.db.query("uploadTickets").withIndex("by_token", (q) => q.eq("token", args.thumbTicket!)).first() : null;
    const ownedTickets = Array.from(new Map(
      [blobTicket, thumbTicket]
        .filter((t): t is NonNullable<typeof t> => !!t && t.userId === userId)
        .map((t) => [t._id, t]),
    ).values());
    const cleanup = async () => {
      for (const ticket of ownedTickets) {
        if (ticket.storageId) await ctx.storage.delete(ticket.storageId);
        await ctx.db.delete(ticket._id);
      }
    };
    // Returns rather than throws: a throw would roll back the cleanup and strand the upload.
    const fail = async (msg: string) => {
      await cleanup();
      return { error: msg } as const;
    };

    const isText = args.kind === "text" || args.kind === "secret";
    if (isText && (args.text === undefined || args.blobTicket || args.thumbTicket)) return fail("Invalid item.");
    if (!isText && (!args.blobTicket || blobTicket?.userId !== userId || blobTicket.status !== "uploaded" || !blobTicket.storageId || blobTicket.expiresAt <= Date.now())) return fail("Invalid item.");
    if (args.thumbTicket && (thumbTicket?.userId !== userId || thumbTicket.status !== "uploaded" || !thumbTicket.storageId || thumbTicket.expiresAt <= Date.now())) return fail("Invalid item.");
    if (args.blobTicket && args.blobTicket === args.thumbTicket) return fail("Invalid item.");
    if (args.text !== undefined && args.text.length > maxTextBytes) return fail("That text is too long.");

    const blob = blobTicket?.storageId;
    const thumb = thumbTicket?.storageId;
    const blobSize = blobTicket?.bytes ?? 0;
    const thumbSize = thumbTicket?.bytes ?? 0;
    if (maxFileBytes > 0 && blobSize > maxFileBytes)
      return fail(`Files can be up to ${mb(maxFileBytes)} MB here.`);

    const bytes = args.meta.length + (args.text?.length ?? 0) + blobSize + thumbSize;
    const now = Date.now();
    const pending = (await ctx.db.query("uploadTickets").withIndex("by_user", (q) => q.eq("userId", userId)).collect())
      .reduce((sum, t) => sum + (t.expiresAt > now && t.token !== args.blobTicket && t.token !== args.thumbTicket
        ? t.status === "uploaded" ? (t.bytes ?? 0) : (t.maxBytes ?? 0)
        : 0), 0);
    if (maxLiveBytes > 0 && (await usedBytes(ctx, userId)) + pending + bytes > maxLiveBytes)
      return fail("Your clipboard is full. Delete something or wait for items to expire.");

    const id = await ctx.db.insert("items", {
      userId,
      kind: args.kind,
      meta: args.meta,
      text: args.text,
      blob,
      thumb,
      bytes,
      createdAt: now,
      expiresAt: now + itemTtlMs,
    });
    if (blobTicket) await ctx.db.delete(blobTicket._id);
    if (thumbTicket) await ctx.db.delete(thumbTicket._id);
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
      const byTicket = await ctx.db.query("uploadTickets").withIndex("by_storage", (q) => q.eq("storageId", file._id)).first();
      if (byTicket) continue;
      await ctx.storage.delete(file._id);
    }
    if (!page.isDone) {
      await ctx.scheduler.runAfter(0, internal.items.purgeOrphanUploads, { cursor: page.continueCursor });
    }
  },
});

export const purgeExpiredUploadTickets = internalMutation({
  args: {},
  handler: async (ctx) => {
    const tickets = await ctx.db.query("uploadTickets").withIndex("by_expiry", (q) => q.lte("expiresAt", Date.now())).take(100);
    for (const ticket of tickets) {
      if (ticket.storageId) await ctx.storage.delete(ticket.storageId);
      await ctx.db.delete(ticket._id);
    }
    if (tickets.length === 100) await ctx.scheduler.runAfter(0, internal.items.purgeExpiredUploadTickets, {});
  },
});
