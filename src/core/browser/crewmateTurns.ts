/**
 * One command a task's crewmate asked of its browser, until it is answered.
 * `ends` marks one a stop may cut short, since it leaves nothing behind: an
 * open or a read. An action on the page or a picture finishes first.
 */
export type CrewmateTurn = {
  readonly ends: boolean;
  /** The crewmate's stop came before this was answered, so it does nothing more. */
  stopped: () => boolean;
};

type Held = CrewmateTurn & { running: boolean; stop: () => void; cut: () => void };

/** Puts a command's work on its task's queue. */
type Wait<T> = (work: () => Promise<T>) => Promise<T>;

/** What a crewmate's stop found: whether it ended a command, and whether that one was running. */
export type StopFound = { ended: boolean; now: boolean };

/**
 * The commands of each task's crewmate in the order it asked, so its stop
 * never waits behind an open that hangs (docs/task-browser.md, "What a
 * crewmate has"). They share the task's queue with the captain's own steps,
 * which a stop never overtakes.
 */
export class CrewmateTurns {
  private readonly held = new Map<string, Set<Held>>();

  /**
   * Ask one command. `wait` puts its work on the task's queue; `cut` is what
   * it answers when a stop ends it first, given whether it had begun.
   */
  ask<T>(
    taskId: string,
    ends: boolean,
    wait: Wait<T>,
    work: () => Promise<T>,
    cut: (begun: boolean) => T,
  ): Promise<T> {
    return this.hold(taskId, ends, wait, (_turn, inOrder) => inOrder(work), cut);
  }

  /**
   * Ask an open, whose work does some of itself before and after its place on
   * the queue: it runs what must wait its turn through `inOrder`.
   */
  open<T>(
    taskId: string,
    wait: Wait<T>,
    work: (turn: CrewmateTurn, inOrder: Wait<T>) => Promise<T>,
    cut: (begun: boolean) => T,
  ): Promise<T> {
    return this.hold(taskId, true, wait, work, cut);
  }

  private async hold<T>(
    taskId: string,
    ends: boolean,
    wait: Wait<T>,
    work: (turn: CrewmateTurn, inOrder: Wait<T>) => Promise<T>,
    cut: (begun: boolean) => T,
  ): Promise<T> {
    let stopped = false;
    let begun = false;
    let release = (): void => undefined;
    const released = new Promise<void>((resolve) => {
      release = resolve;
    });
    const turn: Held = {
      ends,
      running: false,
      stopped: () => stopped,
      stop: () => {
        stopped = true;
      },
      cut: () => release(),
    };
    const turns = this.held.get(taskId) ?? new Set();
    this.held.set(taskId, turns.add(turn));
    const inOrder: Wait<T> = (run) =>
      wait(async () => {
        if (stopped) return cut(false);
        turn.running = true;
        begun = true;
        const doing = run();
        // Cut short, its outcome has no one left to tell.
        doing.catch(() => undefined);
        try {
          return await Promise.race([doing, released.then(() => cut(true))]);
        } finally {
          turn.running = false;
        }
      });
    try {
      const done = await work(turn, inOrder);
      return stopped ? cut(begun) : done;
    } finally {
      turns.delete(turn);
      if (turns.size === 0 && this.held.get(taskId) === turns) this.held.delete(taskId);
    }
  }

  /**
   * The crewmate's stop: every command asked before it ends, but one already
   * running that must finish. `now` is whether the running one is ended, so
   * the stop need not wait for the queue.
   */
  stop(taskId: string): StopFound {
    const found = { ended: false, now: false };
    for (const turn of this.held.get(taskId) ?? []) {
      if (turn.running && !turn.ends) continue;
      turn.stop();
      found.ended = true;
      if (turn.running) found.now = true;
    }
    return found;
  }

  /** The browser a stopped command was using is gone: it is answered without waiting for its page. */
  release(taskId: string): void {
    for (const turn of this.held.get(taskId) ?? []) if (turn.stopped()) turn.cut();
  }
}
