import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { captainTurn, renderWake } from "../../src/core/orchestrator/wakes";
import { openDatabase } from "../../src/core/storage/db";
import { TaskStore } from "../../src/core/storage/taskRecords";
import { scratchDir } from "../helpers/scratchDirs";
import type { ScriptedCall } from "../helpers/scriptedCalls";
import { waitForFirstmateIdle } from "./crew";
import { MOCK_STANDARD_CARD_BODY } from "./crewCards";
import { cardBody } from "./frames";
import { seedGitHubSignIn, seedRepo, startGitHubStub } from "./githubStub";
import { launchApp } from "./launch";
import { resizeWindow } from "./layout";
import { AUTONOMY_ASK_MARKER, SPAWN_PROMPT_MARKER, type Scenario } from "./mockProvider";
import { heroShot, regionShot } from "./pictures";
import { seedHostedOrigins, seedProject } from "./projectSeed";
import { promptInput } from "./prompt";
import { served } from "./providerRequest";
import { taskKey } from "./rails";
import { readSavedData } from "./savedData";

import { shownCard } from "./stack";
import { pressWindowKey, typeInto } from "./windowKeys";

// Throwaway picture script for a merge card whose app approval ends; never committed.
const MARK = "picture the ended approval";
const TITLE = `meterlab ${MARK}, ${AUTONOMY_ASK_MARKER}`;
const CARD = "Ready to merge: the meter reads on time";
const REPORT = "Intent: the meter reads on time. Verified: the PR is green. Risk: low.";
const OUT = process.env.PICTURES_OUT ?? "";
const STATE = process.env.PICTURES_STATE ?? "after";

const scenario: Scenario = () => ({ isFirstmate, wantsStream, latestUserTail, body }) => {
  if (isFirstmate || !wantsStream || !body.includes(MARK)) return undefined;
  if (latestUserTail.includes(REPORT)) return { text: "done" };
  if (latestUserTail.includes("STEP-SLEPT"))
    return { calls: [{ name: "report", args: { text: REPORT } }] };
  if (latestUserTail.includes("STEP-COMMITTED"))
    return {
      calls: [
        {
          name: "emit_card",
          args: {
            title: CARD,
            body: MOCK_STANDARD_CARD_BODY,
            actions: [
              { id: "ship", label: "Ship it", default: true, effect: { kind: "merge", after: "close" } },
            ],
          },
        },
        { name: "bash", args: { command: "sleep 6; echo STEP-SLEPT" } },
      ],
    };
  return {
    calls: [
      {
        name: "bash",
        args: {
          command:
            'git commit --allow-empty -m "fix: make the meter read on time" && echo STEP-COMMITTED',
        },
      },
    ],
  };
};

test("pictures of a merge card whose app approval ended", async () => {
  test.setTimeout(300_000);
  const userDataDir = scratchDir("infinitary-approval-ended-");
  const { repoDir } = seedRepo(userDataDir);
  const git = (...args: string[]) =>
    execFileSync("git", ["-C", repoDir, ...args], { encoding: "utf8" }).trim();
  const github = await startGitHubStub();
  github.servePull({ number: 61, title: "fix: make the meter read on time", body: "On time." });
  github.headOf((branch) => git("rev-parse", `refs/heads/${branch}`));
  seedGitHubSignIn(userDataDir);
  const db = openDatabase(userDataDir);
  seedProject(db, {
    id: "repo-meterlab",
    path: repoDir,
    name: "meterlab",
    setupKind: "clone",
    origin: "https://github.com/o/meterlab.git",
    runsOn: null,
    delivery: "direct-pr",
    rigor: "quick",
  });
  seedHostedOrigins(db, userDataDir);
  db.close();
  const app = await launchApp({
    scenarios: [scenario],
    withMockProvider: true,
    userDataDir,
    env: github.env,
  });
  try {
    const { page } = app;
    await resizeWindow(app.app, page, { width: 1280, height: 900 });
    const input = promptInput(page);
    await input.click();
    await input.fill(`${SPAWN_PROMPT_MARKER} ${TITLE}`);
    await input.press("Enter");
    await expect
      .poll(
        async () =>
          (await page.evaluate(() => window.infinitary.cards.list())).some(
            (card) => card.title === CARD,
          ),
        { timeout: 60_000, intervals: [50] },
      )
      .toBe(true);
    github.setChecks([{ name: "linux-checks", status: "in_progress", conclusion: null }]);
    const approval = () =>
      readSavedData(userDataDir, (savedDb) =>
        new TaskStore(savedDb).list().find((task) => task.title === TITLE),
      )?.delivery?.mergeAuthorization;
    await expect
      .poll(async () => approval(), { timeout: 60_000 })
      .toMatchObject({ status: "standing" });
    const card = shownCard(page, CARD);
    await expect(card).toBeVisible({ timeout: 30_000 });
    await expect(cardBody(page, CARD).locator("body")).toContainText("Merges on its own", {
      timeout: 30_000,
    });
    mkdirSync(OUT, { recursive: true });
    await regionShot(card, join(OUT, `merge-card-${STATE}-standing.png`));

    const key = await taskKey(page, TITLE);
    await waitForFirstmateIdle(page);
    const words = `Ask me before merging ${key}.`;
    const calls: ScriptedCall[] = [{ name: "update_task", args: { task: key, autonomy: "off" } }];
    const answer = app.mockProvider?.scriptFirstmateTurn(
      served({ kind: "user", origin: "captain", body: renderWake(captainTurn(words, false)) }),
      calls,
    );
    await pressWindowKey(app.app, "l", ["meta"]);
    await input.press("ControlOrMeta+A");
    await typeInto(input, words);
    await input.press("Enter");
    await expect
      .poll(() => answer?.outcome(), { timeout: 30_000 })
      .toMatchObject({ state: "closed" });
    github.setChecks([{ name: "linux-checks", status: "completed", conclusion: "success" }]);
    // How the old version ends the approval varies; the picture is taken either way once it has had time to.
    await expect
      .poll(() => approval()?.status, { timeout: 90_000 })
      .not.toBe("standing")
      .catch(() => undefined);
    console.log("approval after autonomy off:", JSON.stringify(approval()));
    if (STATE === "after")
      await expect(cardBody(page, CARD).locator("body")).toContainText(
        "The app's approval of this merge ended",
        { timeout: 60_000 },
      );
    await page.waitForTimeout(3000);
    expect(github.merges()).toEqual([]);
    await expect(card).toBeVisible({ timeout: 30_000 });
    await regionShot(card, join(OUT, `merge-card-${STATE}-ended.png`));
    if (STATE === "after") {
      const dir = test.info().outputPath("hero");
      await heroShot(app.app, page, { region: card, name: "merge-card-approval-ended", dir });
      for (const theme of ["dark", "light"])
        copyFileSync(
          join(dir, `merge-card-approval-ended-${theme}.webp`),
          join(OUT, `merge-card-approval-ended-${theme}.webp`),
        );
    }
  } finally {
    await app.close();
    await github.close();
  }
});
