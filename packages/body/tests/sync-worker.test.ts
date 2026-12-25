// @vitest-environment happy-dom
import "fake-indexeddb/auto"
import { IDBFactory } from "fake-indexeddb"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { LOG_PAGE, requestSyncToken, sync, syncToken } from "$src/client/sync"
import { appendEntries, pendingCount, readLog } from "$src/logStore"
import { LOG_WIRE_VERSION, type LogEntry } from "$src/schemas"
import { backend } from "$src/server/backend"
import { memoryStorage } from "./memoryStorage"
import { memoryWorker, storeEntries } from "./memoryWorker"

/** The client against the API that serves it. */

const workout = (index: number): LogEntry => ({
	kind: "conditioning",
	schemaVersion: 1,
	id: `22222222-2222-4222-8222-${String(index).padStart(12, "0")}`,
	date: "2026-08-18",
	category: "Cardio",
	workout: "cardio",
	level: 3,
	sets: 5,
})

let worker: ReturnType<typeof memoryWorker>

function useNewDevice() {
	globalThis.indexedDB = new IDBFactory()
	vi.stubGlobal("localStorage", memoryStorage())
}

beforeEach(() => {
	worker = memoryWorker()
	vi.stubGlobal("fetch", worker.fetch)
	useNewDevice()
})
afterEach(() => {
	vi.unstubAllGlobals()
})

it("signs in with the password, and with no other", async () => {
	expect(await requestSyncToken("wrong horse")).toBe("unauthorized")
	expect(syncToken()).toBeNull()
	expect(await requestSyncToken(backend.password)).toBe("ok")
	expect(syncToken()).not.toBeNull()
})

it("carries a log longer than a page to a device that never signed in", async () => {
	const workouts = Array.from({ length: LOG_PAGE + 1 }, (_, i) => workout(i))
	await requestSyncToken(backend.password)
	await appendEntries(workouts)
	expect(await sync()).toMatchObject({ pushed: LOG_PAGE + 1, pending: 0 })

	useNewDevice()
	expect(await sync()).toMatchObject({ pulled: LOG_PAGE + 1, offline: false })
	expect(await readLog()).toEqual(workouts)
})

it("keeps a device's place and its unsent entries when the server changes its secret", async () => {
	await storeEntries(worker, [workout(1), workout(2)])
	localStorage.setItem("body-sync-token", "issued-under-the-old-secret")
	await appendEntries([workout(3)])

	expect(await sync()).toMatchObject({ pulled: 2, pushed: 0 })
	expect(await pendingCount()).toBe(1)

	await storeEntries(worker, [workout(4)])
	await requestSyncToken(backend.password)
	expect(await sync()).toMatchObject({ pushed: 1, pulled: 1, pending: 0 })
	expect(localStorage.getItem(`body-sync-cursor-v${LOG_WIRE_VERSION}`)).toBe(
		"4",
	)
	const { rows } = await worker.db.execute("SELECT id FROM body_log")
	expect(rows).toHaveLength(4)
})
