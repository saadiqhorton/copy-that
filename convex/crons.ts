import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();
crons.interval("purge expired items", { minutes: 5 }, internal.items.purgeExpired, {});
crons.interval("purge orphan uploads", { hours: 1 }, internal.items.purgeOrphanUploads, {});
crons.interval("purge expired upload tickets", { minutes: 5 }, internal.items.purgeExpiredUploadTickets, {});
export default crons;
