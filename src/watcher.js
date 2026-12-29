import { ChessNotesPosition } from "./position.js";

// Exported so the tests can use them rather than repeat their values.
export const LOG_PREFIX = "[chess-notes]";
export const SETTLE_MS = 150; // wait this long after the last change before reading
export const RETRY_MS = 250; // if the board couldn't be read, try again after this
export const MAX_RETRIES = 8;

/**
 * A new watcher, not yet started. Once started, it watches the page for board
 * changes and logs the position each time it settles. It writes only to the
 * browser console.
 *
 * The site is a single-page app, so the board can appear, disappear or be
 * replaced without the page reloading. We therefore watch the whole page
 * rather than one board element.
 */
export function createWatcher() {
  let lastPlacement = null;
  let lastFindReason = null; // why findBoard last failed, null once a board is found
  let timer = null;
  let retries = 0;
  let started = false;
  let stopped = false; // a stopped watcher can't be started again

  function scheduleRead(delay) {
    clearTimeout(timer);
    timer = setTimeout(readNow, delay);
  }

  function readNow() {
    const found = ChessNotesPosition.findBoard();
    if (!found.ok) {
      lastPlacement = null;
      // The page changes often, so log only when the reason changes.
      if (found.reason !== lastFindReason) {
        lastFindReason = found.reason;
        console.warn(LOG_PREFIX, "couldn't find the board:", found.reason);
      }
      return;
    }
    lastFindReason = null;

    const result = ChessNotesPosition.readBoard(found.board);

    if (!result.ok) {
      if (retries < MAX_RETRIES) {
        retries++;
        scheduleRead(RETRY_MS);
      } else {
        lastPlacement = null;
        console.warn(LOG_PREFIX, "couldn't read the board:", result.reason);
      }
      return;
    }

    retries = 0;
    if (result.placement !== lastPlacement) {
      lastPlacement = result.placement;
      const bottom = result.orientation === "black" ? "Black" : "White";
      console.log(LOG_PREFIX, "position:", result.placement, `(${bottom} at bottom)`);
    }
  }

  const observer = new MutationObserver(() => {
    retries = 0;
    scheduleRead(SETTLE_MS);
  });

  /**
   * Starts watching the page and reads the board straight away. A watcher
   * starts once: a second call is ignored with a warning, and a call after
   * stop throws an error.
   */
  function start() {
    if (stopped) {
      throw new Error("can't start again after stop");
    }
    if (started) {
      console.warn(LOG_PREFIX, "already started");
      return;
    }
    started = true;
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["style", "id", "class"],
    });
    console.log(LOG_PREFIX, "loaded");
    scheduleRead(0);
  }

  /**
   * Stops watching the page and cancels any read still waiting. It is safe to
   * call at any time and more than once, but the watcher can't be started
   * again afterwards.
   */
  function stop() {
    stopped = true;
    observer.disconnect();
    clearTimeout(timer);
  }

  return { start, stop, scheduleRead, internals: { readNow } }; // internals are for testing
}
