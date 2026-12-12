// Loading a task's chat (#1322): what a failed load reports, and which chats load again after a reconnect.

/** The line for the client error log (web/errors.ts) when a chat did not load. */
export function chatLoadError(taskId: string, message: string): string {
  return `Chat ${taskId} did not load: ${message}`;
}

/**
 * The chats to load again when the connection is back: the loaded ones (events may have come while offline), the
 * open one and the ones whose load failed (they have no events yet, so they are not among the loaded). Each once.
 */
export function reloadOnReconnect(loaded: string[], open: string | null | undefined, failed: string[]): string[] {
  return [...new Set([...(open ? [open] : []), ...loaded, ...failed])];
}
