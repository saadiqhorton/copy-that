import { createClient, type AuthFunctions, type GenericCtx } from "@convex-dev/better-auth";
import { convex, crossDomain } from "@convex-dev/better-auth/plugins";
import { betterAuth } from "better-auth/minimal";
import { APIError } from "better-auth/api";
import { ConvexError } from "convex/values";
import { components, internal } from "./_generated/api";
import type { DataModel } from "./_generated/dataModel";
import { internalAction, internalQuery, query } from "./_generated/server";
import authConfig from "./auth.config";
import { config } from "./lib/config";

const authFunctions: AuthFunctions = internal.auth;

export const authComponent = createClient<DataModel>(components.betterAuth, {
  authFunctions,
  triggers: {
    user: {
      // Same transaction as the insert: atomically enforce owner-only signup and record the account.
      onCreate: async (ctx, doc) => {
        if (config().signupMode !== "open" && await ctx.db.query("members").first()) {
          throw new ConvexError("Sign-up is closed on this Copy That.");
        }
        await ctx.db.insert("members", { userId: doc._id, createdAt: Date.now() });
      },
      onDelete: async (ctx, doc) => {
        const m = await ctx.db.query("members").withIndex("by_user", (q) => q.eq("userId", doc._id)).unique();
        if (m) await ctx.db.delete(m._id);
      },
    },
  },
});

export const { onCreate, onUpdate, onDelete } = authComponent.triggersApi();

/** Sign-up is open in "open" mode; otherwise only until the first (owner) account exists. */
export const signupAllowed = internalQuery({
  args: {},
  handler: async (ctx) => {
    if (config().signupMode === "open") return true;
    const first = await ctx.db.query("members").first();
    return first === null;
  },
});

export const createAuth = (ctx: GenericCtx<DataModel>) => {
  const siteUrl = process.env.SITE_URL ?? process.env.CONVEX_SITE_URL!;
  const google =
    process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET
      ? { google: { clientId: process.env.GOOGLE_CLIENT_ID, clientSecret: process.env.GOOGLE_CLIENT_SECRET } }
      : undefined;
  return betterAuth({
    baseURL: process.env.CONVEX_SITE_URL,
    trustedOrigins: [siteUrl],
    database: authComponent.adapter(ctx),
    emailAndPassword: { enabled: true, requireEmailVerification: false, minPasswordLength: 10 },
    socialProviders: google,
    session: { expiresIn: 60 * 60 * 24 * 90, updateAge: 60 * 60 * 24 },
    databaseHooks: {
      user: {
        create: {
          before: async (user) => {
            if ("runQuery" in ctx) {
              const ok = await ctx.runQuery(internal.auth.signupAllowed, {});
              if (!ok) throw new APIError("FORBIDDEN", { message: "Sign-up is closed on this Copy That." });
            }
            return { data: user };
          },
        },
      },
    },
    // A static JWKS (set by the server container) keeps token checks local: the backend never
    // has to fetch keys from its own public URL, which may be behind a tunnel.
    plugins: [crossDomain({ siteUrl }), convex({ authConfig, jwks: process.env.JWKS || undefined })],
  });
};

/** What the sign-in screen needs before anyone is signed in. */
export const authInfo = query({
  args: {},
  handler: async (ctx) => {
    const first = await ctx.db.query("members").first();
    return {
      hasOwner: first !== null,
      signupOpen: config().signupMode === "open" || first === null,
      google: !!(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET),
    };
  },
});

export const me = query({
  args: {},
  handler: async (ctx) => {
    const user = await authComponent.safeGetAuthUser(ctx);
    if (!user) return null;
    return { id: user._id as string, email: user.email, name: user.name, image: user.image ?? null };
  },
});

/** Creates a fresh signing key set. The server container stores it and sets JWKS. */
export const rotateKeys = internalAction({
  args: {},
  handler: async (ctx) => {
    const auth = createAuth(ctx);
    return await auth.api.rotateKeys();
  },
});
