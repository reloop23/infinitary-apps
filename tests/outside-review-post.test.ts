/**
 * The one step of GitHub's review that may write (docs/outside-intake.md, "Reviewed on GitHub"). The
 * intent is INF-20364's approved plan, part 3: "nothing is posted or labeled while its setting in
 * scripts/intake/sending.mjs is off, and this part leaves it off", the sender is "a script" that
 * "reads the review only", and "later" or thanks "gets no comment and waiting on author goes back on".
 */

import { describe, expect, it } from "vitest";
import type { Decision } from "../scripts/intake/review/decide";
import { postReviews, savePulls } from "../scripts/intake/review/post.mjs";
import { keyOf, kindOf } from "../scripts/intake/review/queue";
import { readThread, stateOf } from "../scripts/intake/review/thread.mjs";
import { GITHUB_REVIEWS, readReviewsSetting } from "../scripts/intake/sending.mjs";
import { applyMark } from "../scripts/triage-mark.mjs";
import { recheckTurns } from "../scripts/turn-labels.mjs";
import { decideOn, FINDING, facts, HOLDS, review, second } from "./helpers/outsideReview";
import {
  AUTHOR,
  BOT,
  CREWMATE_LINE,
  MAINTAINER,
  NUMBER,
  REVIEWS_ON,
  TurnWorld,
} from "./helpers/turnWorld";

const repo = { owner: "infinitary-labs", repo: "infinitary-apps" };
const core = {
  info: () => undefined,
  setFailed: () => undefined,
  summary: { addRaw: () => undefined, write: async () => undefined },
};
const script = (world: TurnWorld) => ({
  github: world.client(),
  context: { repo },
  core,
  crewmateLine: CREWMATE_LINE,
});
const says = async (world: TurnWorld, who: typeof AUTHOR, body: string) => {
  world.tick();
  await applyMark({
    github: world.client(),
    context: world.commentEvent(world.comment(who, body)),
    core,
  });
  world.tick();
};
const accepted = async () => {
  const world = new TurnWorld("pull");
  await says(
    world,
    MAINTAINER,
    `${CREWMATE_LINE}\n\nWelcome.\n\n<!-- infinitary-triage v1 disposition=accepted -->`,
  );
  return world;
};
const itemOf = async (world: TurnWorld) => (await savePulls(script(world))).items[0]!;

/** The shipped decision about the pull request as it stands, from the two readers' answers. */
async function decided(
  world: TurnWorld,
  answers: { review?: Parameters<typeof review>[0]; second?: Parameters<typeof second>[0] } = {},
): Promise<Decision> {
  const item = await itemOf(world);
  const thread = readThread({
    pull: { user: AUTHOR },
    comments: world.comments,
    canWrite: new Set([MAINTAINER.login]),
    crewmateLine: CREWMATE_LINE,
  });
  return decideOn({
    facts: facts({
      number: NUMBER,
      head: world.head.sha,
      key: keyOf(item),
      kind: kindOf(item),
      state: stateOf({ item, comments: world.comments, reviews: [], inline: [] }),
      accepted: item.labels.includes("accepted"),
      agreedIssues: [12],
      open: thread.open,
      asked: thread.asked,
      words: thread.words,
    }),
    review: review(answers.review),
    second: second(answers.second),
  });
}
const post = (
  world: TurnWorld,
  decision: Decision,
  more: Partial<Parameters<typeof postReviews>[0]> = {},
) =>
  postReviews({
    ...script(world),
    decisions: [decision],
    setting: true,
    now: () => Date.parse(world.now),
    pause: async () => undefined,
    ...more,
  });
const written = (world: TurnWorld) =>
  world.comments.filter(({ user }) => user === BOT).map(({ body }) => body);
const REQUEST = {
  review: { findings: [FINDING], verdict: "changes" as const },
  second: { findings: [HOLDS] },
};

describe("the setting", () => {
  it("is off as shipped, so the step writes nothing and reads nothing", async () => {
    expect(GITHUB_REVIEWS).toBe(false);
    const world = await accepted();
    const decision = await decided(world, REQUEST);
    let reads = 0;
    const github = { ...world.client(), graphql: async () => void reads++ };
    expect(await postReviews({ ...script(world), github, decisions: [decision] })).toEqual([]);
    expect(reads).toBe(0);
    expect(written(world)).toEqual([]);
  });

  it("is read on main too, so turning it off there stops a run that started with it on", async () => {
    const world = await accepted();
    expect(await post(world, await decided(world, REQUEST))).toMatchObject([
      { outcome: "skipped", why: "the setting is off" },
    ]);
    expect(written(world)).toEqual([]);
    expect(readReviewsSetting("export const GITHUB_REVIEWS = true; // soon")).toBe(false);
  });
});

