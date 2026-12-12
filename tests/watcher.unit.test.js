import { describe, test, expect, vi, afterEach } from "vitest";
import { ChessNotesPosition } from "../src/position.js";
import { createWatcher } from "../src/watcher.js";

/*
 * Unit tests for the watcher in src/watcher.js. Each test makes its own
 * watcher, without starting it. A read shows up as a call to findBoard,
 * which the tests replace so nothing on the page is read.
 */

let watcher = null; // the watcher the current test made

afterEach(() => {
  watcher?.stop();
  watcher = null;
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
