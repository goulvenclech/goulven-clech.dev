import "fake-indexeddb/auto"
import { IDBFactory } from "fake-indexeddb"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import {
	appendEntries,
	readLog,
	requestSyncToken,
	sync,
	syncToken,
} from "$src/store"
import { LOG_PAGE } from "$src/store/api"
import { memoryWorker } from "../../mind-api/tests/memoryWorker"
import { review, uuid } from "./helpers/log"
import { memoryStorage } from "./helpers/memoryStorage"

/**
 * The client against the Worker's own handler. `helpers/worker.ts`, which the
 * other tests use, is that contract copied by hand.
 */

let worker: ReturnType<typeof memoryWorker>

function useNewDevice() {
	globalThis.indexedDB = new IDBFactory()
	vi.stubGlobal("localStorage", memoryStorage())
}
const signIn = () => requestSyncToken(worker.env.CATALOGUE_PASSWORD)
const stored = async () =>
	(await worker.db.execute("SELECT id FROM mind_log ORDER BY rowid")).rows.map(
		({ id }) => id,
	)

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
	expect(await signIn()).toBe("ok")
	expect(syncToken()).not.toBeNull()
})

it("carries a log longer than a page from one device to another", async () => {
	const answers = Array.from({ length: LOG_PAGE + 1 }, (_, index) =>
		review("2026-01-03", { id: uuid(index) }),
	)
	await signIn()
	await appendEntries(answers)
	expect(await sync()).toMatchObject({ pushed: LOG_PAGE + 1, pending: 0 })

	useNewDevice()
	await signIn()
	expect(await sync()).toMatchObject({ pulled: LOG_PAGE + 1, offline: false })
	expect(await readLog()).toEqual(answers)
	expect(await sync()).toMatchObject({ pulled: 0, pushed: 0 })
})

it("fills again a server that lost its log", async () => {
	const answers = [1, 2].map((id) => review("2026-01-03", { id: uuid(id) }))
	await signIn()
	await appendEntries(answers)
	await sync()
	await worker.db.execute("DELETE FROM mind_log")

	expect(await sync()).toMatchObject({ pending: 2, offline: false })
	expect(await sync()).toMatchObject({ pushed: 2, pending: 0 })
	expect(await stored()).toEqual(answers.map(({ id }) => id))
})

it("notices a server restored from another log, and gives it what it lacks", async () => {
	const [first, second, elsewhere] = [1, 2, 3].map((id) =>
		review("2026-01-03", { id: uuid(id) }),
	)
	await signIn()
	await appendEntries([first, second])
	await sync()
	await worker.db.execute("DELETE FROM mind_log")
	await worker.db.execute({
		sql: "INSERT INTO mind_log (id, entry) VALUES (?, ?), (?, ?)",
		args: [
			elsewhere.id,
			JSON.stringify(elsewhere),
			first.id,
			JSON.stringify(first),
		],
	})

	await sync()
	await sync()
	expect(await readLog()).toEqual([first, second, elsewhere])
	expect(await stored()).toEqual([elsewhere.id, first.id, second.id])
})

it("is asked for the password again once it has changed, and keeps its answers", async () => {
	const answer = review("2026-01-03", { id: uuid(1) })
	await signIn()
	await appendEntries([answer])
	worker.env.CATALOGUE_PASSWORD = "another horse"

	expect(await sync()).toMatchObject({ authRequired: true, pending: 1 })
	expect(syncToken()).toBeNull()
	expect(await signIn()).toBe("ok")
	expect(await sync()).toMatchObject({ pushed: 1, pending: 0 })
})
