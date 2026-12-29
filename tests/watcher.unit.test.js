import { describe, test, expect, vi, afterEach } from "vitest";
import { ChessNotesPosition } from "../src/position.js";
import {
  createWatcher,
  LOG_PREFIX,
  SETTLE_MS,
  RETRY_MS,
  MAX_RETRIES,
} from "../src/watcher.js";

/*
 * Unit tests for the watcher in src/watcher.js. Each test makes its own
 * watcher, without starting it. A read shows up as a call to findBoard,
 * which the tests replace so nothing on the page is read.
 */

let watcher = null; // the watcher the current test made

afterEach(() => {
  watcher?.stop();
  watcher = null;
  document.body.replaceChildren(); // remove anything the test added to the page
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("scheduleRead", () => {
  test("a new call replaces the read still waiting", () => {
    vi.useFakeTimers();
    const findBoard = vi
      .spyOn(ChessNotesPosition, "findBoard")
      .mockReturnValue({ ok: false, reason: "no board" });
    vi.spyOn(console, "warn").mockImplementation(() => {});
    watcher = createWatcher();

    watcher.scheduleRead(100);
    watcher.scheduleRead(200);

    vi.advanceTimersByTime(199);
    expect(findBoard).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1);
    expect(findBoard).toHaveBeenCalledTimes(1);
  });
});

describe("stop", () => {
  test("cancels the read still waiting", () => {
    vi.useFakeTimers();
    const findBoard = vi
      .spyOn(ChessNotesPosition, "findBoard")
      .mockReturnValue({ ok: false, reason: "no board" });
    watcher = createWatcher(); // not started, so not watching the page

    watcher.scheduleRead(100);
    watcher.stop();

    vi.advanceTimersByTime(100);
    expect(findBoard).not.toHaveBeenCalled();
  });

  test("a page change after stop doesn't lead to a read", async () => {
    vi.useFakeTimers();
    const findBoard = vi
      .spyOn(ChessNotesPosition, "findBoard")
      .mockReturnValue({ ok: false, reason: "no board" });
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});
    watcher = createWatcher();
    watcher.start();
    await vi.advanceTimersByTimeAsync(0); // the first read, so none is waiting
    expect(findBoard).toHaveBeenCalledTimes(1);

    watcher.stop();
    document.body.appendChild(document.createElement("div"));

    // Async, so a MutationObserver callback would get its chance to run.
    await vi.advanceTimersByTimeAsync(1000);
    expect(findBoard).toHaveBeenCalledTimes(1);
  });
});

