import { afterAll, beforeAll, describe, expect, it } from "vitest"
import type { Client } from "@libsql/client"
import {
	buildSelectQuery,
	parseReviewQuery,
} from "../src/catalogue/reviewQueries"
import { createCatalogueDb } from "./helpers"

const urlOf = (qs: string) => new URL(`http://localhost:4321/catalogue.md${qs}`)

const parseQuery = (url: URL) => parseReviewQuery(url, 20)

describe("a query, run on the reviews", () => {
	let client: Client

	// A review entered through the form is dated at midnight UTC.
	beforeAll(async () => {
		client = await createCatalogueDb([
			{
				source_name: "Hollow Knight",
				source: "IGDB",
				rating: 6,
				emotions: [1, 2],
				comment: "A masterpiece",
				meta: "Metroidvania | Team Cherry",
				inserted_at: "2023-01-01T00:00:00.000Z",
			},
			{
				source_name: "Celeste",
				source: "IGDB",
				rating: 5,
				emotions: [2],
				comment: "Hard and kind",
				meta: "Platformer",
				inserted_at: "2023-06-15T10:00:00.000Z",
			},
			{
				source_name: "Arrival",
				source: "TMDB_MOVIE",
				rating: 6,
				emotions: [3],
				comment: "The witness of a language",
				meta: "Sci-fi | Denis Villeneuve",
				inserted_at: "2023-12-31T23:59:59.500Z",
			},
			{
				source_name: "The Witness",
				source: "IGDB",
				rating: 4,
				emotions: [12],
				comment: "",
				meta: "Puzzle",
				inserted_at: "2024-02-29T00:00:00.000Z",
			},
			{
				source_name: "Root",
				source: "BGG",
				rating: 4,
				emotions: [2, 3],
				comment: "Cute and cruel",
				meta: "Asymmetric",
				inserted_at: "2024-02-29T00:00:00.000Z",
			},
			{
				source_name: "Dune",
				source: "OPENLIBRARY",
				rating: 3,
				emotions: [],
				comment: "Long",
				meta: "Frank Herbert",
				inserted_at: "2025-03-10T08:00:00.000Z",
			},
		])
	})

	afterAll(() => client.close())

	const titles = async (qs: string) => {
		const { filters, limit, offset } = parseQuery(urlOf(qs))
		const { rows } = await client.execute(
			buildSelectQuery({ ...filters, limit, offset }),
		)
		return rows.map((row) => row.source_name)
	}

	it("lists the latest first, and the last entered first within a day", async () => {
		expect(await titles("")).toEqual([
			"Dune",
			"Root",
			"The Witness",
			"Arrival",
			"Celeste",
			"Hollow Knight",
		])
	})

	it("sorts by rating on request, then as above", async () => {
		expect(await titles("?sort=rating")).toEqual([
			"Arrival",
			"Hollow Knight",
			"Celeste",
			"Root",
			"The Witness",
			"Dune",
		])
	})

	it("pages through a day's reviews without skipping or repeating one", async () => {
		const pages = await Promise.all(
			[0, 2, 4].map((offset) => titles(`?limit=2&offset=${offset}`)),
		)
		expect(pages.flat()).toEqual(await titles(""))
	})

	it("keeps that order on a table without the indexes that happen to give it", async () => {
		const unindexed = await createCatalogueDb(
			["first", "second", "third"].map((source_name) => ({ source_name })),
		)
		const { rows: indexes } = await unindexed.execute(
			"SELECT name FROM sqlite_master WHERE type = 'index' AND sql IS NOT NULL",
		)
		for (const { name } of indexes)
			await unindexed.execute(`DROP INDEX ${name}`)

		for (const sort of ["date", "rating"] as const) {
			const { rows } = await unindexed.execute(
				buildSelectQuery({ limit: 3, sort }),
			)
			expect(rows.map((row) => row.source_name)).toEqual([
				"third",
				"second",
				"first",
			])
		}
		unindexed.close()
	})

	it("keeps the reviews that carry the emotion, and no id that only contains it", async () => {
		expect(await titles("?emotion=2")).toEqual([
			"Root",
			"Celeste",
			"Hollow Knight",
		])
	})

	it("searches the title, the comment and the details, whatever the case", async () => {
		expect(await titles("?query=witness")).toEqual(["The Witness", "Arrival"])
		expect(await titles("?query=HERBERT")).toEqual(["Dune"])
	})

	it("filters on the rating and on the source", async () => {
		expect(await titles("?rating=6")).toEqual(["Arrival", "Hollow Knight"])
		expect(await titles("?source=BGG")).toEqual(["Root"])
	})

	it("keeps only what passes every filter", async () => {
		expect(await titles("?source=IGDB&rating=6&emotion=1")).toEqual([
			"Hollow Knight",
		])
		expect(await titles("?source=BGG&rating=6")).toEqual([])
	})

	it("holds a year from its first midnight to its last second", async () => {
		expect(await titles("?year=2023")).toEqual([
			"Arrival",
			"Celeste",
			"Hollow Knight",
		])
	})

	it("includes the days given as after and before", async () => {
		expect(await titles("?after=2023-06-15&before=2024-02-29")).toEqual([
			"Root",
			"The Witness",
			"Arrival",
			"Celeste",
		])
	})

	it("includes the row stored at the very instant of a bound", async () => {
		const arrival = "2023-12-31T23:59:59.500Z"
		expect(await titles(`?after=${arrival}&before=${arrival}`)).toEqual([
			"Arrival",
		])
	})

	it("includes the rows stored within the second a bound names", async () => {
		expect(await titles("?after=2023-12-31T23:59:59Z&year=2023")).toEqual([
			"Arrival",
		])
		expect(await titles("?before=2023-12-31T23:59:59Z&year=2023")).toContain(
			"Arrival",
		)
	})

	it("drops an invalid filter", async () => {
		expect(
			await titles("?rating=abc&emotion=abc&source=BOGUS&after=nonsense"),
		).toHaveLength(6)
	})
})

