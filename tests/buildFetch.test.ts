// @vitest-environment node
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { fetchJsonWithBuildCache, redactUrl } from "../src/buildFetch"

const URL_WITH_KEY =
	"https://places.googleapis.com/v1/places/abc?fields=id&key=secret-token"
const DAY_MS = 24 * 60 * 60 * 1000

let cacheDirectory: string

beforeEach(async () => {
	cacheDirectory = await mkdtemp(path.join(tmpdir(), "build-fetch-"))
	vi.useFakeTimers({ toFake: ["Date"] })
	vi.setSystemTime(new Date("2026-11-01T00:00:00Z"))
	vi.spyOn(console, "info").mockImplementation(() => {})
})

afterEach(async () => {
	vi.useRealTimers()
	vi.restoreAllMocks()
	await rm(cacheDirectory, { recursive: true, force: true })
})

function request(url = URL_WITH_KEY) {
	return {
		url,
		service: "Google Maps",
		block: "MapsBlock",
		isUsable: (data: { id?: string }) => typeof data.id === "string",
		cacheDirectory,
	}
}

function respondWith(body: unknown, status = 200) {
	return vi
		.spyOn(globalThis, "fetch")
		.mockReset()
		.mockResolvedValue(
			new Response(JSON.stringify(body), { status, statusText: "Nope" }),
		)
}

function failWith(error: Error) {
	return vi.spyOn(globalThis, "fetch").mockReset().mockRejectedValue(error)
}

describe("redactUrl", () => {
	it.each([
		["https://example.com/a?key=S&b=1", "https://example.com/a?b=1"],
		["https://example.com/a?b=1&key=S&c=2", "https://example.com/a?b=1&c=2"],
		["https://example.com/a?b=1&key=S", "https://example.com/a?b=1"],
		["https://example.com/a?key=S", "https://example.com/a"],
	])("drops the API key from %s", (url, expected) => {
		expect(redactUrl(url)).toBe(expected)
	})

	it("leaves the rest of the URL byte for byte", () => {
		const url =
			"https://openlibrary.org/api/books.json?bibkeys=ISBN:978&fields=id,displayName&monkey=1"
		expect(redactUrl(url)).toBe(url)
	})
})

describe("fetchJsonWithBuildCache", () => {
	it("returns the fresh response and logs the fetch without the query", async () => {
		respondWith({ id: "abc" })

		await expect(fetchJsonWithBuildCache(request())).resolves.toEqual({
			id: "abc",
		})
		expect(console.info).toHaveBeenCalledWith(
			"Google Maps request from MapsBlock for https://places.googleapis.com/v1/places/abc fetched and cached.",
		)
	})

	it("serves a response cached less than a day ago without fetching, and logs its age", async () => {
		respondWith({ id: "abc" })
		await fetchJsonWithBuildCache(request())
		vi.setSystemTime(Date.now() + DAY_MS - 1)
		const fetchSpy = respondWith({ id: "newer" })

		await expect(fetchJsonWithBuildCache(request())).resolves.toEqual({
			id: "abc",
		})
		expect(fetchSpy).not.toHaveBeenCalled()
		expect(console.info).toHaveBeenLastCalledWith(
			"Google Maps request from MapsBlock for https://places.googleapis.com/v1/places/abc served from the build cache, cached 1440 min ago.",
		)
	})

	it("refetches once the cached response is a day old", async () => {
		respondWith({ id: "abc" })
		await fetchJsonWithBuildCache(request())
		vi.setSystemTime(Date.now() + DAY_MS)
		respondWith({ id: "newer" })

		await expect(fetchJsonWithBuildCache(request())).resolves.toEqual({
			id: "newer",
		})
	})

	it("falls back on the stale cached response and warns with service, block, URL and cause", async () => {
		respondWith({ id: "abc" })
		await fetchJsonWithBuildCache(request())
		vi.setSystemTime(Date.now() + 3 * DAY_MS)
		failWith(new TypeError("fetch failed", { cause: new Error("ECONNRESET") }))
		const warn = vi.spyOn(console, "warn").mockImplementation(() => {})

		await expect(fetchJsonWithBuildCache(request())).resolves.toEqual({
			id: "abc",
		})
		const message = warn.mock.calls[0]?.[0] as string
		expect(message).toContain("Google Maps request from MapsBlock failed")
		expect(message).toContain(
			"https://places.googleapis.com/v1/places/abc?fields=id",
		)
		expect(message).toContain("fetch failed (ECONNRESET)")
		expect(message).toContain("2026-11-01T00:00:00.000Z")
		expect(message).not.toContain("secret-token")
	})

	it("still falls back on a response cached 7 days ago", async () => {
		respondWith({ id: "abc" })
		await fetchJsonWithBuildCache(request())
		vi.setSystemTime(Date.now() + 7 * DAY_MS)
		failWith(new TypeError("fetch failed"))
		vi.spyOn(console, "warn").mockImplementation(() => {})

		await expect(fetchJsonWithBuildCache(request())).resolves.toEqual({
			id: "abc",
		})
	})

	it("fails once the cached response is more than 7 days old", async () => {
		respondWith({ id: "abc" })
		await fetchJsonWithBuildCache(request())
		vi.setSystemTime(Date.now() + 7 * DAY_MS + 1)
		respondWith({ error: "denied" }, 403)

		await expect(fetchJsonWithBuildCache(request())).rejects.toThrow(
			"Google Maps request from MapsBlock failed for https://places.googleapis.com/v1/places/abc?fields=id: HTTP 403 Nope. The response cached on 2026-11-01T00:00:00.000Z is more than 7 days old.",
		)
	})

	it("throws naming service, block, URL and status when nothing is cached", async () => {
		respondWith({ error: "denied" }, 403)

		const failure = fetchJsonWithBuildCache(request())

		await expect(failure).rejects.toThrow(
			"Google Maps request from MapsBlock failed for https://places.googleapis.com/v1/places/abc?fields=id: HTTP 403 Nope. No cached response to fall back on.",
		)
		await expect(failure).rejects.not.toThrow("secret-token")
	})

	it("treats an unusable response as a failure and keeps the cached one", async () => {
		respondWith({ id: "abc" })
		await fetchJsonWithBuildCache(request())
		vi.setSystemTime(Date.now() + 3 * DAY_MS)
		respondWith({})
		vi.spyOn(console, "warn").mockImplementation(() => {})

		await expect(fetchJsonWithBuildCache(request())).resolves.toEqual({
			id: "abc",
		})
		vi.setSystemTime(Date.now() + DAY_MS)
		failWith(new TypeError("fetch failed"))
		await expect(fetchJsonWithBuildCache(request())).resolves.toEqual({
			id: "abc",
		})
	})

	it("fails on an unusable response when nothing is cached", async () => {
		respondWith({})

		await expect(fetchJsonWithBuildCache(request())).rejects.toThrow(
			"the response lacks the data the block renders",
		)
	})
})
