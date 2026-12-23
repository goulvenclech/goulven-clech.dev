import "fake-indexeddb/auto"
import { IDBFactory } from "fake-indexeddb"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { LOG_WIRE_VERSION, type LogEntry } from "$src/log/schema"
import {
	appendEntries,
	pendingCount,
	readLog,
	requestSyncToken,
	sync,
	syncToken,
	takeAbandoned,
} from "$src/store"
import { review, uuid } from "./helpers/log"
import { memoryStorage } from "./helpers/memoryStorage"
import { fakeWorker } from "./helpers/worker"

const local = review("2026-01-01", { id: uuid(1) })
const remote = review("2026-01-02", { id: uuid(2) })
const many = (count: number, from = 100) =>
	Array.from({ length: count }, (_, index) =>
		review("2026-01-03", { id: uuid(from + index) }),
	)

let worker: ReturnType<typeof fakeWorker>
function useWorker(options?: Parameters<typeof fakeWorker>[0]) {
	worker = fakeWorker(options)
	vi.stubGlobal("fetch", worker.fetch)
}
const failWith = (status: number, onlyMethod?: string) => {
	worker.answer = (method) =>
		!onlyMethod || method === onlyMethod
			? new Response("{}", { status })
			: undefined
}
const pulls = () =>
	worker.requests
		.filter(({ method }) => method === "GET")
		.map(({ url }) => url.searchParams.get("since"))

beforeEach(async () => {
	globalThis.indexedDB = new IDBFactory()
	vi.stubGlobal("localStorage", memoryStorage())
	useWorker()
	await requestSyncToken("secret")
	worker.requests.length = 0
})
afterEach(() => {
	vi.restoreAllMocks()
	vi.unstubAllGlobals()
	vi.unstubAllEnvs()
})

describe("login", () => {
	beforeEach(() => localStorage.clear())

	it("keeps the token the password buys", async () => {
		expect(syncToken()).toBeNull()
		expect(await requestSyncToken("secret")).toBe("ok")
		expect(syncToken()).toBe("good-token")
	})

	it("tells the failures apart, and keeps no token", async () => {
		expect(await requestSyncToken("wrong")).toBe("unauthorized")
		failWith(429)
		expect(await requestSyncToken("secret")).toBe("rate-limited")
		failWith(500)
		expect(await requestSyncToken("secret")).toBe("offline")
		worker.answer = () => new Response("<html>")
		expect(await requestSyncToken("secret")).toBe("offline")
		vi.stubGlobal("fetch", () => Promise.reject(new Error("no network")))
		expect(await requestSyncToken("secret")).toBe("offline")
		expect(syncToken()).toBeNull()
	})
})

describe("sync", () => {
	it("makes two devices hold the same log", async () => {
		await appendEntries([local])
		worker.insert(remote)
		expect(await sync()).toEqual({
			pulled: 1,
			pushed: 1,
			pending: 0,
			authRequired: false,
			rejected: false,
			abandoned: 0,
			offline: false,
		})
		expect(await readLog()).toEqual([local, remote])
		expect(worker.rows.map(({ entry }) => entry)).toEqual([remote, local])
	})

	it("sends the token on reads as well as on writes", async () => {
		await appendEntries([local])
		await sync()
		expect(
			worker.requests.map(({ method, authorization }) => [
				method,
				authorization,
			]),
		).toEqual([
			["POST", "Bearer good-token"],
			["GET", "Bearer good-token"],
		])
	})

	it("asks only for what it has not seen", async () => {
		worker.insert(remote)
		await sync()
		await sync()
		expect(pulls()).toEqual(["0", "1"])
		expect((await sync()).pulled).toBe(0)
	})

	it("pushes a long offline stretch in batches the Worker accepts", async () => {
		await appendEntries(many(501))
		expect(await sync()).toMatchObject({ pushed: 501, pending: 0 })
		expect(
			worker.requests.filter(({ method }) => method === "POST"),
		).toHaveLength(2)
		expect(worker.rows).toHaveLength(501)
	})

	it("pulls every page, whatever the server's page size", async () => {
		useWorker({ page: 2 })
		worker.insert(...many(5))
		expect((await sync()).pulled).toBe(5)
		expect(pulls()).toEqual(["0", "2", "4"])
	})

	it("is harmless when the answer to a push was lost", async () => {
		await appendEntries([local])
		worker.insert(local)
		expect(await sync()).toMatchObject({ pushed: 1, pending: 0, pulled: 0 })
		expect(worker.rows).toHaveLength(1)
	})
})

