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
