import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();
crons.interval("purge expired items", { minutes: 5 }, internal.items.purgeExpired, {});
export default crons;
