import { describe, it, expect, vi, afterEach } from "vitest"
import {
	buildBggMeta,
	fetchBoardGame,
	parseBggItem,
	resolveBggMediumImage,
	type BggGame,
} from "../../src/catalogue/sources/bgg"

afterEach(() => vi.unstubAllGlobals())

const originalCover =
	"https://cf.geekdo-images.com/abc__original/img/sig=/0x0/filters:format(png)/pic8303080.png"
const mediumCover =
	"https://cf.geekdo-images.com/abc__medium/img/sig=/fit-in/500x500/filters:no_upscale():strip_icc()/pic8303080.png"

function imagesResponse(images: unknown) {
	return { ok: true, json: async () => ({ images }) }
}

function makeGame(overrides: Partial<BggGame> = {}): BggGame {
	return {
		id: 13,
		name: "Catan",
		year: 1995,
		image: "https://example.com/catan.jpg",
		designers: ["Klaus Teuber"],
		publishers: ["Kosmos", "Catan Studio"],
		categories: ["Negotiation", "Economic"],
		mechanics: ["Dice Rolling", "Trading"],
		...overrides,
	}
}

describe("buildBggMeta", () => {
	it("returns a pipe-separated string for a full game", () => {
		expect(buildBggMeta(makeGame())).toBe(
			"Klaus Teuber | Kosmos, Catan Studio | Negotiation, Economic | Dice Rolling, Trading",
		)
	})

	it("omits empty link lists", () => {
		expect(buildBggMeta(makeGame({ designers: [], mechanics: [] }))).toBe(
			"Kosmos, Catan Studio | Negotiation, Economic",
		)
	})

	it("returns an empty string when every list is empty", () => {
		const empty = makeGame({
			designers: [],
			publishers: [],
			categories: [],
			mechanics: [],
		})
		expect(buildBggMeta(empty)).toBe("")
	})
})

describe("parseBggItem", () => {
	it("returns null for a missing item", () => {
		expect(parseBggItem(undefined)).toBeNull()
	})

	it("normalises a fully populated item", () => {
		const game = parseBggItem({
			id: "13",
			name: [
				{ type: "primary", value: "Catan" },
				{ type: "alternate", value: "Die Siedler von Catan" },
			],
			yearpublished: { value: "1995" },
			image: "https://example.com/catan.jpg",
			link: [
				{ type: "boardgamedesigner", value: "Klaus Teuber" },
				{ type: "boardgamepublisher", value: "Kosmos" },
				{ type: "boardgamecategory", value: "Negotiation" },
				{ type: "boardgamemechanic", value: "Trading" },
				{ type: "boardgamefamily", value: "Ignored Family" },
			],
		})
		expect(game).toEqual({
			id: 13,
			name: "Catan",
			year: 1995,
			image: "https://example.com/catan.jpg",
			designers: ["Klaus Teuber"],
			publishers: ["Kosmos"],
			categories: ["Negotiation"],
			mechanics: ["Trading"],
		})
	})

	it("prefers the primary name regardless of its position", () => {
		const game = parseBggItem({
			id: 1,
			name: [
				{ type: "alternate", value: "Alt" },
				{ type: "primary", value: "Real" },
			],
			link: [],
		})
		expect(game?.name).toBe("Real")
	})

	it("coerces a single name object into the primary name", () => {
		const game = parseBggItem({
			id: 1,
			name: { type: "primary", value: "Solo" },
			link: [],
		})
		expect(game?.name).toBe("Solo")
	})

	it("falls back to the first name when none is marked primary", () => {
		const game = parseBggItem({
			id: 1,
			name: [{ type: "alternate", value: "Only" }],
			link: [],
		})
		expect(game?.name).toBe("Only")
	})

	it("coerces a single link object into a one-element list", () => {
		const game = parseBggItem({
			id: 1,
			name: { type: "primary", value: "X" },
			link: { type: "boardgamedesigner", value: "Solo Designer" },
		})
		expect(game?.designers).toEqual(["Solo Designer"])
	})

	it("groups several links of the same type", () => {
		const game = parseBggItem({
			id: 1,
			name: { type: "primary", value: "X" },
			link: [
				{ type: "boardgamemechanic", value: "Drafting" },
				{ type: "boardgamemechanic", value: "Set Collection" },
			],
		})
		expect(game?.mechanics).toEqual(["Drafting", "Set Collection"])
	})

	it("leaves optional fields undefined and lists empty when absent", () => {
		const game = parseBggItem({
			id: 42,
			name: { type: "primary", value: "Minimal" },
		})
		expect(game).toEqual({
			id: 42,
			name: "Minimal",
			year: undefined,
			image: undefined,
			designers: [],
			publishers: [],
			categories: [],
			mechanics: [],
		})
	})
})

describe("resolveBggMediumImage", () => {
	it("returns the medium variant from the images API", async () => {
		const fetchMock = vi
			.fn()
			.mockResolvedValue(imagesResponse({ medium: { src: mediumCover } }))
		vi.stubGlobal("fetch", fetchMock)

		expect(await resolveBggMediumImage(originalCover)).toBe(mediumCover)
		expect(fetchMock.mock.calls[0][0]).toBe(
			"https://api.geekdo.com/api/images/8303080",
		)
	})

	it.each([
		["the API answers an error", { ok: false, json: async () => ({}) }],
		["the response has no medium variant", imagesResponse({ small: {} })],
	])("keeps the original when %s", async (_, response) => {
		vi.stubGlobal("fetch", vi.fn().mockResolvedValue(response))
		expect(await resolveBggMediumImage(originalCover)).toBe(originalCover)
	})

	it("keeps the original when the request fails", async () => {
		vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("offline")))
		expect(await resolveBggMediumImage(originalCover)).toBe(originalCover)
	})

	it("keeps a URL with no pic id without calling the API", async () => {
		const fetchMock = vi.fn()
		vi.stubGlobal("fetch", fetchMock)

		const url = "https://example.com/catan.jpg"
		expect(await resolveBggMediumImage(url)).toBe(url)
		expect(fetchMock).not.toHaveBeenCalled()
	})
})

describe("fetchBoardGame", () => {
	it("stores the medium cover", async () => {
		const xml = `<items><item id="13"><name type="primary" value="Catan"/><image>${originalCover}</image></item></items>`
		vi.stubGlobal(
			"fetch",
			vi
				.fn()
				.mockResolvedValueOnce({ ok: true, text: async () => xml })
				.mockResolvedValueOnce(
					imagesResponse({ medium: { src: mediumCover } }),
				),
		)

		expect((await fetchBoardGame(13))?.image).toBe(mediumCover)
	})

	it("decodes the apostrophes BGG escapes", async () => {
		const xml = `<items><item id="191189"><name type="primary" value="Aeon&#039;s End"/></item></items>`
		vi.stubGlobal(
			"fetch",
			vi.fn().mockResolvedValueOnce({ ok: true, text: async () => xml }),
		)

		expect((await fetchBoardGame(191189))?.name).toBe("Aeon's End")
	})
})
