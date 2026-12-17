import { createAuthClient } from "better-auth/react";
import { convexClient, crossDomainClient } from "@convex-dev/better-auth/client/plugins";

// The app, the API and sign-in all live on one origin (Caddy routes /api/auth to Convex).
export const authClient = createAuthClient({
  baseURL: window.location.origin,
  plugins: [convexClient(), crossDomainClient()],
});
