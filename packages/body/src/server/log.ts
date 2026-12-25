import { readEntries, type SyncBackend } from "@goulven-clech/sync-api"
import { liveEntries } from "../corrections"
import { logEntrySchema, type LogEntry } from "../schemas"
import { backend } from "./backend"

export async function readServerLog(
	from: SyncBackend = backend,
): Promise<{ entries: LogEntry[]; unreadable: number }> {
	const parsed = (await readEntries(from)).map((raw) =>
		logEntrySchema.safeParse(raw),
	)
	const entries = parsed.flatMap(({ data }) => (data ? [data] : []))
	return {
		entries: liveEntries(entries),
		unreadable: parsed.length - entries.length,
	}
}