describe("with the setting on", () => {
  const on = async () => Object.assign(await accepted(), { files: REVIEWS_ON });

  it("posts a request once and hands the turn to its author", async () => {
    const world = await on();
    const decision = await decided(world, REQUEST);
    expect(await post(world, decision)).toMatchObject([{ outcome: "posted: request" }]);
    expect(written(world)).toEqual([decision.body]);
    expect([...world.labels].toSorted()).toEqual(["accepted", "waiting on author"]);
    world.tick();
    expect(await post(world, decision)).toMatchObject([{ outcome: "skipped" }]);
    expect(written(world)).toHaveLength(1);
  });

  it("gives the first yes its label with the pass", async () => {
    const world = Object.assign(new TurnWorld("pull"), { files: REVIEWS_ON });
    world.tick();
    const need = { kind: "issue" as const, issue: 12, where: "", why: "" };
    const criteria = { strategy: "fits", problem: "confirmed", duplicate: null, need } as const;
    const decision = await decided(world, { review: { criteria } });
    expect(await post(world, decision)).toMatchObject([{ outcome: "posted: pass" }]);
    expect([...world.labels]).toEqual(["accepted"]);
  });

  it("answers a later with no comment, and the recheck leaves it waiting on its author until they write again", async () => {
    const world = await on();
    await post(world, await decided(world, REQUEST));
    await says(world, AUTHOR, "Thanks, I will come back to it next week.");
    expect(world.labels.has("waiting on author")).toBe(false);
    const requests = [
      { id: `${world.comments[1]!.id}.1`, verdict: "open" as const, why: "It runs." },
    ];
    const later = await decided(world, {
      review: { requests, reply: { kind: "later", answer: null }, verdict: "changes" },
      second: { requests: [{ id: requests[0]!.id, agrees: true }], reply: { agrees: true } },
    });
    expect(await post(world, later)).toMatchObject([{ outcome: "waits on its author" }]);
    expect(written(world)).toHaveLength(1);
    world.tick();
    const recheck = () => recheckTurns({ ...script(world), now: () => Date.parse(world.now) });
    await recheck();
    expect(world.labels.has("waiting on author")).toBe(true);
    await says(world, AUTHOR, "It is in `stop` already.");
    await recheck();
    expect(world.labels.has("waiting on author")).toBe(false);
  });

  it("writes nothing once anything happened since the reading, or for a text the script did not hash", async () => {
    const happen: Record<string, (world: TurnWorld) => unknown> = {
      push: (world) => world.push("success"),
      "author's comment": (world) => world.comment(AUTHOR, "One more thing."),
      "someone's comment": (world) =>
        world.comment({ ...AUTHOR, id: 5, login: "passer-by" }, "Me too."),
      draft: (world) => world.draftedBy(AUTHOR, true),
      close: (world) => Object.assign(world, { state: "closed" }),
    };
    for (const [name, event] of Object.entries(happen)) {
      const world = await on();
      const decision = await decided(world, REQUEST);
      world.tick();
      event(world);
      expect(await post(world, decision), name).toMatchObject([{ outcome: "skipped" }]);
      expect(written(world), name).toEqual([]);
    }
    const world = await on();
    const decision = await decided(world, REQUEST);
    const edited = { ...decision, body: `${decision.body}\n` };
    expect(await post(world, edited)).toMatchObject([
      { outcome: "skipped", why: "its text is not the one the deciding script hashed" },
    ]);
  });

  it("stops at GitHub's refusal and leaves the rest", async () => {
    const world = await on();
    const decision = await decided(world, REQUEST);
    const github = world.client();
    let tries = 0;
    github.rest.issues.createComment = async () => {
      tries++;
      throw Object.assign(new Error("You have exceeded a secondary rate limit"), { status: 403 });
    };
    expect(await post(world, decision, { github, decisions: [decision, decision] })).toMatchObject([
      { outcome: "failed", failed: true },
      { outcome: "left", failed: true },
    ]);
    expect(tries).toBe(1);
  });
});