describe("start", () => {
  // The waits use advanceTimersByTimeAsync, so the MutationObserver callback
  // gets its chance to run.

  /**
   * Switches to fake timers, replaces findBoard and silences the console,
   * then makes a watcher and starts it. Anything the test needs on the page
   * before start goes in first.
   */
  function startWatcher() {
    vi.useFakeTimers();
    const findBoard = vi
      .spyOn(ChessNotesPosition, "findBoard")
      .mockReturnValue({ ok: false, reason: "no board" });
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});
    watcher = createWatcher();
    watcher.start();
    return { findBoard, log };
  }

  test("reads the board straight away", async () => {
    const { findBoard } = startWatcher();

    await vi.advanceTimersByTimeAsync(0);
    expect(findBoard).toHaveBeenCalledTimes(1);
  });

  test("logs that it has loaded", () => {
    const { log } = startWatcher();

    expect(log).toHaveBeenCalledTimes(1);
    expect(log).toHaveBeenCalledWith(LOG_PREFIX, "loaded");
  });

  test("a page change leads to a read SETTLE_MS later", async () => {
    const { findBoard } = startWatcher();
    await vi.advanceTimersByTimeAsync(0); // the first read

    document.body.appendChild(document.createElement("div"));

    await vi.advanceTimersByTimeAsync(SETTLE_MS - 1);
    expect(findBoard).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(findBoard).toHaveBeenCalledTimes(2);
  });

  test("a burst of changes leads to one read", async () => {
    const { findBoard } = startWatcher();
    await vi.advanceTimersByTimeAsync(0); // the first read

    document.body.appendChild(document.createElement("div"));
    await vi.advanceTimersByTimeAsync(SETTLE_MS - 1); // just before the read
    document.body.appendChild(document.createElement("div"));
    await vi.advanceTimersByTimeAsync(SETTLE_MS);

    expect(findBoard).toHaveBeenCalledTimes(2);
  });

  for (const [attribute, value] of [
    ["style", "color: red"],
    ["id", "changed"],
    ["class", "changed"],
  ]) {
    test(`a change to ${attribute} leads to a read`, async () => {
      const element = document.body.appendChild(document.createElement("div"));
      const { findBoard } = startWatcher();
      await vi.advanceTimersByTimeAsync(0); // the first read

      element.setAttribute(attribute, value);
      await vi.advanceTimersByTimeAsync(SETTLE_MS);

      expect(findBoard).toHaveBeenCalledTimes(2);
    });
  }

  test("a change to another attribute doesn't lead to a read", async () => {
    const element = document.body.appendChild(document.createElement("div"));
    const { findBoard } = startWatcher();
    await vi.advanceTimersByTimeAsync(0); // the first read

    element.setAttribute("data-test", "changed");
    await vi.advanceTimersByTimeAsync(SETTLE_MS);

    expect(findBoard).toHaveBeenCalledTimes(1);
  });

  test("a change deep inside the page leads to a read SETTLE_MS later", async () => {
    const inner = document.createElement("div");
    document.body.appendChild(document.createElement("div")).appendChild(inner);
    const { findBoard } = startWatcher();
    await vi.advanceTimersByTimeAsync(0); // the first read

    inner.appendChild(document.createElement("div"));

    await vi.advanceTimersByTimeAsync(SETTLE_MS - 1);
    expect(findBoard).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(findBoard).toHaveBeenCalledTimes(2);
  });
});

