import "fake-indexeddb/auto"
import { IDBFactory } from "fake-indexeddb"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { LOG_WIRE_VERSION } from "$src/log/schema"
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

const CURSOR_KEY = `mind-sync-cursor-v${LOG_WIRE_VERSION}`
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
	it("starts over when the server log was rebuilt", async () => {
		localStorage.setItem(CURSOR_KEY, "999")
		worker.insert(remote)
		expect((await sync()).pulled).toBe(1)
		expect(pulls()).toEqual(["999", "0"])
	})

	it("starts over under a new wire version, to recover dropped entries", async () => {
		localStorage.setItem(`mind-sync-cursor-v${LOG_WIRE_VERSION - 1}`, "1")
		worker.insert(remote)
		expect((await sync()).pulled).toBe(1)
	})

	it("moves past an entry this version cannot read", async () => {
		worker.insert({ ...remote, id: uuid(8), schemaVersion: 2 } as never, remote)
		expect((await sync()).pulled).toBe(1)
		expect(localStorage.getItem(CURSOR_KEY)).toBe("2")
	})

	it.each([
		["no cursor", { entries: [], max: 5 }],
		["no max", { entries: [], cursor: 5 }],
		["a cursor that stands still", { entries: [], cursor: 0, max: 5 }],
		["a negative max", { entries: [], cursor: 0, max: -1 }],
		["no entries", { cursor: 1, max: 1 }],
	])("ends on a malformed page: %s", async (_case, body) => {
		worker.answer = () => new Response(JSON.stringify(body))
		await sync()
		expect(worker.requests).toHaveLength(1)
		expect(localStorage.getItem(CURSOR_KEY)).toBeNull()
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
