import { execFileSync, spawn, type ChildProcess } from "node:child_process"
import { once } from "node:events"
import { mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { parseEnv } from "node:util"
import { afterAll, beforeAll, expect, it, vi } from "vitest"
import packageJson from "../package.json" with { type: "json" }

const API = "http://localhost:8787"
const DATABASE = "http://127.0.0.1:8089"
const CONTAINER = "mind-libsql-e2e"
const IMAGE = packageJson.scripts.db.split(" ").at(-1)!
const VARS_FILE = ".dev.vars.example"
const { CATALOGUE_PASSWORD } = parseEnv(readFileSync(VARS_FILE, "utf8"))

/** `wrangler dev` keeps its rate limit counters on disk between runs. */
const state = mkdtempSync(join(tmpdir(), "mind-api-e2e-"))
let worker: ChildProcess | undefined

beforeAll(async () => {
	execFileSync("docker", [
		...["run", "--rm", "--detach", "--name", CONTAINER],
		...["--publish", "127.0.0.1:8089:8080", IMAGE],
	])
	await vi.waitFor(
		async () => expect((await fetch(`${DATABASE}/health`)).ok).toBe(true),
		{ timeout: 20_000, interval: 200 },
	)

	worker = spawn(
		"wrangler",
		["dev", "--env-file", VARS_FILE, "--persist-to", state],
		{ stdio: ["ignore", "pipe", "inherit"] },
	)
	let output = ""
	worker.stdout!.on("data", (chunk: Buffer) => (output += chunk.toString()))
	// Another server may hold the port.
	await vi.waitFor(() => expect(output).toContain(`Ready on ${API}`), {
		timeout: 30_000,
		interval: 200,
	})
})

afterAll(async () => {
	if (worker?.exitCode === null) {
		worker.kill()
		await once(worker, "exit")
	}
	rmSync(state, { recursive: true })
	execFileSync("docker", ["stop", CONTAINER])
})

const signIn = (password: string) =>
	fetch(`${API}/auth`, {
		method: "POST",
		body: JSON.stringify({ password }),
	})

let headers: { authorization: string }
const entries = ["a", "b"].map((id) => ({ id, answer: "hyvää päivää" }))

const push = () =>
	fetch(`${API}/log`, {
		method: "POST",
		headers,
		body: JSON.stringify({ entries }),
	})

it("refuses a wrong password", async () => {
	expect((await signIn("wrong")).status).toBe(401)
})

it("trades the right password for a token", async () => {
	const response = await signIn(CATALOGUE_PASSWORD!)
	expect(response.status).toBe(200)
	const { token } = (await response.json()) as { token: string }
	headers = { authorization: `Bearer ${token}` }
})

it("refuses a pull or a push without the token", async () => {
	expect((await fetch(`${API}/log`)).status).toBe(401)
	const push = await fetch(`${API}/log`, { method: "POST", body: "{}" })
	expect(push.status).toBe(401)
})

it("pulls back what was pushed", async () => {
	const pushed = await push()
	expect(pushed.status).toBe(201)
	expect(await pushed.json()).toEqual({ inserted: 2 })

	const pulled = await fetch(`${API}/log?since=0`, { headers })
	expect(await pulled.json()).toEqual({
		entries,
		cursor: 2,
		max: 2,
		anchor: null,
	})
})

it("inserts nothing on a replayed push", async () => {
	expect(await (await push()).json()).toEqual({ inserted: 0 })
	const pulled = await fetch(`${API}/log?since=2`, { headers })
	expect(await pulled.json()).toEqual({
		entries: [],
		cursor: 2,
		max: 2,
		anchor: "b",
	})
})

it("limits the eleventh password attempt of the minute", async () => {
	// Two were spent above.
	for (let attempt = 3; attempt <= 10; attempt++)
		expect((await signIn("wrong")).status).toBe(401)
	expect((await signIn(CATALOGUE_PASSWORD!)).status).toBe(429)
})
