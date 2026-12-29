import { execSync } from "node:child_process";
import { appendFileSync, mkdirSync } from "node:fs";
import { expect, type Page, test } from "@playwright/test";
import { scratchDir } from "../helpers/scratchDirs";
import { send } from "./forgeSigninFixtures";
import { type LaunchedApp, launchApp } from "./launch";
import { resizeWindow } from "./layout";
import { MOCK_FM_CHAT_TEXT, MOCK_FM_DONE_TEXT } from "./mockProvider";
import { seedClockPanels } from "./personalFixtures";
import { heroShot, windowShot } from "./pictures";
import { expectRailsDrawn } from "./rails";
import { setThemeViaSettings } from "./theme";

const OUT = process.env.SHOT_DIR ?? "zz-shots";
const LOG =
  "/Users/kunchen/Library/Application Support/infinitary/crewmates/a8540964/temp/strip-shots.log";
const log = (line: string) => appendFileSync(LOG, `${line}\n`);
const PATCH = "tests/e2e/zz-strip.patch";

async function hold(page: Page, onZone: boolean) {
  await expectRailsDrawn(page);
  const header = page.locator('[data-side-panel="clock-0"] [data-panel-handle]');
  const from = await header.boundingBox();
  if (!from) throw new Error("no header");
  const start = { x: from.x + 24, y: from.y + from.height / 2 };
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x + 8, start.y + 8);
  const zone = page.locator("[data-panel-remove-zone]");
  await expect(zone).toBeVisible();
  const to = await zone.boundingBox();
  if (!to) throw new Error("no zone");
  await page.mouse.move(to.x + to.width / 2, to.y - 200, { steps: 12 });
  if (onZone) {
    await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 8 });
    await expect(zone).toHaveAttribute("data-lit", "");
  }
  await page.waitForTimeout(300);
  return { zone, to };
}

async function letGo(page: Page, to: { x: number; y: number; width: number }) {
  await page.mouse.move(to.x + to.width / 2, to.y - 200, { steps: 8 });
  await page.mouse.up();
  await expect(page.locator("[data-panel-remove-zone]")).toHaveCount(0);
}

async function session(state: "before" | "after") {
  const userDataDir = scratchDir("infinitary-strip-shots-");
  seedClockPanels(userDataDir, [{ title: "Tokyo", zone: "Asia/Tokyo" }]);
  const launched: LaunchedApp = await launchApp({ userDataDir, withMockProvider: true });
  try {
    const { page, app } = launched;
    await resizeWindow(app, page, { width: 1120, height: 690 });
    await expect(page.locator('[data-side-panel^="clock-"]')).toHaveCount(1, { timeout: 30_000 });
    await send(page, "How is the crew doing today?");
    await expect(page.getByText(MOCK_FM_CHAT_TEXT).first()).toBeVisible({ timeout: 30_000 });
    await send(page, "Anything waiting on me before lunch?");
    await expect(page.getByText(MOCK_FM_DONE_TEXT).first()).toBeVisible({ timeout: 30_000 });
    for (const theme of ["dark", "light"] as const) {
      await setThemeViaSettings(page, theme);
      await page.waitForTimeout(800);
      for (const lit of [false, true]) {
        const { zone, to } = await hold(page, lit);
        await windowShot(page, `${OUT}/strip-${lit ? "lit" : "waiting"}-${theme}-${state}.png`);
        const fill = await zone.evaluate((el) => getComputedStyle(el).backgroundColor);
        log(`${state} ${theme} ${lit ? "lit" : "waiting"} fill: ${fill}`);
        await letGo(page, to);
      }
    }
    if (state === "after") {
      const { zone, to } = await hold(page, true);
      const prompt = page.locator("[data-voice-input-shell]").first();
      const reply = page.getByText(MOCK_FM_DONE_TEXT).last();
      await heroShot(app, page, {
        region: zone,
        anchors: [prompt, reply],
        name: "remove-strip-solid",
        dir: OUT,
      });
      await letGo(page, to);
    }
  } finally {
    await launched.close();
  }
}

function journey(state: string) {
  try {
    const out = execSync(
      "pnpm exec playwright test tests/e2e/panels-remove.spec.ts --no-deps --reporter=line --retries=0 2>&1",
      { encoding: "utf8" },
    );
    log(`journey ${state}: passed\n${out.split("\n").slice(-8).join("\n")}`);
  } catch (error) {
    const out = String((error as { stdout?: string }).stdout ?? error);
    log(`journey ${state}: failed\n${out.split("\n").slice(-40).join("\n")}`);
  }
}

test("strip shots", async () => {
  test.setTimeout(40 * 60_000);
  mkdirSync(OUT, { recursive: true });
  await session("before");
  journey("before");
  execSync(`git apply "${PATCH}"`, { stdio: "inherit" });
  execSync("pnpm build", { stdio: "ignore" });
  await session("after");
  journey("after");
});
