import "fake-indexeddb/auto"
import { IDBFactory } from "fake-indexeddb"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import {
	LOG_WIRE_VERSION,
	logEntrySchema,
	type LogEntry,
} from "$src/log/schema"
import {
	appendEntries,
	clearOutbox,
	mergeEntries,
	outboxEntries,
	pendingCount,
	readCursor,
	readLog,
	recordRefusal,
} from "$src/store/logStore"
import { correctionOf, review, uuid } from "./helpers/log"

const first = review("2026-01-01", { id: uuid(1), grade: "again" })
const second = review("2026-01-02", { id: uuid(2) })
const correction = correctionOf(first.id, { id: uuid(3) })

beforeEach(() => {
	globalThis.indexedDB = new IDBFactory()
})
afterEach(() => vi.unstubAllGlobals())

describe("appendEntries", () => {
	it("keeps entries as they were written and queues them", async () => {
		await appendEntries([first])
		await appendEntries([correction])
		expect(await readLog()).toEqual([first, correction])
		expect(await outboxEntries()).toEqual([first, correction])
		expect(await pendingCount()).toBe(2)
	})

	it("writes nothing when one entry is invalid", async () => {
		const invalid = { ...second, note: "Not A Slug" }
		await expect(appendEntries([first, invalid])).rejects.toThrow()
		expect(await readLog()).toEqual([])
		expect(await pendingCount()).toBe(0)
	})

	it("refuses to write over an existing entry", async () => {
		await appendEntries([first])
		const rewritten: LogEntry = { ...first, grade: "good" }
		await expect(appendEntries([second, rewritten])).rejects.toMatchObject({
			name: "ConstraintError",
		})
		expect(await readLog()).toEqual([first])
	})

	it("asks for persistent storage once, not on every answer", async () => {
		vi.resetModules()
		const fresh = await import("$src/store/logStore")
		const persist = vi.fn().mockResolvedValue(false)
		vi.stubGlobal("navigator", { storage: { persist } })
		await fresh.appendEntries([first])
		await fresh.appendEntries([second])
		expect(persist).toHaveBeenCalledTimes(1)
	})
})

describe("mergeEntries", () => {
	it("adds what is new, once, without queueing it", async () => {
		await appendEntries([first])
		expect(await mergeEntries([first, second, second])).toBe(1)
		expect(await readLog()).toEqual([first, second])
		expect(await outboxEntries()).toEqual([first])
	})

	it("never replaces a local entry", async () => {
		await appendEntries([first])
		expect(await mergeEntries([{ ...first, grade: "good" }])).toBe(0)
		expect(await readLog()).toEqual([first])
	})

	it("drops what it cannot read and keeps the rest", async () => {
		const future = { ...second, schemaVersion: 2 }
		expect(await mergeEntries([null, "x", future, first])).toBe(1)
		expect(await readLog()).toEqual([first])
	})
})

it.each([1, 2])(
	"keeps the log and the queue of a version %i database, not its cursor",
	async (version) => {
		const request = indexedDB.open("mind", version)
		request.onupgradeneeded = () => {
			const db = request.result
			db.createObjectStore("log", { keyPath: "id" }).add(first)
			db.createObjectStore("outbox").add(0, first.id)
			if (version === 2) db.createObjectStore("cursor").add(7, LOG_WIRE_VERSION)
		}
		await new Promise((resolve) => (request.onsuccess = resolve))
		request.result.close()

		expect(await readLog()).toEqual([first])
		expect(await outboxEntries()).toEqual([first])
		expect(await readCursor()).toBeNull()
		const cursor = { rowid: 7, id: second.id }
		await mergeEntries([second], cursor)
		expect(await readCursor()).toEqual(cursor)
	},
)

it("opens under a later version with all it held", async () => {
	const cursor = { rowid: 7, id: second.id }
	await appendEntries([first])
	await mergeEntries([second], cursor)

	// The store opens its own version: ask for the next one in its place.
	const open = indexedDB.open.bind(indexedDB)
	indexedDB.open = (name: string) => open(name, 4)

	expect(await readLog()).toEqual([first, second])
	expect(await outboxEntries()).toEqual([first])
	expect(await readCursor()).toEqual(cursor)
})

describe("outbox", () => {
	it("gives up after the last refusal, keeping the entry in the log", async () => {
		await appendEntries([first])
		expect(await recordRefusal([first.id], 2)).toBe(0)
		expect(await pendingCount()).toBe(1)
		expect(await recordRefusal([first.id], 2)).toBe(1)
		expect(await pendingCount()).toBe(0)
		expect(await readLog()).toEqual([first])
	})

	it("does not queue again an entry another push already cleared", async () => {
		await appendEntries([first])
		await clearOutbox([first.id])
		expect(await recordRefusal([first.id], 3)).toBe(0)
		expect(await pendingCount()).toBe(0)
	})
})

it("only accepts entries the Worker accepts: 2048 bytes at most", () => {
	const largest = review("2026-01-01", {
		at: "2026-01-01T12:00:00.123456789Z",
		deck: "d".repeat(64),
		note: "n".repeat(64),
		variant: "\u0001".repeat(64),
		// Six bytes each once escaped, the worst JSON can do.
		answer: "\u0001".repeat(200),
		grade: "again",
		ms: 3_600_000,
	})
	expect(logEntrySchema.safeParse(largest).success).toBe(true)
	const bytes = new TextEncoder().encode(JSON.stringify(largest)).length
	expect(bytes).toBeLessThanOrEqual(2048)
})
