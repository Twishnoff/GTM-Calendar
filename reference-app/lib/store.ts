import "server-only";
import { readFile, updateFile } from "./github";
import { makeStore } from "./store-core";

// The server's store: lib/store-core.ts on top of the server-held GitHub token.
export const {
  loadActivities, loadIdeas, saveActivity, deleteActivity, saveIdea, deleteIdea,
  scheduleIdea, unscheduleActivity, submitIdea, addSlackIdeas, addContext,
} = makeStore({ readFile, updateFile });
export { EVENTS_PATH, IDEAS_PATH } from "./store-core";