describe("readNow", () => {
  /**
   * Switches to fake timers and silences the console, then makes a watcher
   * without starting it. Each test sets what findBoard and readBoard return.
   */
  function makeWatcher() {
    vi.useFakeTimers();
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    watcher = createWatcher();
    return { log, warn };
  }

  test("warns when it can't find the board", () => {
    const { warn } = makeWatcher();
    vi.spyOn(ChessNotesPosition, "findBoard")
      .mockReturnValue({ ok: false, reason: "no board found" });

    watcher.internals.readNow();

    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith(LOG_PREFIX, "couldn't find the board:", "no board found");
  });

  test("doesn't read when it can't find the board", () => {
    makeWatcher();
    vi.spyOn(ChessNotesPosition, "findBoard")
      .mockReturnValue({ ok: false, reason: "found 5 boards" });
    const readBoard = vi.spyOn(ChessNotesPosition, "readBoard");

    watcher.internals.readNow();

    expect(readBoard).not.toHaveBeenCalled();
  });

  test("doesn't retry when it can't find the board", () => {
    makeWatcher();
    const findBoard = vi.spyOn(ChessNotesPosition, "findBoard")
      .mockReturnValue({ ok: false, reason: "found 2 boards" });

    watcher.internals.readNow();
    vi.advanceTimersByTime(RETRY_MS); // so a retry, if there were one, would happen

    expect(findBoard).toHaveBeenCalledTimes(1);
  });

  test("warns once when it can't find the board for the same reason twice", () => {
    const { warn } = makeWatcher();
    vi.spyOn(ChessNotesPosition, "findBoard")
      .mockReturnValue({ ok: false, reason: "found 3 boards" });

    watcher.internals.readNow();
    watcher.internals.readNow();

    expect(warn).toHaveBeenCalledTimes(1);
  });

  test("warns again when it can't find the board for a new reason", () => {
    const { warn } = makeWatcher();
    vi.spyOn(ChessNotesPosition, "findBoard")
      .mockReturnValueOnce({ ok: false, reason: "no board found" })
      .mockReturnValueOnce({ ok: false, reason: "found 2 boards" });

    watcher.internals.readNow();
    watcher.internals.readNow();

    expect(warn.mock.calls).toEqual([
      [LOG_PREFIX, "couldn't find the board:", "no board found"],
      [LOG_PREFIX, "couldn't find the board:", "found 2 boards"],
    ]);
  });

  test("warns again for the same reason after the board was found", () => {
    const { warn } = makeWatcher();
    vi.spyOn(ChessNotesPosition, "findBoard")
      .mockReturnValueOnce({ ok: false, reason: "found 4 boards" })
      .mockReturnValueOnce({ ok: true, board: document.createElement("div") })
      .mockReturnValueOnce({ ok: false, reason: "found 4 boards" });
    vi.spyOn(ChessNotesPosition, "readBoard").mockReturnValue({
      ok: true,
      placement: "rnbqkbnr/pppppppp/8/8/8/5N2/PPPPPPPP/RNBQKB1R",
      orientation: "white",
    });

    watcher.internals.readNow();
    watcher.internals.readNow();
    watcher.internals.readNow();

    expect(warn.mock.calls).toEqual([
      [LOG_PREFIX, "couldn't find the board:", "found 4 boards"],
      [LOG_PREFIX, "couldn't find the board:", "found 4 boards"],
    ]);
  });

  test("reads the board it found", () => {
    makeWatcher();
    const board = document.createElement("div");
    vi.spyOn(ChessNotesPosition, "findBoard").mockReturnValue({ ok: true, board });
    const readBoard = vi.spyOn(ChessNotesPosition, "readBoard").mockReturnValue({
      ok: true,
      placement: "rnbqkbnr/pppp1ppp/8/4p3/8/8/PPPPPPPP/RNBQKBNR",
      orientation: "white",
    });

    watcher.internals.readNow();

    expect(readBoard).toHaveBeenCalledTimes(1);
    expect(readBoard.mock.calls[0][0]).toBe(board);
  });

  test("logs the position", () => {
    const { log } = makeWatcher();
    vi.spyOn(ChessNotesPosition, "findBoard")
      .mockReturnValue({ ok: true, board: document.createElement("div") });
    vi.spyOn(ChessNotesPosition, "readBoard").mockReturnValue({
      ok: true,
      placement: "rnbqkbnr/pppppppp/8/8/3P4/8/PPP1PPPP/RNBQKBNR",
      orientation: "white",
    });

    watcher.internals.readNow();

    expect(log).toHaveBeenCalledTimes(1);
    expect(log).toHaveBeenCalledWith(
      LOG_PREFIX,
      "position:",
      "rnbqkbnr/pppppppp/8/8/3P4/8/PPP1PPPP/RNBQKBNR",
      "(White at bottom)",
    );
  });

  test("logs the position with Black at the bottom", () => {
    const { log } = makeWatcher();
    vi.spyOn(ChessNotesPosition, "findBoard")
      .mockReturnValue({ ok: true, board: document.createElement("div") });
    vi.spyOn(ChessNotesPosition, "readBoard").mockReturnValue({
      ok: true,
      placement: "rnbqkbnr/pp1ppppp/8/2p5/4P3/8/PPPP1PPP/RNBQKBNR",
      orientation: "black",
    });

    watcher.internals.readNow();

    expect(log).toHaveBeenCalledTimes(1);
    expect(log).toHaveBeenCalledWith(
      LOG_PREFIX,
      "position:",
      "rnbqkbnr/pp1ppppp/8/2p5/4P3/8/PPPP1PPP/RNBQKBNR",
      "(Black at bottom)",
    );
  });

  test("doesn't log the same position twice", () => {
    const { log } = makeWatcher();
    vi.spyOn(ChessNotesPosition, "findBoard")
      .mockReturnValue({ ok: true, board: document.createElement("div") });
    vi.spyOn(ChessNotesPosition, "readBoard").mockReturnValue({
      ok: true,
      placement: "rnbqkbnr/pppppppp/8/8/2P5/8/PP1PPPPP/RNBQKBNR",
      orientation: "white",
    });

    watcher.internals.readNow();
    watcher.internals.readNow();

    expect(log).toHaveBeenCalledTimes(1);
  });

  test("logs a new position", () => {
    const { log } = makeWatcher();
    vi.spyOn(ChessNotesPosition, "findBoard")
      .mockReturnValue({ ok: true, board: document.createElement("div") });
    vi.spyOn(ChessNotesPosition, "readBoard")
      .mockReturnValueOnce({
        ok: true,
        placement: "rnbqkbnr/pppppppp/8/8/8/6P1/PPPPPP1P/RNBQKBNR",
        orientation: "white",
      })
      .mockReturnValueOnce({
        ok: true,
        placement: "rnbqkbnr/pppppp1p/6p1/8/8/6P1/PPPPPP1P/RNBQKBNR",
        orientation: "white",
      });

    watcher.internals.readNow();
    watcher.internals.readNow();

    expect(log.mock.calls).toEqual([
      [LOG_PREFIX, "position:", "rnbqkbnr/pppppppp/8/8/8/6P1/PPPPPP1P/RNBQKBNR", "(White at bottom)"],
      [LOG_PREFIX, "position:", "rnbqkbnr/pppppp1p/6p1/8/8/6P1/PPPPPP1P/RNBQKBNR", "(White at bottom)"],
    ]);
  });

  test("logs the same position again after the board was lost", () => {
    const { log } = makeWatcher();
    const board = document.createElement("div");
    vi.spyOn(ChessNotesPosition, "findBoard")
      .mockReturnValueOnce({ ok: true, board })
      .mockReturnValueOnce({ ok: false, reason: "no board found" })
      .mockReturnValueOnce({ ok: true, board });
    vi.spyOn(ChessNotesPosition, "readBoard").mockReturnValue({
      ok: true,
      placement: "rnbqkbnr/pppppppp/8/8/8/1P6/P1PPPPPP/RNBQKBNR",
      orientation: "white",
    });

    watcher.internals.readNow();
    watcher.internals.readNow();
    watcher.internals.readNow();

    expect(log.mock.calls).toEqual([
      [LOG_PREFIX, "position:", "rnbqkbnr/pppppppp/8/8/8/1P6/P1PPPPPP/RNBQKBNR", "(White at bottom)"],
      [LOG_PREFIX, "position:", "rnbqkbnr/pppppppp/8/8/8/1P6/P1PPPPPP/RNBQKBNR", "(White at bottom)"],
    ]);
  });

  test("retries a failed read RETRY_MS later", () => {
    makeWatcher();
    vi.spyOn(ChessNotesPosition, "findBoard")
      .mockReturnValue({ ok: true, board: document.createElement("div") });
    const readBoard = vi.spyOn(ChessNotesPosition, "readBoard")
      .mockReturnValue({ ok: false, reason: "no pieces found" });

    watcher.internals.readNow();

    vi.advanceTimersByTime(RETRY_MS - 1);
    expect(readBoard).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1);
    expect(readBoard).toHaveBeenCalledTimes(2);
  });

  test("doesn't warn while retries remain", () => {
    const { warn } = makeWatcher();
    vi.spyOn(ChessNotesPosition, "findBoard")
      .mockReturnValue({ ok: true, board: document.createElement("div") });
    vi.spyOn(ChessNotesPosition, "readBoard")
      .mockReturnValue({ ok: false, reason: "two pieces on e4" });

    watcher.internals.readNow();
    vi.advanceTimersByTime(MAX_RETRIES * RETRY_MS - 1);

    expect(warn).not.toHaveBeenCalled();
  });

  test("warns once the retries run out", () => {
    const { warn } = makeWatcher();
    vi.spyOn(ChessNotesPosition, "findBoard")
      .mockReturnValue({ ok: true, board: document.createElement("div") });
    const readBoard = vi.spyOn(ChessNotesPosition, "readBoard")
      .mockReturnValue({ ok: false, reason: "can't tell which way up the board is" });

    watcher.internals.readNow();
    vi.advanceTimersByTime(MAX_RETRIES * RETRY_MS);
    vi.advanceTimersByTime(RETRY_MS); // so a further retry, if there were one, would happen

    expect(readBoard).toHaveBeenCalledTimes(MAX_RETRIES + 1);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith(
      LOG_PREFIX,
      "couldn't read the board:",
      "can't tell which way up the board is",
    );
  });

  test("a read that works resets the retries", () => {
    const { warn } = makeWatcher();
    vi.spyOn(ChessNotesPosition, "findBoard")
      .mockReturnValue({ ok: true, board: document.createElement("div") });
    const readBoard = vi.spyOn(ChessNotesPosition, "readBoard");
    for (let i = 0; i < MAX_RETRIES; i++) {
      readBoard.mockReturnValueOnce({ ok: false, reason: "piece N is between squares" });
    }
    readBoard
      .mockReturnValueOnce({
        ok: true,
        placement: "rnbqkbnr/pppppppp/8/8/8/2N5/PPPPPPPP/R1BQKBNR",
        orientation: "white",
      })
      .mockReturnValue({ ok: false, reason: "piece N is between squares" });

    watcher.internals.readNow();
    vi.advanceTimersByTime(MAX_RETRIES * RETRY_MS); // the last retry works
    watcher.internals.readNow();
    vi.advanceTimersByTime(MAX_RETRIES * RETRY_MS - 1); // just before its last retry

    expect(warn).not.toHaveBeenCalled();
  });

  test("a retry that works logs the position", () => {
    const { log, warn } = makeWatcher();
    vi.spyOn(ChessNotesPosition, "findBoard")
      .mockReturnValue({ ok: true, board: document.createElement("div") });
    vi.spyOn(ChessNotesPosition, "readBoard")
      .mockReturnValueOnce({ ok: false, reason: "no pieces found" })
      .mockReturnValueOnce({
        ok: true,
        placement: "rnbqkbnr/pppppppp/8/8/8/7N/PPPPPPPP/RNBQKB1R",
        orientation: "white",
      });

    watcher.internals.readNow();
    vi.advanceTimersByTime(RETRY_MS);

    expect(log).toHaveBeenCalledTimes(1);
    expect(log).toHaveBeenCalledWith(
      LOG_PREFIX,
      "position:",
      "rnbqkbnr/pppppppp/8/8/8/7N/PPPPPPPP/RNBQKB1R",
      "(White at bottom)",
    );
    expect(warn).not.toHaveBeenCalled();
  });

  test("logs the same position again after the retries run out", () => {
    const { log } = makeWatcher();
    vi.spyOn(ChessNotesPosition, "findBoard")
      .mockReturnValue({ ok: true, board: document.createElement("div") });
    const position = {
      ok: true,
      placement: "rnbqkbnr/pppppppp/8/8/8/P7/1PPPPPPP/RNBQKBNR",
      orientation: "white",
    };
    const readBoard = vi.spyOn(ChessNotesPosition, "readBoard").mockReturnValueOnce(position);
    for (let i = 0; i < MAX_RETRIES + 1; i++) {
      readBoard.mockReturnValueOnce({ ok: false, reason: "unknown piece \"X\" (id x1)" });
    }
    readBoard.mockReturnValueOnce(position);

    watcher.internals.readNow();
    watcher.internals.readNow();
    vi.advanceTimersByTime(MAX_RETRIES * RETRY_MS); // the retries run out
    watcher.internals.readNow();

    expect(log).toHaveBeenCalledTimes(2);
  });

  test("a retry finds the board again", () => {
    makeWatcher();
    const first = document.createElement("div");
    const second = document.createElement("div");
    vi.spyOn(ChessNotesPosition, "findBoard")
      .mockReturnValueOnce({ ok: true, board: first })
      .mockReturnValueOnce({ ok: true, board: second });
    const readBoard = vi.spyOn(ChessNotesPosition, "readBoard")
      .mockReturnValueOnce({ ok: false, reason: "two pieces on d5" })
      .mockReturnValueOnce({
        ok: true,
        placement: "rnbqkbnr/pppppppp/8/8/8/3P4/PPP1PPPP/RNBQKBNR",
        orientation: "white",
      });

    watcher.internals.readNow();
    vi.advanceTimersByTime(RETRY_MS);

    expect(readBoard).toHaveBeenCalledTimes(2);
    expect(readBoard.mock.calls[1][0]).toBe(second);
  });

  test("a retry that works doesn't log the same position again", () => {
    const { log } = makeWatcher();
    vi.spyOn(ChessNotesPosition, "findBoard")
      .mockReturnValue({ ok: true, board: document.createElement("div") });
    const position = {
      ok: true,
      placement: "rnbqkbnr/pppppppp/8/8/8/7P/PPPPPPP1/RNBQKBNR",
      orientation: "white",
    };
    vi.spyOn(ChessNotesPosition, "readBoard")
      .mockReturnValueOnce(position)
      .mockReturnValueOnce({ ok: false, reason: "no pieces found" })
      .mockReturnValueOnce(position);

    watcher.internals.readNow();
    watcher.internals.readNow();
    vi.advanceTimersByTime(RETRY_MS);

    expect(log).toHaveBeenCalledTimes(1);
  });
});

