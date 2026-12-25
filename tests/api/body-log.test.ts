// @vitest-environment node
import { describe, expect, it } from "vitest"
import { GET, POST } from "../../src/pages/api/body/log"
import {
	createEndpointContext,
	createMockDbClient,
	parseJsonResponse,
} from "../helpers"

const strengthEntry = {
	id: "11111111-1111-4111-8111-111111111111",
	kind: "strength",
	schemaVersion: 1,
	date: "2026-08-17",
	session: "strength-a",
	ref: "back-squat",
	set: 1,
	kg: 60,
	reps: 5,
	rir: 2,
	unit: "reps",
}

describe("GET /api/body/log", () => {
	it("pages entries from the cursor and reports the next one", async () => {
		const client = createMockDbClient({
			"SELECT rowid, entry": (args) =>
				(args[0] as number) < 7
					? [{ rowid: 7, entry: JSON.stringify(strengthEntry) }]
					: [],
			"COALESCE(MAX(rowid)": [{ max: 7 }],
		})
		const response = await GET(
			createEndpointContext("/api/body/log?since=0"),
			client,
		)
		expect(response.status).toBe(200)
		const body = await parseJsonResponse<{
			entries: unknown[]
			cursor: number
			max: number
		}>(response)
		expect(body.entries).toEqual([strengthEntry])
		expect(body.cursor).toBe(7)
		expect(body.max).toBe(7)
		expect(response.headers.get("Cache-Control")).toBe("no-store")
	})

	it("keeps the cursor put and reports max when nothing is new", async () => {
		const response = await GET(
			createEndpointContext("/api/body/log?since=7"),
			createMockDbClient({ "COALESCE(MAX(rowid)": [{ max: 2 }] }),
		)
		const body = await parseJsonResponse<{
			entries: unknown[]
			cursor: number
			max: number
		}>(response)
		expect(body.entries).toEqual([])
		expect(body.cursor).toBe(7)
		expect(body.max).toBe(2)
	})

	it.each(["abc", "", "-1", "1.5"])(
		"rejects the malformed cursor « %s »",
		async (since) => {
			const response = await GET(
				createEndpointContext(`/api/body/log?since=${since}`),
				createMockDbClient(),
			)
			expect(response.status).toBe(400)
		},
	)
})

describe("POST /api/body/log", () => {
	it("refuses entries with a 503 that Body's page can read", () => {
		const response = POST(
			createEndpointContext("/api/body/log", {
				method: "POST",
				headers: { origin: "https://body.goulven-clech.dev" },
				body: JSON.stringify({ entries: [strengthEntry] }),
			}),
		)
		expect(response.status).toBe(503)
		expect(response.headers.get("Access-Control-Allow-Origin")).toBe(
			"https://body.goulven-clech.dev",
		)
	})
})
