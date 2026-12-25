/** Rides along with every batch: there is no migration step to declare it in. */
export const createLog = (table: string) =>
	`CREATE TABLE IF NOT EXISTS ${table} (id TEXT PRIMARY KEY, entry TEXT NOT NULL)`

/** Also caps the batch of a POST. */
export const LOG_PAGE = 500

const MAX_ID_LENGTH = 64
const MAX_ENTRY_BYTES = 2048

/** A full batch of the largest entries, with room for the JSON around them. */
export const MAX_PUSH_BYTES = LOG_PAGE * (MAX_ENTRY_BYTES + 1) + 1024

export interface IncomingEntry {
	id: string
	json: string
}

/** Shape and size gate only: deep validation is the client's job. */
export function parseIncomingEntries(payload: unknown): IncomingEntry[] | null {
	const entries = (payload as { entries?: unknown } | null)?.entries
	if (
		!Array.isArray(entries) ||
		entries.length === 0 ||
		entries.length > LOG_PAGE
	)
		return null

	const parsed: IncomingEntry[] = []
	for (const entry of entries as unknown[]) {
		const id = (entry as { id?: unknown } | null)?.id
		if (typeof id !== "string" || id.length === 0 || id.length > MAX_ID_LENGTH)
			return null
		const json = JSON.stringify(entry)
		if (new TextEncoder().encode(json).length > MAX_ENTRY_BYTES) return null
		parsed.push({ id, json })
	}
	return parsed
}

/** Digits only: `Number` alone would also take "", "1e3" and "0x10". */
export function parseSince(param: string | null): number | null {
	if (param === null) return 0
	const since = Number(param)
	return /^\d+$/.test(param) && Number.isSafeInteger(since) ? since : null
}
