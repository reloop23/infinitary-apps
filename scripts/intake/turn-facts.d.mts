import type { Basic } from "./outside.mjs";
import type { TurnFacts } from "./whose-turn.mjs";
/** What a pull request's own scripts ask of it beside whose turn it is. */
export type PullFacts = {
  base: string;
  /** Whether its author allows edits by maintainers. */
  maintainerEdits: boolean;
  /** GitHub's kind of account that owns the copy of the project it comes from; null once that copy is gone. */
  forkOwner: string | null;
  /** Whether both required checks passed on its newest version. */
  requiredPass: boolean;
  /** Whether a review passed its newest version and nobody who can write took that back. */
  passed: boolean;
  /** Whether someone who can write approved its newest version. */
  approved: boolean;
  /** Each comment of the two scripts that ask about a version or give it back (./outside.mjs). */
  scripted: readonly { sha: string; asks: Basic[]; at: number }[];
};
export type TurnItem = { number: number; labels: string[]; head: string | null; pull?: PullFacts; facts: TurnFacts };
export type Points = { spent: number; left: number | null };
/** The reaction that sets an author's comment aside as answering nothing. */
export const SET_ASIDE: "+1";
export const PAGE: Readonly<{ issues: number; pullRequests: number }>;
export function writers(script: { github: unknown; owner: string; repo: string }): (login: string) => Promise<boolean>;
export function turnReader(script: { github: unknown; owner: string; repo: string; crewmateLine?: string }): {
  open(scope?: { pullsOnly?: boolean }): Promise<{
    items: TurnItem[];
    /** The items GitHub refused a read of. */
    failed: { number: number; why: string }[];
    points: Points;
  }>;
  one(number: number): Promise<TurnItem | null>;
};