describe("without a valid token", () => {
	it("sends nothing at all and asks for the password", async () => {
		localStorage.clear()
		await appendEntries([local])
		expect(await sync()).toMatchObject({
			authRequired: true,
			offline: false,
			pending: 1,
		})
		expect(worker.requests).toEqual([])
	})

	it("drops a token refused on a push, keeping the entries", async () => {
		worker.token = "rotated"
		await appendEntries([local])
		expect(await sync()).toMatchObject({ authRequired: true, pending: 1 })
		expect(syncToken()).toBeNull()
		expect(await readLog()).toEqual([local])
	})

	it("drops a token refused on a pull, with nothing to push", async () => {
		worker.token = "rotated"
		expect(await sync()).toMatchObject({ authRequired: true, offline: false })
		expect(syncToken()).toBeNull()
	})

	it("keeps a token obtained while the old one was being refused", async () => {
		worker.token = "rotated"
		worker.answer = (method) => {
			if (method === "GET") localStorage.setItem("mind-sync-token", "rotated")
			return undefined
		}
		await sync()
		expect(syncToken()).toBe("rotated")
	})

	it("catches up after the next login", async () => {
		worker.token = "rotated"
		worker.insert(remote)
		await appendEntries([local])
		await sync()
		await requestSyncToken("secret")
		expect(await sync()).toMatchObject({ pushed: 1, pulled: 1, pending: 0 })
	})
})

describe("when the backend fails", () => {
	it("stays quiet without a network", async () => {
		await appendEntries([local])
		vi.stubGlobal("fetch", () => Promise.reject(new Error("no network")))
		expect(await sync()).toMatchObject({ offline: true, pending: 1 })
	})

	it("still pulls when the push is refused", async () => {
		worker.insert(remote)
		await appendEntries([local])
		failWith(400, "POST")
		expect(await sync()).toMatchObject({
			rejected: true,
			offline: false,
			pulled: 1,
			pending: 1,
		})
	})

	it("gives up on refused data, and says so once, even after a reload", async () => {
		await appendEntries([local])
		failWith(400, "POST")
		expect((await sync()).abandoned).toBe(0)
		expect((await sync()).abandoned).toBe(0)
		expect((await sync()).abandoned).toBe(1)
		expect(await pendingCount()).toBe(0)
		expect(await readLog()).toEqual([local])
		expect(takeAbandoned()).toBe(1)
		expect(takeAbandoned()).toBe(0)
	})

	it.each([403, 404, 408, 429, 500, 503])(
		"never gives up on a %i, which says nothing about the entries",
		async (status) => {
			await appendEntries([local])
			failWith(status, "POST")
			for (let attempt = 0; attempt < 5; attempt++)
				expect(await sync()).toMatchObject({ rejected: true, abandoned: 0 })
			worker.answer = undefined
			expect(await sync()).toMatchObject({ pushed: 1, pending: 0 })
		},
	)
})

