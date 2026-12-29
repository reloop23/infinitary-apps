import { expect, type Page, test } from "@playwright/test";
import * as m from "../../src/shared/i18n/messages.generated";
import { distantHome, HOME, inReach } from "./distantHome";
import { conversation, mateBubble, yourBubble } from "./lastTurn";
import { launchApp } from "./launch";
import { resizeWindow } from "./layout";
import { windowShot } from "./pictures";
import { promptInput } from "./prompt";
import { openRecord, recordBarButton, recordCard } from "./rails";
import { HELD_CREW_PROMPT_MARKER, heldCrewReport } from "./scenarios/heldCrewReport";
import { HANGS_ONCE_WORDS, hangsOnce } from "./scenarios/interruptFirstmate";
import { askForRead, expectState, launchShortOnMemory, PROJECT, seedGrokCrew } from "./shortOnMemory";
import { MAC_ONLY_TAG } from "./tags";
import { boardConfirm, boardEntry, boardMenu, boardTile, boardViewTab, pressInBoard } from "./taskBoard";
import { focusOn, pressKey, pressWindowKey } from "./windowKeys";

const SIDE = "before";
const boardMove = async (page: Page, key: string, entry: string) => {
  await pressKey(boardTile(page, key), "Space");
  await expect(boardMenu(page, key).menu).toBeVisible();
  await focusOn(boardMenu(page, key).entry(entry));
};
const size = { width: 1280, height: 860 };
const shoot = async (page: Page, name: string) => {
  await page.waitForTimeout(600);
  await windowShot(page, test.info().outputPath(`${name}-${SIDE}.png`));
};

test("pictures of an interrupt and its Try again", async () => {
  test.setTimeout(240_000);
  const two = await distantHome(() =>
    launchApp({ scenarios: [hangsOnce], withMockProvider: true, env: HOME }),
  );
  const { page, link } = two;
  try {
    await resizeWindow(two.view.app, page, size);
    await promptInput(page).fill(HANGS_ONCE_WORDS);
    await promptInput(page).press("Enter");
    const interrupt = page.locator("[data-interrupt-firstmate]");
    await expect(interrupt).toBeVisible({ timeout: 60_000 });
    link.hold("to the home");
    await promptInput(page).press("Control+c");
    await shoot(page, "interrupt");
    link.release();
    await expect(mateBubble(page)).toHaveText(m.shellLastTurnInterrupted(), { timeout: 60_000 });
    link.hold("to the home");
    await pressKey(page.locator("[data-last-turn] [data-try-again]"), "Enter");
    await shoot(page, "try-again");
    link.release();
  } finally {
    await two.close();
  }
  throw new Error("Pictures kept.");
});

const hung = async () => {
  const two = await distantHome(() =>
    launchApp({ scenarios: [hangsOnce], withMockProvider: true, env: HOME }),
  );
  await resizeWindow(two.view.app, two.page, size);
  await promptInput(two.page).fill(HANGS_ONCE_WORDS);
  await promptInput(two.page).press("Enter");
  await expect(two.page.locator("[data-interrupt-firstmate]")).toBeVisible({ timeout: 60_000 });
  return two;
};

test("pictures of Try again in the open conversation", async () => {
  test.setTimeout(240_000);
  const two = await hung();
  const { page, link } = two;
  try {
    await promptInput(page).press("Control+c");
    await expect(mateBubble(page)).toHaveText(m.shellLastTurnInterrupted(), { timeout: 60_000 });
    await yourBubble(page).click();
    const again = conversation(page).locator("[data-try-again]");
    await expect(again).toBeVisible();
    link.hold("to the home");
    await pressKey(again, "Enter");
    await shoot(page, "try-again-conversation");
    link.release();
  } finally {
    await two.close();
  }
  throw new Error("Pictures kept.");
});

test("pictures of an interrupt that was not made", async () => {
  test.setTimeout(240_000);
  const two = await hung();
  const { page, link } = two;
  try {
    link.hold("to the home");
    await page.locator("[data-interrupt-firstmate]").click();
    await page.waitForTimeout(400);
    link.cut();
    link.release();
    await inReach(page);
    await page.waitForTimeout(3000);
    await shoot(page, "interrupt-not-made");
  } finally {
    await two.close();
  }
  throw new Error("Pictures kept.");
});

test("pictures of Start now", { tag: MAC_ONLY_TAG }, async () => {
  test.skip(process.platform !== "darwin", "only a Mac reads a memory pressure level");
  test.setTimeout(300_000);
  const two = await distantHome(() =>
    launchShortOnMemory("infinitary-start-now-pictures-", "warning", [heldCrewReport], (dir) => {
      const crew = seedGrokCrew(dir);
      return { ...crew, env: { ...crew.env, ...HOME } };
    }),
  );
  const { home, page, link } = two;
  try {
    await resizeWindow(two.view.app, page, size);
    const ask = (name: string) => askForRead(home, `${name}: ${HELD_CREW_PROMPT_MARKER} in ${PROJECT}`);
    await expectState(await ask("Chart the harbour"), "started");
    const second = await ask("Sound the channel");
    await expect
      .poll(async () => (await second.detail()).queueWait?.startNow?.short, { timeout: 90_000 })
      .toBe("warning");
    await pressWindowKey(two.view.app, "b", ["meta"]);
    await expect(boardEntry(page)).toBeVisible();
    await pressInBoard(boardViewTab(page, "board"));
    await expect(boardTile(page, second.key)).toHaveAttribute("data-board-lane", "queued");
    await boardMove(page, second.key, "start");
    await page.keyboard.press("Enter");
    const asking = boardConfirm(page, second.key);
    await expect(asking.card).toBeVisible();
    link.hold("to the home");
    await pressKey(asking.go, "Enter");
    await shoot(page, "start-now-tile");
    link.release();
    await expectState(second, "started");
    const third = await ask("Mark the shoal");
    await expect
      .poll(async () => (await third.detail()).queueWait?.startNow?.short, { timeout: 90_000 })
      .toBe("warning");
    await openRecord(page, third.key, (await third.detail()).id);
    await recordBarButton(page, "next").click();
    link.hold("to the home");
    await recordCard(page).locator("[data-record-start-anyway-confirm]").click();
    await shoot(page, "start-now");
    link.release();
  } finally {
    await two.close();
  }
  throw new Error("Pictures kept.");
});
