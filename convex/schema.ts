import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

// Everything the server stores about items is ciphertext (base64), except the
// numbers it needs to enforce limits and expiry.
export default defineSchema({
  members: defineTable({ userId: v.string(), createdAt: v.number() }).index("by_user", ["userId"]),

  vaults: defineTable({
    userId: v.string(),
    salt: v.string(), // base64, 16 bytes
    kdf: v.object({ m: v.number(), t: v.number(), p: v.number() }), // Argon2id: memory KiB, passes, lanes
    wrappedKey: v.string(), // base64: 12-byte IV + AES-GCM(masterKey)
    createdAt: v.number(),
  }).index("by_user", ["userId"]),

  items: defineTable({
    userId: v.string(),
    kind: v.union(v.literal("text"), v.literal("secret"), v.literal("image"), v.literal("file")),
    meta: v.string(), // base64 ciphertext of ItemMeta JSON
    text: v.optional(v.string()), // base64 ciphertext, text and secret items
    blob: v.optional(v.id("_storage")), // encrypted file body
    thumb: v.optional(v.id("_storage")), // encrypted thumbnail
    bytes: v.number(), // stored ciphertext size, for quota
    createdAt: v.number(),
    expiresAt: v.number(),
  })
    .index("by_user_created", ["userId", "createdAt"])
    .index("by_expires", ["expiresAt"])
    .index("by_blob", ["blob"])
    .index("by_thumb", ["thumb"]),

  uploadTickets: defineTable({
    token: v.string(),
    userId: v.string(),
    status: v.union(v.literal("issued"), v.literal("uploading"), v.literal("uploaded")),
    expiresAt: v.number(),
    startedAt: v.optional(v.number()),
    maxBytes: v.optional(v.number()),
    storageId: v.optional(v.id("_storage")),
    bytes: v.optional(v.number()),
  })
    .index("by_token", ["token"])
    .index("by_user", ["userId"])
    .index("by_expiry", ["expiresAt"])
    .index("by_storage", ["storageId"]),
});