describe("pull cursor", () => {
	it("goes with the log when the browser loses it, not with the token", async () => {
		await appendEntries([local])
		worker.insert(remote)
		await sync()
		globalThis.indexedDB = new IDBFactory()
		expect(await sync()).toMatchObject({ pulled: 2, authRequired: false })
		expect(await readLog()).toEqual([local, remote])
	})

	it("recovers a lost log even after a new answer", async () => {
		await appendEntries([local])
		worker.insert(remote)
		await sync()
		globalThis.indexedDB = new IDBFactory()
		const answer = review("2026-01-04", { id: uuid(4) })
		await appendEntries([answer])
		expect(await sync()).toMatchObject({ pulled: 2, pushed: 1 })
		expect(await readLog()).toEqual([local, remote, answer])
	})

	it("starts over when the server log was rebuilt, and fills it again", async () => {
		const older = review("2025-12-31", { id: uuid(3) })
		await appendEntries([local, older])
		await sync()
		worker.requests.length = 0
		worker.rows.length = 0
		worker.insert(remote)
		expect(await sync()).toMatchObject({ pulled: 1, pending: 2 })
		expect(pulls()).toEqual(["2", "0"])

		expect(await sync()).toMatchObject({ pushed: 2, pending: 0 })
		expect(worker.rows.map(({ entry }) => entry)).toEqual([
			remote,
			local,
			older,
		])
	})

	it("fills a server that lost everything", async () => {
		await appendEntries([local])
		await sync()
		worker.rows.length = 0
		expect(await sync()).toMatchObject({ pulled: 0, pending: 1 })
		expect(await sync()).toMatchObject({ pushed: 1, pending: 0 })
		expect(worker.rows.map(({ entry }) => entry)).toEqual([local])
	})

	it("asks again for a page this device could not store", async () => {
		worker.insert(remote)
		vi.spyOn(IDBObjectStore.prototype, "add").mockImplementationOnce(() => {
			throw new DOMException("disk full", "QuotaExceededError")
		})
		expect(await sync()).toMatchObject({ offline: true, pulled: 0 })
		expect(await sync()).toMatchObject({ offline: false, pulled: 1 })
		expect(await readLog()).toEqual([remote])
	})

	it("remembers to start over when the network drops halfway", async () => {
		await appendEntries([local])
		await sync()
		worker.requests.length = 0
		worker.rows.length = 0
		worker.answer = (_method, url) =>
			url.searchParams.get("since") === "0"
				? new Response("{}", { status: 503 })
				: undefined
		expect(await sync()).toMatchObject({ offline: true, pending: 1 })
		worker.answer = undefined
		worker.insert(remote)
		expect(await sync()).toMatchObject({ pushed: 1, pulled: 1 })
		expect(pulls()).toEqual(["1", "0", "0"])
	})

	it("still owes the whole log when that push fails and the pull does not", async () => {
		await appendEntries([local])
		failWith(503, "GET")
		await sync()
		worker.rows.length = 0
		worker.insert(remote)
		failWith(503, "POST")
		expect(await sync()).toMatchObject({ pulled: 1, pending: 1 })
		worker.answer = undefined
		expect(await sync()).toMatchObject({ pushed: 1, pending: 0 })
		expect(worker.rows.map(({ entry }) => entry)).toEqual([remote, local])
	})

	it("starts over once per sync, even if the server never agrees", async () => {
		await appendEntries([local])
		await sync()
		worker.requests.length = 0
		worker.answer = (method, url) =>
			method === "GET"
				? new Response(
						JSON.stringify({
							entries: [remote],
							cursor: Number(url.searchParams.get("since")) + 1,
							max: 99,
							anchor: "another entry",
						}),
					)
				: undefined
		expect(await sync()).toMatchObject({ offline: true })
		expect(pulls()).toEqual(["1", "0", "1"])
	})

	it("starts over under a new wire version, to recover dropped entries", async () => {
		worker.insert(remote)
		await sync()
		vi.resetModules()
		vi.doMock("$src/log/schema", async (original) => ({
			...(await original<typeof import("$src/log/schema")>()),
			LOG_WIRE_VERSION: LOG_WIRE_VERSION + 1,
		}))
		const updated = await import("$src/store")
		vi.doUnmock("$src/log/schema")
		// Meanwhile the server lost everything, and no cursor is left to tell.
		worker.rows.length = 0
		expect(await updated.sync()).toMatchObject({ pushed: 1, pending: 0 })
		expect(pulls()).toEqual(["0", "0"])
		expect(worker.rows.map(({ entry }) => entry)).toEqual([remote])
	})

	it("sends everything again until a first pull went through", async () => {
		await appendEntries([local])
		failWith(503, "GET")
		expect(await sync()).toMatchObject({ pushed: 1, offline: true })
		worker.answer = undefined
		worker.rows.length = 0
		expect(await sync()).toMatchObject({ pushed: 1, pending: 0 })
		expect(worker.rows.map(({ entry }) => entry)).toEqual([local])
		expect(await sync()).toMatchObject({ pushed: 0 })
	})

	it("moves past an entry this version cannot read", async () => {
		worker.insert({ ...remote, id: uuid(8), schemaVersion: 2 } as never)
		expect((await sync()).pulled).toBe(0)
		await sync()
		expect(pulls()).toEqual(["0", "1"])
	})

	it.each([
		["no cursor", { cursor: undefined }],
		["no max", { max: undefined }],
		["an empty max", { max: null }],
		["a cursor between two rows", { cursor: 5.5, max: 5.5 }],
		["a cursor that stands still", { entries: [], cursor: 1 }],
		["no entries", { entries: undefined }],
		["a cursor without its entry", { entries: [] }],
		["an entry without an id", { entries: [{}] }],
		["no anchor", { anchor: undefined }],
	])("changes nothing on a malformed page: %s", async (_case, part) => {
		await appendEntries([local])
		await sync()
		worker.requests.length = 0
		const page = { entries: [remote], cursor: 5, max: 5, anchor: local.id }
		worker.answer = () => new Response(JSON.stringify({ ...page, ...part }))
		expect(await sync()).toMatchObject({ pulled: 0, pending: 0 })
		worker.answer = undefined
		await sync()
		expect(pulls()).toEqual(["1", "1"])
	})
})

