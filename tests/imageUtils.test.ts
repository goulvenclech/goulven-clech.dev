// @vitest-environment node
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import sharp from "sharp"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { fetchImageWithBuildCache } from "../src/imageUtils"

const DAY_MS = 24 * 60 * 60 * 1000

let cacheDirectory: string

beforeEach(async () => {
	cacheDirectory = await mkdtemp(path.join(tmpdir(), "build-image-"))
	vi.useFakeTimers({ toFake: ["Date"] })
	vi.setSystemTime(new Date("2026-11-01T00:00:00Z"))
	vi.spyOn(console, "info").mockImplementation(() => {})
})

afterEach(async () => {
	vi.useRealTimers()
	vi.restoreAllMocks()
	await rm(cacheDirectory, { recursive: true, force: true })
})

const fetchCover = () =>
	fetchImageWithBuildCache({
		url: "https://covers.openlibrary.org/b/isbn/123-L.jpg",
		service: "Open Library",
		block: "BookBlock",
		cacheDirectory,
	})

const respondWith = (body: BodyInit | null, status = 200) =>
	vi
		.spyOn(globalThis, "fetch")
		.mockReset()
		.mockResolvedValue(new Response(body, { status }))

const blank = (width: number, height: number) =>
	sharp({ create: { width, height, channels: 3, background: "#fff" } })

const bytesOf = (src: string) => Buffer.from(src.split(",")[1]!, "base64")

describe("fetchImageWithBuildCache", () => {
	it("returns the image itself with its real size", async () => {
		const png = await blank(120, 180).png().toBuffer()
		respondWith(new Uint8Array(png))

		const { src, width, height } = await fetchCover()

		expect({ width, height }).toEqual({ width: 120, height: 180 })
		expect(src).toMatch(/^data:image\/png;base64,/)
		expect(bytesOf(src).equals(png)).toBe(true)
	})

	it("reports EXIF-rotated JPEGs as browsers display them", async () => {
		const rotated = await blank(40, 30)
			.jpeg()
			.withMetadata({ orientation: 6 })
			.toBuffer()
		respondWith(new Uint8Array(rotated))

		expect(await fetchCover()).toMatchObject({ width: 30, height: 40 })
	})

	it("reuses the previous build's image during an outage", async () => {
		const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
		respondWith(new Uint8Array(await blank(120, 180).png().toBuffer()))
		const cover = await fetchCover()

		respondWith(null, 504)
		vi.setSystemTime(Date.now() + 2 * DAY_MS)
		expect(await fetchCover()).toEqual(cover)
		expect(warn).toHaveBeenCalledWith(expect.stringContaining("HTTP 504"))
	})

	it("fails without a cached image, whether the host is down or sends no image", async () => {
		respondWith(null, 504)
		await expect(fetchCover()).rejects.toThrow("HTTP 504")
		respondWith("<h1>Under maintenance</h1>")
		await expect(fetchCover()).rejects.toThrow("No cached response")
	})
})
