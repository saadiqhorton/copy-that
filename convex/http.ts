import { httpRouter } from "convex/server";
import { authComponent, createAuth } from "./auth";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { httpAction } from "./_generated/server";

const http = httpRouter();
authComponent.registerRoutes(http, createAuth, { cors: true });

http.route({
  path: "/api/upload",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const token = request.headers.get("X-Upload-Ticket");
    if (!token || !/^[0-9a-f]{32}$/.test(token)) return new Response("Upload ticket required", { status: 400 });

    let storageId: Id<"_storage"> | undefined;
    let started = false;
    try {
      const maxBytes = await ctx.runMutation(internal.items.beginUpload, { token });
      started = true;
      const lengthHeader = request.headers.get("Content-Length");
      const contentLength = lengthHeader === null ? NaN : Number(lengthHeader);
      if (!Number.isSafeInteger(contentLength) || contentLength <= 0 || (maxBytes !== null && contentLength > maxBytes)) {
        throw new Error("Upload exceeds the allowed size.");
      }
      const body = request.body;
      if (!body) throw new Error("Upload body required");
      const reader = body.getReader();
      const parts: BlobPart[] = [];
      let bytes = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        bytes += value.byteLength;
        if (maxBytes !== null && bytes > maxBytes) {
          await reader.cancel();
          throw new Error("Upload exceeds the allowed size.");
        }
        parts.push(value);
      }
      if (bytes === 0 || bytes !== contentLength) throw new Error("Upload body length mismatch.");

      storageId = await ctx.storage.store(new Blob(parts, { type: "application/octet-stream" }));
      await ctx.runMutation(internal.items.completeUpload, {
        token,
        storageId,
        bytes,
      });
      return new Response("{\"ok\":true}", {
        status: 200,
        headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
      });
    } catch (error) {
      if (storageId) await ctx.storage.delete(storageId);
      if (started) await ctx.runMutation(internal.items.abortUpload, { token });
      return new Response(error instanceof Error ? error.message : "Upload failed.", { status: 400 });
    }
  }),
});

export default http;
