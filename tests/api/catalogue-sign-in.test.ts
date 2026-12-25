// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { isSignedIn } from "../../src/catalogue/signIn"
import { deriveSyncToken } from "../../src/bodyLog"
import { POST } from "../../src/pages/api/catalogue/sign-in"
import { createCookieJar, createEndpointContext } from "../helpers"

describe("POST /api/catalogue/sign-in", () => {
	let cookies: ReturnType<typeof createCookieJar>

	const post = (body: BodyInit) =>
		POST(
			createEndpointContext("/api/catalogue/sign-in", {
				method: "POST",
				body,
				cookies,
			}),
		)

	beforeEach(() => {
		cookies = createCookieJar()
		vi.stubEnv("CATALOGUE_PASSWORD", "secret")
		vi.stubEnv("BODY_SYNC_SECRET", "stub-sync-secret")
	})

	afterEach(() => {
		vi.unstubAllEnvs()
		vi.restoreAllMocks()
	})

	it("signs the browser in with a cookie that scripts can't read", async () => {
		const response = await post(JSON.stringify({ password: "secret" }))

		expect(response.status).toBe(200)
		expect(isSignedIn(cookies)).toBe(true)
		const [name, token, options] = vi.mocked(cookies.set).mock.calls[0]!
		expect(options).toMatchObject({
			httpOnly: true,
			secure: true,
			sameSite: "strict",
			path: "/api/catalogue/reviews",
			maxAge: expect.toSatisfy((seconds: number) => seconds > 0),
		})
		expect(`${name}=${token} ${await response.text()}`).not.toContain("secret")
	})

	it.each(['{"password":"nope"}', '{"password":42}', "{}", "null"])(
		"refuses %s",
		async (body) => {
			expect((await post(body)).status).toBe(401)
			expect(cookies.set).not.toHaveBeenCalled()
		},
	)

	it("answers 400 to a body that isn't JSON, without logging it", async () => {
		const warn = vi.spyOn(console, "warn")
		const error = vi.spyOn(console, "error")
		expect((await post("not json")).status).toBe(400)
		expect([...warn.mock.calls, ...error.mock.calls]).toEqual([])
	})

	it.each(["CATALOGUE_PASSWORD", "BODY_SYNC_SECRET"])(
		"signs every browser out when %s changes",
		async (name) => {
			await post(JSON.stringify({ password: "secret" }))
			vi.stubEnv(name, "rotated")
			expect(isSignedIn(cookies)).toBe(false)
		},
	)

	it("doesn't take Body's token for a sign-in", async () => {
		await post(JSON.stringify({ password: "secret" }))
		const [name] = vi.mocked(cookies.set).mock.calls[0]!
		cookies.set(name, deriveSyncToken("stub-sync-secret", "secret"))
		expect(isSignedIn(cookies)).toBe(false)
	})

	it.each([
		["BODY_SYNC_SECRET", "secret"],
		["CATALOGUE_PASSWORD", ""],
	])("fails closed without %s", async (name, password) => {
		vi.stubEnv(name, "")
		vi.spyOn(console, "error").mockImplementation(() => {})
		const response = await post(JSON.stringify({ password }))
		expect(response.status).toBe(500)
		expect(cookies.set).not.toHaveBeenCalled()
	})
})
