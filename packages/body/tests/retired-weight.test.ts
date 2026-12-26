// @vitest-environment happy-dom
import "fake-indexeddb/auto"
import { IDBFactory } from "fake-indexeddb"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { sync } from "$src/client/sync"
import { readLog } from "$src/logStore"
import { LOG_SCHEMA_VERSION } from "$src/schemas"
import { readLogPage } from "$src/server/log"
import { memoryStorage } from "./memoryStorage"
import { memoryWorker, storeEntries } from "./memoryWorker"

/** Weigh-ins logged before body weight was retired, as Turso still holds them. */
const weighIn = {
	kind: "wellness",
	schemaVersion: LOG_SCHEMA_VERSION,
	id: "77777777-7777-4777-8777-777777777777",
	date: "2026-08-20",
	weightKg: 102.8,
}

const weighInWithNight = {
	kind: "wellness",
	schemaVersion: LOG_SCHEMA_VERSION,
	id: "99999999-9999-4999-8999-999999999999",
	date: "2026-08-21",
	sleepHours: 7.5,
	steps: 5645,
	weightKg: 103,
}

const night = {
	kind: "wellness",
	schemaVersion: LOG_SCHEMA_VERSION,
	id: "99999999-9999-4999-8999-999999999999",
	date: "2026-08-21",
	sleepHours: 7.5,
	steps: 5645,
}

const page = (entries: unknown[]) =>
	new Response(JSON.stringify({ entries, cursor: entries.length, max: 2 }))

/** Rows a device stored before the retirement: never re-parsed on read. */
async function storeRaw(rows: unknown[]): Promise<void> {
	await readLog() // creates the store
	const db = await new Promise<IDBDatabase>((resolve, reject) => {
		const request = indexedDB.open("body")
		request.onsuccess = () => resolve(request.result)
		request.onerror = () => reject(request.error)
	})
	const transaction = db.transaction("log", "readwrite")
	for (const row of rows) transaction.objectStore("log").put(row)
	await new Promise((resolve) => (transaction.oncomplete = resolve))
	db.close()
}

beforeEach(() => {
	globalThis.indexedDB = new IDBFactory()
	vi.stubGlobal("localStorage", memoryStorage())
})

describe("retired body weight", () => {
	it("pulls past old weigh-ins, keeping the sleep and steps logged with one", async () => {
		vi.stubGlobal("fetch", async () => page([weighIn, weighInWithNight]))

		await sync()

		expect(await readLog()).toEqual([night])
	})

	it("hides the weigh-ins a device stored before the retirement", async () => {
		await storeRaw([weighIn, weighInWithNight])

		expect((await readLog()).map((entry) => entry.id)).toEqual([night.id])
	})

	it("serves the markdown twins without counting them unreadable", async () => {
		const worker = memoryWorker()
		await storeEntries(worker, [weighIn, weighInWithNight])
		const { entries, ...totals } = await readLogPage(14, 0, worker.backend)

		expect(entries).toMatchObject([night])
		expect(totals).toEqual({ totalDays: 1, totalEntries: 1, unreadable: 0 })
	})
})
