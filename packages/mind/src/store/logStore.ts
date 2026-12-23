import { logEntrySchema, type LogEntry } from "$src/log/schema"

/**
 * IndexedDB adapter for the append-only log, the only persisted runtime
 * state. There is no update or delete: a correction is itself an entry,
 * applied by whoever replays the log.
 */

const DB_NAME = "mind"
const DB_VERSION = 1
const STORE = "log"
/** Entry id → how many times the server refused it. */
const OUTBOX = "outbox"

function result<T>(request: IDBRequest<T>): Promise<T> {
	return new Promise((resolve, reject) => {
		request.onsuccess = () => resolve(request.result)
		request.onerror = () => reject(request.error)
	})
}

function settled(transaction: IDBTransaction): Promise<void> {
	return new Promise((resolve, reject) => {
		transaction.oncomplete = () => resolve()
		// Not `onerror`: it fires before `transaction.error` is set, and an
		// unhandled request error always ends in an abort.
		transaction.onabort = () => reject(transaction.error)
	})
}

async function withDatabase<T>(
	use: (db: IDBDatabase) => Promise<T>,
): Promise<T> {
	const request = indexedDB.open(DB_NAME, DB_VERSION)
	request.onupgradeneeded = () => {
		request.result.createObjectStore(STORE, { keyPath: "id" })
		request.result.createObjectStore(OUTBOX)
	}
	const db = await result(request)
	try {
		return await use(db)
	} finally {
		db.close()
	}
}

/**
 * At most once per page load: Firefox surfaces persist() as a permission
 * prompt, and a dismissed one would otherwise reappear on every answer.
 */
let persistenceRequested = false
function requestPersistenceOnce(): void {
	if (persistenceRequested) return
	persistenceRequested = true
	void globalThis.navigator?.storage?.persist?.().catch(() => {})
}

/** New local entries only: a reused id fails loudly. Queued for push. */
export async function appendEntries(
	entries: readonly LogEntry[],
): Promise<void> {
	// Validate where data enters storage, so a UI bug can't poison the log.
	const parsed = entries.map((entry) => logEntrySchema.parse(entry))
	requestPersistenceOnce()
	await withDatabase(async (db) => {
		const transaction = db.transaction([STORE, OUTBOX], "readwrite")
		for (const entry of parsed) {
			transaction.objectStore(STORE).add(entry)
			transaction.objectStore(OUTBOX).put(0, entry.id)
		}
		await settled(transaction)
	})
}

/**
 * Union by id, returning how many entries were new. Nothing is queued for
 * push: merged entries only ever come from a pull, so they are already
 * upstream.
 */
export async function mergeEntries(
	candidates: readonly unknown[],
): Promise<number> {
	const valid = candidates.flatMap((candidate) => {
		const parsed = logEntrySchema.safeParse(candidate)
		return parsed.success ? [parsed.data] : []
	})
	if (valid.length === 0) return 0

	return withDatabase(async (db) => {
		const transaction = db.transaction(STORE, "readwrite")
		const store = transaction.objectStore(STORE)
		const known = new Set(await result(store.getAllKeys()))
		let added = 0
		for (const entry of valid) {
			if (known.has(entry.id)) continue
			known.add(entry.id)
			store.add(entry)
			added++
		}
		await settled(transaction)
		return added
	})
}

/** Every entry, corrections included, in no particular order. */
export function readLog(): Promise<LogEntry[]> {
	return withDatabase((db) =>
		result<LogEntry[]>(db.transaction(STORE).objectStore(STORE).getAll()),
	)
}

/** Entries waiting to be pushed to the sync backend. */
export function outboxEntries(): Promise<LogEntry[]> {
	return withDatabase(async (db) => {
		const transaction = db.transaction([STORE, OUTBOX])
		const store = transaction.objectStore(STORE)
		const ids = await result(transaction.objectStore(OUTBOX).getAllKeys())
		const entries = await Promise.all(
			ids.map((id) => result<LogEntry | undefined>(store.get(id))),
		)
		// An outbox id without its entry should never happen; skip defensively.
		return entries.filter((entry) => entry !== undefined)
	})
}

export function clearOutbox(ids: readonly string[]): Promise<void> {
	return withDatabase((db) => {
		const transaction = db.transaction(OUTBOX, "readwrite")
		for (const id of ids) transaction.objectStore(OUTBOX).delete(id)
		return settled(transaction)
	})
}

/**
 * Entries that reach `limit` refusals leave the outbox but stay in the log.
 * Returns how many were given up on.
 */
export function recordRefusal(
	ids: readonly string[],
	limit: number,
): Promise<number> {
	return withDatabase(async (db) => {
		const transaction = db.transaction(OUTBOX, "readwrite")
		const outbox = transaction.objectStore(OUTBOX)
		const counts = await Promise.all(
			ids.map((id) => result<number | undefined>(outbox.get(id))),
		)
		let abandoned = 0
		ids.forEach((id, index) => {
			const count = counts[index]
			// A concurrent push may have cleared it; do not queue it again.
			if (count === undefined) return
			if (count + 1 >= limit) {
				outbox.delete(id)
				abandoned++
			} else outbox.put(count + 1, id)
		})
		await settled(transaction)
		return abandoned
	})
}

export function pendingCount(): Promise<number> {
	return withDatabase((db) =>
		result(db.transaction(OUTBOX).objectStore(OUTBOX).count()),
	)
}
