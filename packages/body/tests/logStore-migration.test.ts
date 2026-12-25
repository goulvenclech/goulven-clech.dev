import "fake-indexeddb/auto"
import { IDBFactory } from "fake-indexeddb"
import { beforeEach, describe, expect, it } from "vitest"
import {
	appendEntries,
	clearOutbox,
	pendingCount,
	readLog,
} from "$src/logStore"
import type { LogEntry } from "$src/schemas"

const strengthEntry: LogEntry = {
	kind: "strength",
	schemaVersion: 1,
	id: "44444444-4444-4444-8444-444444444444",
	date: "2026-08-17",
	session: "strength-a",
	ref: "back-squat",
	set: 1,
	kg: 60,
	reps: 5,
	rir: 2,
	unit: "reps",
}

function seedOldShapeV1(): Promise<void> {
	return new Promise((resolve, reject) => {
		const request = indexedDB.open("body", 1)
		request.onupgradeneeded = () => {
			const store = request.result.createObjectStore("log", {
				autoIncrement: true,
			})
			store.add({ kind: "strength", date: "2026-08-01" })
		}
		request.onsuccess = () => {
			request.result.close()
			resolve()
		}
		request.onerror = () => reject(request.error)
	})
}

beforeEach(() => {
	globalThis.indexedDB = new IDBFactory()
})

describe("upgrade from the v1 database shape", () => {
	it("recreates the stores and works; un-id'd v1 data is dropped", async () => {
		await seedOldShapeV1()
		await appendEntries([strengthEntry])
		expect(await readLog()).toEqual([strengthEntry])
		expect(await pendingCount()).toBe(1)
	})
})

describe("upgrade to a later version", () => {
	it("keeps the log and what was not sent yet", async () => {
		const unsent = {
			...strengthEntry,
			id: "55555555-5555-4555-8555-555555555555",
			set: 2,
		}
		await appendEntries([strengthEntry, unsent])
		await clearOutbox([strengthEntry.id])

		// The store opens its own version: ask for the next one in its place.
		const open = indexedDB.open.bind(indexedDB)
		indexedDB.open = (name: string) => open(name, 3)

		expect(await readLog()).toEqual([strengthEntry, unsent])
		expect(await pendingCount()).toBe(1)
	})
})
