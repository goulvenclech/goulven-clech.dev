import { createClient, type Client } from "@libsql/client"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { handleRequest, queryLog, type SyncBackend } from "../src"

const PASSWORD = "correct horse"

let db: Client
beforeEach(() => {
	db = createClient({ url: ":memory:" })
})

const backend = (overrides?: Partial<SyncBackend>): SyncBackend => ({
	tokenPurpose: "app-sync-v1",
	table: "app_log",
	publicReads: false,
	password: PASSWORD,
	secret: "sync-secret",
	passwordRateLimit: { limit: async () => ({ success: true }) },
	connect: () => db,
	...overrides,
})

const send = (
	path: string,
	init?: RequestInit,
	overrides?: Partial<SyncBackend>,
): Promise<Response> =>
	handleRequest(
		new Request(`https://app.example${path}`, init),
		backend(overrides),
	)

const noDatabase = {
	connect: () => {
		throw new Error("this request must not reach the database")
	},
}

const signIn = (password: unknown, overrides?: Partial<SyncBackend>) =>
	send(
		"/api/auth",
		{ method: "POST", body: JSON.stringify({ password }) },
		{ ...noDatabase, ...overrides },
	)

async function tokenFor(overrides?: Partial<SyncBackend>): Promise<string> {
	const password = overrides?.password ?? PASSWORD
	const response = await signIn(password, overrides)
	return ((await response.json()) as { token: string }).token
}

const bearer = async () => ({ authorization: `Bearer ${await tokenFor()}` })

const push = async (entries: unknown) =>
	send("/api/log", {
		method: "POST",
		headers: await bearer(),
		body: JSON.stringify({ entries }),
	})

const pull = async (since?: number | string) => {
	const query = since === undefined ? "" : `?since=${since}`
	return send(`/api/log${query}`, { headers: await bearer() })
}

const review = (id: string) => ({ id, kind: "review", answer: "hyvää päivää" })
const reviews = (count: number) =>
	Array.from({ length: count }, (_, i) => review(`id-${i}`))

function entryOf(bytes: number) {
	const padding = bytes - JSON.stringify({ id: "a", pad: "" }).length
	return { id: "a", pad: "x".repeat(padding) }
}

describe("POST /auth", () => {
	it("trades the password for a stable, uncacheable token", async () => {
		const response = await signIn(PASSWORD)
		expect(response.status).toBe(200)
		expect(response.headers.get("Cache-Control")).toBe("no-store")
		const { token } = (await response.json()) as { token: string }
		expect(token).toMatch(/^[0-9a-f]{64}$/)
		expect(await tokenFor()).toBe(token)
	})

	it.each([
		["another secret", { secret: "rotated" }],
		["another password", { password: "rotated" }],
		["another app", { tokenPurpose: "other-sync-v1" }],
	])("gives another token for %s", async (_, overrides) => {
		expect(await tokenFor(overrides)).not.toBe(await tokenFor())
	})

	it.each(["wrong", "", `${PASSWORD} `])("refuses %j", async (password) => {
		expect((await signIn(password)).status).toBe(401)
	})

	it.each([
		["not JSON", "password=x"],
		["no body", undefined],
		["null", "null"],
		["a missing password", "{}"],
		["a password that is not a string", '{"password":1}'],
		["an oversized body", JSON.stringify({ password: "x".repeat(2000) })],
	])("rejects %s", async (_, body) => {
		const response = await send(
			"/api/auth",
			{ method: "POST", body },
			noDatabase,
		)
		expect(response.status).toBe(400)
	})

	it("logs nothing of a body it cannot parse", async () => {
		const methods = ["log", "info", "warn", "error", "debug"] as const
		const spies = methods.map((name) =>
			vi.spyOn(console, name).mockImplementation(() => {}),
		)
		await send("/api/auth", { method: "POST", body: "password=hunter2" })
		for (const spy of spies) {
			expect(spy).not.toHaveBeenCalled()
			spy.mockRestore()
		}
	})

	describe("the rate limit", () => {
		let attempts: Map<string, number>
		beforeEach(() => {
			attempts = new Map()
		})

		const attemptFrom = (
			ip: string,
			body = JSON.stringify({ password: PASSWORD }),
		) =>
			send(
				"/api/auth",
				{ method: "POST", headers: { "cf-connecting-ip": ip }, body },
				{
					passwordRateLimit: {
						limit: async ({ key }) => {
							const count = (attempts.get(key) ?? 0) + 1
							attempts.set(key, count)
							return { success: count <= 10 }
						},
					},
				},
			)

		it.each([
			["an IPv4 address", "192.0.2.1", "192.0.2.1", "192.0.2.2"],
			[
				"an IPv4-mapped one",
				"::ffff:192.0.2.1",
				"::ffff:192.0.2.1",
				"::ffff:192.0.2.2",
			],
			[
				"an IPv6 /64",
				"2001:db8:0:1::1",
				"2001:DB8::1:a:b:c:d",
				"2001:db8:0:2::1",
			],
		])(
			"stops %s at ten attempts, right password included",
			async (_, ip, sameClient, otherClient) => {
				for (let i = 0; i < 10; i++)
					expect((await attemptFrom(ip)).status).toBe(200)

				const limited = await attemptFrom(sameClient)
				expect(limited.status).toBe(429)
				expect((await attemptFrom(otherClient)).status).toBe(200)
			},
		)

		it("counts the attempts it cannot read", async () => {
			for (const body of ["password=hunter2", "{}"])
				for (let i = 0; i < 5; i++)
					expect((await attemptFrom("192.0.2.1", body)).status).toBe(400)

			expect((await attemptFrom("192.0.2.1")).status).toBe(429)
		})
	})
})

