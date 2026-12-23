import type { LogEntry } from "$src/log/schema"

/**
 * Writes answers in the order they were given. The next card shows without
 * waiting for storage, or phones would close their keyboard; a failed write
 * keeps its entries, unchanged, until `flush` stores them.
 */
export interface Journal {
	record(entry: LogEntry): void
	/** Stores what still waits. Resolves to whether nothing does any more. */
	flush(): Promise<boolean>
}

export function createJournal(
	append: (entries: readonly LogEntry[]) => Promise<void>,
	onFailure: () => void,
): Journal {
	let waiting: LogEntry[] = []
	let writing: Promise<boolean> | null = null

	async function write(): Promise<boolean> {
		while (waiting.length > 0) {
			const batch = waiting
			try {
				await append(batch)
			} catch {
				onFailure()
				return false
			}
			waiting = waiting.slice(batch.length)
		}
		return true
	}
	const flush = () =>
		(writing ??= write().finally(() => {
			writing = null
		}))

	return {
		record(entry) {
			waiting = [...waiting, entry]
			void flush()
		},
		flush,
	}
}