describe("parseQuery", () => {
	it("returns defaults for an empty query string", () => {
		const parsed = parseQuery(urlOf(""))
		expect(parsed.limit).toBe(20)
		expect(parsed.offset).toBe(0)
		expect(parsed.filters).toEqual({
			search: undefined,
			rating: undefined,
			emotion: undefined,
			source: undefined,
			sort: "date",
		})
	})

	it("parses every supported filter", () => {
		const parsed = parseQuery(
			urlOf(
				"?query=hi&rating=6&emotion=3&source=IGDB&sort=rating&limit=25&offset=50",
			),
		)
		expect(parsed.limit).toBe(25)
		expect(parsed.offset).toBe(50)
		expect(parsed.filters).toEqual({
			search: "hi",
			rating: 6,
			emotion: 3,
			source: "IGDB",
			sort: "rating",
		})
	})

	it("clamps limit to 1..100", () => {
		expect(parseQuery(urlOf("?limit=0")).limit).toBe(1)
		expect(parseQuery(urlOf("?limit=500")).limit).toBe(100)
		expect(parseQuery(urlOf("?limit=abc")).limit).toBe(20)
	})

	it("rejects out-of-range rating", () => {
		expect(parseQuery(urlOf("?rating=0")).filters.rating).toBeUndefined()
		expect(parseQuery(urlOf("?rating=7")).filters.rating).toBeUndefined()
		expect(parseQuery(urlOf("?rating=abc")).filters.rating).toBeUndefined()
	})

	it("keeps any well-formed emotion id but drops non-integers", () => {
		expect(parseQuery(urlOf("?emotion=99999")).filters.emotion).toBe(99999)
		expect(parseQuery(urlOf("?emotion=3")).filters.emotion).toBe(3)
		expect(parseQuery(urlOf("?emotion=abc")).filters.emotion).toBeUndefined()
		expect(parseQuery(urlOf("?emotion=3.5")).filters.emotion).toBeUndefined()
	})

	it("rejects unknown sources but accepts the canonical set", () => {
		expect(parseQuery(urlOf("?source=BOGUS")).filters.source).toBeUndefined()
		expect(parseQuery(urlOf("?source=TMDB_MOVIE")).filters.source).toBe(
			"TMDB_MOVIE",
		)
	})

	it("falls back to sort=date for unknown sort values", () => {
		expect(parseQuery(urlOf("?sort=banana")).filters.sort).toBe("date")
	})

	it("ignores negative or non-numeric offsets", () => {
		expect(parseQuery(urlOf("?offset=-5")).offset).toBe(0)
		expect(parseQuery(urlOf("?offset=abc")).offset).toBe(0)
	})

	it("resolves year into an inclusive date range", () => {
		const { dateFrom, dateTo } = parseQuery(urlOf("?year=2023")).filters
		expect(dateFrom).toBe("2023-01-01T00:00:00.000Z")
		expect(dateTo).toBe("2023-12-31T23:59:59.999Z")
	})

	it("resolves after/before day bounds inclusively", () => {
		const { dateFrom, dateTo } = parseQuery(
			urlOf("?after=2023-06-01&before=2023-06-30"),
		).filters
		expect(dateFrom).toBe("2023-06-01T00:00:00.000Z")
		expect(dateTo).toBe("2023-06-30T23:59:59.999Z")
	})

	it("intersects year with after (latest start, earliest end)", () => {
		const { dateFrom, dateTo } = parseQuery(
			urlOf("?year=2023&after=2023-07-01"),
		).filters
		expect(dateFrom).toBe("2023-07-01T00:00:00.000Z")
		expect(dateTo).toBe("2023-12-31T23:59:59.999Z")
	})

	it("ignores a malformed date bound", () => {
		const { dateFrom, dateTo } = parseQuery(urlOf("?after=nonsense")).filters
		expect(dateFrom).toBeUndefined()
		expect(dateTo).toBeUndefined()
	})

	it.each(["2023-13-45", "2023-02-30", "2023-02-29", "2023-04-31"])(
		"drops the impossible day %s instead of bounding on it",
		(day) => {
			expect(
				parseQuery(urlOf(`?after=${day}`)).filters.dateFrom,
			).toBeUndefined()
		},
	)

	it("keeps a real leap day", () => {
		expect(parseQuery(urlOf("?after=2024-02-29")).filters.dateFrom).toBe(
			"2024-02-29T00:00:00.000Z",
		)
	})

	it("drops an impossible full instant too, not just a bare day", () => {
		expect(
			parseQuery(urlOf("?after=2023-02-30T00:00:00Z")).filters.dateFrom,
		).toBeUndefined()
		expect(
			parseQuery(urlOf("?before=2023-13-99T99:99:99Z")).filters.dateTo,
		).toBeUndefined()
	})

	it("pads a seconds-precision instant to the millisecond stored form", () => {
		expect(
			parseQuery(urlOf("?after=2023-01-01T00:00:00Z")).filters.dateFrom,
		).toBe("2023-01-01T00:00:00.000Z")
		expect(
			parseQuery(urlOf("?before=2023-12-31T23:59:59Z")).filters.dateTo,
		).toBe("2023-12-31T23:59:59.999Z")
	})

	it("leaves an already-millisecond bound byte-identical", () => {
		expect(
			parseQuery(urlOf("?after=2023-01-01T00:00:00.000Z")).filters.dateFrom,
		).toBe("2023-01-01T00:00:00.000Z")
	})

	it("does not let a seconds-precision bound outrank a year filter", () => {
		expect(
			parseQuery(urlOf("?year=2026&after=2026-01-01T00:00:00Z")).filters
				.dateFrom,
		).toBe("2026-01-01T00:00:00.000Z")
	})
})
