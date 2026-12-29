import { expect, type Locator, type Page } from "@playwright/test";
import { distantLink } from "../helpers/slowLink";
import { joinAsView } from "./joinView";
import type { LaunchedApp } from "./launch";

/**
 * Two apps on one computer, each with its own data, as two computers: the
 * second controls the first mate on the first through a link the journey
 * holds, cuts and slows (tests/helpers/slowLink.ts). A press made while the
 * link carries nothing can only be drawn by the window itself.
 */

export const HOME = { INFINITARY_DEVICE_NAME: "Mac mini" };
const VIEW = { INFINITARY_DEVICE_NAME: "MacBook Pro" };

/** `start` launches the home, and launches it again on its saved data after `without`. */
export async function distantHome(
  start: () => Promise<LaunchedApp>,
  link: { roundTripMs: number; loss?: number } = { roundTripMs: 0 },
) {
  const home = await start();
  let between: Awaited<ReturnType<typeof distantLink>> | undefined;
  try {
    const view = await joinAsView(home, VIEW, async (at) => {
      between = await distantLink(at, link);
      return between.at;
    });
    const through = between as unknown as Awaited<ReturnType<typeof distantLink>>;
    const two = {
      home,
      view,
      page: view.page,
      link: through,
      /** The first mate's computer goes, so no address of its answers, while `during` runs. */
      without: async (during: () => Promise<void>) => {
        await two.home.close();
        await during();
        two.home = await start();
      },
      close: async () => {
        through.release();
        await view.close();
        await through.close();
        await two.home.close();
      },
    };
    return two;
  } catch (error) {
    await between?.close();
    await home.close();
    throw error;
  }
}

export const inReach = (page: Page) =>
  expect(page.locator("[data-remote-control]")).toHaveAttribute("data-freshness", "live", {
    timeout: 30_000,
  });

export const outOfReach = (page: Page) =>
  expect(page.locator("[data-remote-control]")).toHaveAttribute("data-freshness", "out-of-reach");

/**
 * How often the window's link came back after a drop. A short drop leaves the
 * window reading "live" throughout, though a press made before the link is back
 * is refused.
 */
export const timesBack = (page: Page) =>
  page.evaluate(async () => {
    const mac = await window.infinitary.devices.thisMac();
    return mac.role === "view" ? (mac.linkBack ?? 0) : 0;
  });

/** Past any press's budget by far: a press not drawn by then is not coming. */
const NEVER_DRAWN_MS = 5_000;

/**
 * Ms from `root`'s page hearing the press to the frame it draws the press in:
 * `selector` found there, or with `gone` no longer found. `root` is the
 * `:root` of the window or of the panel frame the person presses and watches.
 * `hears` is the event that is the press; a drag's is its release.
 */
export async function drawnAfter(
  root: Locator,
  drawn: { selector: string; gone?: true },
  press: () => Promise<void>,
  hears: "press" | "release" = "press",
): Promise<number> {
  const waited = await root.evaluateHandle(
    (html, { selector, gone, kinds }) => {
      const view = html.ownerDocument.defaultView as Window;
      const found = () => html.querySelector(selector) !== null;
      if (found() !== gone)
        throw new Error(`${selector} is ${gone ? "not drawn" : "already drawn"} before the press`);
      return {
        after: new Promise<number>((resolve) => {
          const heard = (event: Event) => {
            for (const kind of kinds) view.removeEventListener(kind, heard, true);
            const look = () =>
              found() === gone
                ? view.requestAnimationFrame(look)
                : resolve(view.performance.now() - event.timeStamp);
            view.requestAnimationFrame(look);
          };
          for (const kind of kinds) view.addEventListener(kind, heard, true);
        }),
      };
    },
    {
      selector: drawn.selector,
      gone: drawn.gone === true,
      kinds: hears === "press" ? ["click", "keydown"] : ["pointerup"],
    },
  );
  await press();
  return waited.evaluate(
    ({ after }, { selector, gone, limit }) =>
      Promise.race([
        after,
        new Promise<never>((_, reject) => {
          const what = `${selector} ${gone ? "still drawn" : "not drawn"}`;
          setTimeout(() => reject(new Error(`${what} ${limit} ms after the press`)), limit);
        }),
      ]),
    { selector: drawn.selector, gone: drawn.gone === true, limit: NEVER_DRAWN_MS },
  );
}