describe("createWatcher", () => {
  // The waits use advanceTimersByTimeAsync, so the MutationObserver callback
  // gets its chance to run.

  /**
   * Switches to fake timers and silences the console. Each test makes its own
   * watchers and sets what findBoard and readBoard return.
   */
  function useFakes() {
    vi.useFakeTimers();
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    return { log, warn };
  }

  test("a new watcher doesn't read the board", async () => {
    useFakes();
    const findBoard = vi.spyOn(ChessNotesPosition, "findBoard")
      .mockReturnValue({ ok: false, reason: "no board found" });

    watcher = createWatcher();
    await vi.advanceTimersByTimeAsync(SETTLE_MS);

    expect(findBoard).not.toHaveBeenCalled();
  });

  test("a new watcher doesn't log anything", () => {
    const { log, warn } = useFakes();

    watcher = createWatcher();

    expect(log).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
  });

  test("a new watcher doesn't watch the page", async () => {
    useFakes();
    const findBoard = vi.spyOn(ChessNotesPosition, "findBoard")
      .mockReturnValue({ ok: false, reason: "found 2 boards" });

    watcher = createWatcher();
    document.body.appendChild(document.createElement("div"));
    await vi.advanceTimersByTimeAsync(SETTLE_MS);

    expect(findBoard).not.toHaveBeenCalled();
  });

  test("a page change resets the retries", async () => {
    const { warn } = useFakes();
    vi.spyOn(ChessNotesPosition, "findBoard")
      .mockReturnValue({ ok: true, board: document.createElement("div") });
    const readBoard = vi.spyOn(ChessNotesPosition, "readBoard")
      .mockReturnValue({ ok: false, reason: "no pieces found" });
    watcher = createWatcher();

    watcher.start();
    await vi.advanceTimersByTimeAsync(MAX_RETRIES * RETRY_MS); // the retries run out
    document.body.appendChild(document.createElement("div"));
    await vi.advanceTimersByTimeAsync(SETTLE_MS + MAX_RETRIES * RETRY_MS);

    expect(readBoard).toHaveBeenCalledTimes(2 * (MAX_RETRIES + 1));
    expect(warn.mock.calls).toEqual([
      [LOG_PREFIX, "couldn't read the board:", "no pieces found"],
      [LOG_PREFIX, "couldn't read the board:", "no pieces found"],
    ]);
  });

  test("a page change replaces a retry still waiting", async () => {
    useFakes();
    vi.spyOn(ChessNotesPosition, "findBoard")
      .mockReturnValue({ ok: true, board: document.createElement("div") });
    const readBoard = vi.spyOn(ChessNotesPosition, "readBoard")
      .mockReturnValueOnce({ ok: false, reason: "two pieces on f3" })
      .mockReturnValue({
        ok: true,
        placement: "rnbqkbnr/pppppppp/8/8/8/5P2/PPPPP1PP/RNBQKBNR",
        orientation: "white",
      });
    watcher = createWatcher();

    watcher.start();
    await vi.advanceTimersByTimeAsync(0); // the first read, which fails
    document.body.appendChild(document.createElement("div"));
    await vi.advanceTimersByTimeAsync(SETTLE_MS); // the read the page change scheduled
    expect(readBoard).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(RETRY_MS - SETTLE_MS); // when the retry was due
    expect(readBoard).toHaveBeenCalledTimes(2);
  });

  test("a retry waits longer than a page change", () => {
    // "a page change replaces a retry still waiting" relies on this: the page
    // change's read must come before the retry it replaces would have.
    expect(RETRY_MS).toBeGreaterThan(SETTLE_MS);
  });

  test("two watchers each log the position", () => {
    const { log } = useFakes();
    vi.spyOn(ChessNotesPosition, "findBoard")
      .mockReturnValue({ ok: true, board: document.createElement("div") });
    vi.spyOn(ChessNotesPosition, "readBoard").mockReturnValue({
      ok: true,
      placement: "rnbqkbnr/pppppppp/8/8/1P6/8/P1PPPPPP/RNBQKBNR",
      orientation: "white",
    });
    watcher = createWatcher();
    const other = createWatcher();

    watcher.internals.readNow();
    other.internals.readNow();

    expect(log.mock.calls).toEqual([
      [LOG_PREFIX, "position:", "rnbqkbnr/pppppppp/8/8/1P6/8/P1PPPPPP/RNBQKBNR", "(White at bottom)"],
      [LOG_PREFIX, "position:", "rnbqkbnr/pppppppp/8/8/1P6/8/P1PPPPPP/RNBQKBNR", "(White at bottom)"],
    ]);
  });

  test("stopping one watcher leaves the other's read waiting", () => {
    useFakes();
    const findBoard = vi.spyOn(ChessNotesPosition, "findBoard")
      .mockReturnValue({ ok: false, reason: "no board found" });
    watcher = createWatcher();
    const other = createWatcher();

    watcher.scheduleRead(SETTLE_MS);
    other.scheduleRead(SETTLE_MS);
    watcher.stop();
    vi.advanceTimersByTime(SETTLE_MS);

    expect(findBoard).toHaveBeenCalledTimes(1);
  });

  test("a second start warns", async () => {
    const { warn } = useFakes();
    vi.spyOn(ChessNotesPosition, "findBoard")
      .mockReturnValue({ ok: true, board: document.createElement("div") });
    vi.spyOn(ChessNotesPosition, "readBoard").mockReturnValue({
      ok: true,
      placement: "rnbqkbnr/pppppppp/8/8/6P1/8/PPPPPP1P/RNBQKBNR",
      orientation: "white",
    });
    watcher = createWatcher();

    watcher.start();
    await vi.advanceTimersByTimeAsync(0); // the first read
    watcher.start();

    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith(LOG_PREFIX, "already started");
  });

  test("a second start does nothing else", async () => {
    const { log } = useFakes();
    const findBoard = vi.spyOn(ChessNotesPosition, "findBoard")
      .mockReturnValue({ ok: false, reason: "found 3 boards" });
    watcher = createWatcher();

    watcher.start();
    await vi.advanceTimersByTimeAsync(0); // the first read
    watcher.start();
    await vi.advanceTimersByTimeAsync(SETTLE_MS);

    expect(log).toHaveBeenCalledTimes(1);
    expect(log).toHaveBeenCalledWith(LOG_PREFIX, "loaded");
    expect(findBoard).toHaveBeenCalledTimes(1);
  });

  test("stopping twice does no harm", async () => {
    useFakes();
    const findBoard = vi.spyOn(ChessNotesPosition, "findBoard")
      .mockReturnValue({ ok: false, reason: "found 4 boards" });
    watcher = createWatcher();

    watcher.start();
    await vi.advanceTimersByTimeAsync(0); // the first read
    watcher.stop();
    watcher.stop();
    document.body.appendChild(document.createElement("div"));
    await vi.advanceTimersByTimeAsync(SETTLE_MS);

    expect(findBoard).toHaveBeenCalledTimes(1);
  });

  test("starting again after stop throws an error", () => {
    useFakes();
    vi.spyOn(ChessNotesPosition, "findBoard")
      .mockReturnValue({ ok: false, reason: "no board found" });
    watcher = createWatcher();

    watcher.start();
    watcher.stop();

    expect(() => watcher.start()).toThrow(new Error("can't start again after stop"));
  });
});
