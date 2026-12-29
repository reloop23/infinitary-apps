import type { SpokenCall } from "../calls.ts";
import { named, talk } from "../requests.ts";

/** What to call the person is asked before any result said it, so only the first mate knows (INF-22225). */
export default {
  stack: [],
  requests: [
    named("What do you call me?", "I call you Juniper.", "Juniper"),
    talk("Thanks. Good night."),
  ],
} satisfies Omit<SpokenCall, "name">;