describe("the token gate", () => {
	const batch = JSON.stringify({ entries: [review("a")] })

	it.each([
		["GET", undefined],
		["POST", batch],
	])("keeps %s /log away from the database", async (method, body) => {
		const revoked = await tokenFor({ secret: "rotated" })
		for (const headers of [
			{},
			{ authorization: "Bearer " },
			{ authorization: "Bearer wrong" },
			{ authorization: `Basic ${await tokenFor()}` },
			{ authorization: `Bearer ${PASSWORD}` },
			{ authorization: `Bearer ${revoked}` },
		]) {
			const response = await send(
				"/api/log",
				{ method, headers, body },
				noDatabase,
			)
			expect(response.status).toBe(401)
		}
	})

	it("leaves the reads open, and them alone, when the log is public", async () => {
		await push([review("a")])
		const open = { publicReads: true }
		const read = await send("/api/log", {}, open)
		expect(await read.json()).toMatchObject({ entries: [review("a")] })

		const write = await send("/api/log", { method: "POST", body: batch }, open)
		expect(write.status).toBe(401)
	})
})

describe("an unconfigured secret", () => {
	it.each(["password", "secret"] as const)(
		"fails closed without %s",
		async (name) => {
			const logged = vi.spyOn(console, "error").mockImplementation(() => {})
			for (const value of ["", undefined as unknown as string]) {
				const unset = { [name]: value }
				const headers = await bearer()
				expect((await signIn(unset[name] ?? "", unset)).status).not.toBe(200)
				expect((await send("/api/log", { headers }, unset)).status).toBe(500)
				expect((await signIn(PASSWORD, unset)).status).toBe(500)
				expect(logged).toHaveBeenLastCalledWith(
					"POST /api/auth failed:",
					`The ${name} is not configured`,
				)
			}
			logged.mockRestore()
		},
	)
})

describe("GET /log", () => {
	it("starts empty, on a table that does not exist yet", async () => {
		const response = await pull()
		expect(response.status).toBe(200)
		expect(response.headers.get("Cache-Control")).toBe("no-store")
		expect(await response.json()).toEqual({
			entries: [],
			cursor: 0,
			max: 0,
			anchor: null,
		})
	})

	it("pages through the log in push order until the cursor reaches max", async () => {
		await push(reviews(500))
		await push([review("last")])

		const first = (await (await pull(0)).json()) as Record<string, unknown>
		expect(first).toEqual({
			entries: reviews(500),
			cursor: 500,
			max: 501,
			anchor: null,
		})
		expect(await (await pull(500)).json()).toEqual({
			entries: [review("last")],
			cursor: 501,
			max: 501,
			anchor: "id-499",
		})
	})

	it("names the entry at the cursor, so that a client notices another log", async () => {
		await push(reviews(3))
		expect(await (await pull(2)).json()).toMatchObject({ anchor: "id-1" })

		await db.execute("DELETE FROM app_log")
		expect(await (await pull(2)).json()).toEqual({
			entries: [],
			cursor: 2,
			max: 0,
			anchor: null,
		})

		await push([review("x"), review("y"), review("z")])
		expect(await (await pull(2)).json()).toEqual({
			entries: [review("z")],
			cursor: 3,
			max: 3,
			anchor: "y",
		})
	})

	it.each(["", "abc", "-1", "1.5", "1e3", "0x10", "9".repeat(20)])(
		"rejects since=%s",
		async (since) => {
			expect((await pull(since)).status).toBe(400)
		},
	)
})