describe("two devices, after the server lost entries", () => {
	/** Another browser: what runs in it sees its own storage only. */
	async function newDevice() {
		const database = new IDBFactory()
		const storage = memoryStorage()
		const use = <T>(action: () => Promise<T>): Promise<T> => {
			globalThis.indexedDB = database
			vi.stubGlobal("localStorage", storage)
			return action()
		}
		await use(() => requestSyncToken("secret"))
		return {
			answer: (entries: LogEntry[]) => use(() => appendEntries(entries)),
			sync: () => use(sync),
			ids: async () => (await use(readLog)).map(({ id }) => id).sort(),
		}
	}
	type Device = Awaited<ReturnType<typeof newDevice>>
	const idsOf = (entries: { id: string }[]) =>
		entries.map(({ id }) => id).sort()
	const serverIds = () => idsOf(worker.rows.map(({ entry }) => entry))

	const old = many(50)
	let a: Device
	let b: Device
	/** Both devices hold the same fifty entries, and have pulled them all. */
	beforeEach(async () => {
		a = await newDevice()
		b = await newDevice()
		await a.answer(old)
		await a.sync()
		await b.sync()
	})

	async function expectAllToHold(entries: LogEntry[]) {
		const expected = idsOf(entries)
		expect(serverIds()).toEqual(expected)
		expect(await a.ids()).toEqual(expected)
		expect(await b.ids()).toEqual(expected)
	}

	it("agree again when one filled the server past the other's cursor", async () => {
		const answers = many(10, 500)
		worker.rows.length = 0
		await b.answer(answers)
		await b.sync()
		await b.sync()
		expect(worker.rows).toHaveLength(60)

		await a.sync()
		await expectAllToHold([...old, ...answers])
	})

	it("bring back an entry only the device that comes last still has", async () => {
		const [unseen] = many(1, 700)
		await a.answer([unseen])
		await a.sync()
		const answers = many(10, 500)
		worker.rows.length = 0
		await b.answer(answers)
		await b.sync()
		await b.sync()

		await a.sync()
		await a.sync()
		await b.sync()
		await expectAllToHold([...old, unseen, ...answers])
	})

	it("fill a restored server that new answers hide the gap of", async () => {
		const answers = many(5, 500)
		worker.rows.length = 47
		await a.answer(answers)
		await a.sync()
		expect(await a.sync()).toMatchObject({ pending: 0 })
		await b.sync()
		await expectAllToHold([...old, ...answers])
	})

	it("settle: once they agree, nothing is sent again", async () => {
		worker.rows.length = 0
		for (const device of [b, a, b, a, b]) await device.sync()
		await expectAllToHold(old)
		for (const device of [a, b])
			expect(await device.sync()).toMatchObject({ pushed: 0, pulled: 0 })
	})
})

describe("API address", () => {
	it("is the local Worker in development", async () => {
		await sync()
		expect(worker.requests[0].url.origin).toBe("http://localhost:8787")
	})

	it("comes from the build variable", async () => {
		vi.stubEnv("PUBLIC_MIND_API_URL", "https://api.example.com/")
		await sync()
		expect(worker.requests[0].url.href).toBe(
			"https://api.example.com/log?since=0",
		)
	})

	it("fails loudly on a site built without it", async () => {
		vi.stubEnv("DEV", false)
		await expect(sync()).rejects.toThrow("PUBLIC_MIND_API_URL")
		await expect(requestSyncToken("secret")).rejects.toThrow(
			"PUBLIC_MIND_API_URL",
		)
		expect(worker.requests).toEqual([])
	})
})
