import { describe, expect, it, vi } from "vitest"
import { createJournal } from "$src/client/journal"
import type { LogEntry } from "$src/log/schema"
import { correctionOf, review } from "./helpers/log"

/** Storage that can be told to refuse. */
function storage() {
	const stored: LogEntry[] = []
	const state = {
		stored,
		blocked: false,
		append: async (entries: readonly LogEntry[]) => {
			await Promise.resolve()
			if (state.blocked) throw new Error("quota")
			stored.push(...entries)
		},
	}
	return state
}

const [first, second] = [review("2026-01-01"), review("2026-01-02")]

describe("createJournal", () => {
	it("stores answers in the order they were given", async () => {
		const disk = storage()
		const journal = createJournal(disk.append, vi.fn())
		const fix = correctionOf(first.id)
		journal.record(first)
		journal.record(fix)
		journal.record(second)
		expect(await journal.flush()).toBe(true)
		expect(disk.stored).toEqual([first, fix, second])
	})

	it("reports a failed write and keeps the same entries for the retry", async () => {
		const disk = storage()
		const onFailure = vi.fn()
		const journal = createJournal(disk.append, onFailure)
		disk.blocked = true
		journal.record(first)
		expect(await journal.flush()).toBe(false)
		expect(onFailure).toHaveBeenCalledOnce()

		expect(await journal.flush()).toBe(false)
		disk.blocked = false
		expect(await journal.flush()).toBe(true)
		expect(disk.stored).toEqual([first])
	})

	it("sends what waited along with the next answer", async () => {
		const disk = storage()
		const journal = createJournal(disk.append, vi.fn())
		disk.blocked = true
		journal.record(first)
		await journal.flush()
		disk.blocked = false
		journal.record(second)
		expect(await journal.flush()).toBe(true)
		expect(disk.stored).toEqual([first, second])
	})
})