describe("POST /log", () => {
	it("stores entries as they came", async () => {
		const entry = { id: "a", nested: { list: [1, null, "é"] }, zero: 0 }
		const response = await push([entry])
		expect(response.status).toBe(201)
		expect(await response.json()).toEqual({ inserted: 1 })
		expect(await (await pull()).json()).toMatchObject({ entries: [entry] })
	})

	it("has room for a listen review with the longest text a client keeps", async () => {
		const heard = {
			kind: "review",
			schemaVersion: 1,
			id: "00000000-0000-4000-8000-000000000001",
			at: "2026-12-24T08:00:00.000Z",
			day: "2026-12-24",
			deck: "fi",
			note: "tuuli",
			type: "listen",
			variant: "s2",
			grade: "good",
			answer: "ä".repeat(200),
			ms: 3_600_000,
		}
		expect((await push([heard])).status).toBe(201)
		expect(await (await pull()).json()).toMatchObject({ entries: [heard] })
	})

	it("ignores ids it already has and keeps the first version", async () => {
		await push([review("a")])
		const replay = await push([{ id: "a", changed: true }, review("b")])
		expect(await replay.json()).toEqual({ inserted: 1 })
		expect(await (await pull()).json()).toEqual({
			entries: [review("a"), review("b")],
			cursor: 2,
			max: 2,
			anchor: null,
		})
	})

	it("accepts the largest id, entry and batch", async () => {
		expect((await push([review("x".repeat(64))])).status).toBe(201)
		expect((await push([entryOf(2048)])).status).toBe(201)
		const heavy = reviews(500).map(({ id }) => ({
			...entryOf(2040),
			id,
		}))
		expect((await push(heavy)).status).toBe(201)
	})

	it.each([
		["no entries", undefined],
		["entries that are not a list", "nope"],
		["an empty batch", []],
		["501 entries", reviews(501)],
		["an entry that is not an object", [review("a"), "nope"]],
		["a null entry", [review("a"), null]],
		["an entry without an id", [review("a"), { kind: "review" }]],
		["a numeric id", [review("a"), { id: 5 }]],
		["an empty id", [review("a"), review("")]],
		["a 65-character id", [review("a"), review("x".repeat(65))]],
		["an entry over 2048 bytes", [review("a"), entryOf(2049)]],
		[
			"an entry over 2048 bytes in fewer characters",
			[review("a"), { id: "b", answer: "ä".repeat(1100) }],
		],
	])("rejects %s and stores nothing", async (_, entries) => {
		expect((await push(entries)).status).toBe(400)
		expect(await (await pull()).json()).toMatchObject({ max: 0 })
	})

	it("keeps a character split across two network chunks", async () => {
		const entry = { id: "a", answer: "hyvää" }
		const bytes = new TextEncoder().encode(JSON.stringify({ entries: [entry] }))
		const middleOfCharacter = bytes.indexOf(0xc3) + 1
		const body = new ReadableStream({
			start(controller) {
				controller.enqueue(bytes.slice(0, middleOfCharacter))
				controller.enqueue(bytes.slice(middleOfCharacter))
				controller.close()
			},
		})
		await send("/api/log", {
			method: "POST",
			headers: await bearer(),
			body,
			duplex: "half",
		} as never)
		expect(await (await pull()).json()).toMatchObject({ entries: [entry] })
	})

	it("rejects a body that is not JSON or never ends", async () => {
		const headers = await bearer()
		const attempt = (body: string | ReadableStream) =>
			send("/api/log", {
				method: "POST",
				headers,
				body,
				duplex: "half",
			} as never)
		expect((await attempt("not json")).status).toBe(400)

		const endless = new ReadableStream({
			pull: (controller) => controller.enqueue(new Uint8Array(65_536)),
		})
		expect((await attempt(endless)).status).toBe(400)
	})
})

describe("queryLog", () => {
	it("reads the log, on a database that holds nothing yet too", async () => {
		const ids = async () => {
			const [{ rows }] = await queryLog(backend(), ["SELECT id FROM app_log"])
			return rows.map((row) => row.id)
		}
		expect(await ids()).toEqual([])
		await push([review("a"), review("b")])
		expect(await ids()).toEqual(["a", "b"])
	})
})

describe("a failing database", () => {
	it("answers 500 without leaking why", async () => {
		const logged = vi.spyOn(console, "error").mockImplementation(() => {})
		const headers = await bearer()
		const response = await send(
			"/api/log",
			{ headers },
			{
				connect: () => {
					throw new Error("SQLITE_BUSY")
				},
			},
		)
		expect(response.status).toBe(500)
		expect(await response.text()).not.toContain("SQLITE_BUSY")
		expect(logged).toHaveBeenCalledWith("GET /api/log failed:", "SQLITE_BUSY")
		logged.mockRestore()
	})
})

describe("a page of another origin", () => {
	it.each(["GET", "POST", "OPTIONS"])(
		"gets no CORS header on %s, so its browser shows it nothing",
		async (method) => {
			const headers = { origin: "https://evil.example" }
			const response = await send("/api/log", { method, headers }, noDatabase)
			expect(
				[...response.headers.keys()].filter((name) =>
					name.startsWith("access-control-"),
				),
			).toEqual([])
		},
	)
})

describe("anything else", () => {
	it.each(["/api", "/api/", "/api/log/", "/api/auth/x", "/log", "/auth"])(
		"answers 404 on %s",
		async (path) => {
			const response = await send(path, {}, noDatabase)
			expect(response.status).toBe(404)
			expect(response.headers.get("Cache-Control")).toBe("no-store")
		},
	)

	it.each([
		["GET", "/api/auth", "POST"],
		["DELETE", "/api/log", "GET, POST"],
		["OPTIONS", "/api/log", "GET, POST"],
	])("answers 405 on %s %s", async (method, path, allow) => {
		const response = await send(path, { method }, noDatabase)
		expect(response.status).toBe(405)
		expect(response.headers.get("Allow")).toBe(allow)
	})
})
