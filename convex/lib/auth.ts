import type { GenericCtx } from "@convex-dev/better-auth";
import { ConvexError } from "convex/values";
import type { DataModel } from "../_generated/dataModel";
import { authComponent } from "../auth";

/** The signed-in user's id, or throws. Use at the top of every item and vault function. */
export async function requireUserId(ctx: GenericCtx<DataModel>): Promise<string> {
  const user = await authComponent.safeGetAuthUser(ctx);
  if (!user) throw new ConvexError("Not signed in");
  return user._id as string;
}
