import { createWatcher } from "./watcher.js";

/**
 * The extension's entry point: starts the one watcher for the page (see
 * watcher.js).
 */
createWatcher().start();
