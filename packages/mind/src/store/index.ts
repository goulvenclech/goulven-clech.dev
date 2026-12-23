/**
 * The review log on this device, and its sync with the others. Append what the
 * engine returns, then sync when it suits the screen: on load, and when a
 * lesson ends or the page is hidden. When `sync` reports `pulled`, read the log
 * again and replay it.
 */
export { appendEntries, pendingCount, readLog } from "./logStore"
export {
	requestSyncToken,
	sync,
	syncToken,
	takeAbandoned,
	type AuthResult,
	type SyncResult,
} from "./sync"
