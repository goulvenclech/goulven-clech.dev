import { describe, it, expect, vi } from "vitest"
import {
	buildReviewSearchParams,
	resolveEmotionId,
	enrichReview,
	CatalogueClient,
	DEFAULT_SEARCH_LIMIT,
	isRealDate,
	type ApiReview,
	type Emotion,
	type TodoListDetail,
} from "./catalogue.js"

const emotions: Emotion[] = [
	{ id: 1, emoji: "😌", name: "Nostalgia" },
	{ id: 2, emoji: "😢", name: "Sadness" },
]

function apiReview(overrides: Partial<ApiReview> = {}): ApiReview {
	return {
		id: 1,
		source: "TMDB_MOVIE",
		source_id: "603",
		source_name: "The Matrix",
		source_link: "https://themoviedb.org/movie/603",
		source_img: "https://img/matrix.jpg",
		rating: 5,
		emotions: [1],
		comment: "Woah.",
		inserted_at: "2023-06-15T10:00:00.000Z",
		meta: '{"director":"The Wachowskis"}',
		...overrides,
	}
}

describe("buildReviewSearchParams", () => {
	it("maps a friendly type to its source and always sets limit/offset", () => {
		const params = buildReviewSearchParams(
			{ type: "movie" },
			undefined,
			100,
			200,
		)
		expect(params.get("source")).toBe("TMDB_MOVIE")
		expect(params.get("limit")).toBe("100")
		expect(params.get("offset")).toBe("200")
	})

	it("passes query, rating, resolved emotion id and sort through", () => {
		const params = buildReviewSearchParams(
			{ query: "matrix", rating: 5, sort: "rating" },
			1,
			100,
			0,
		)
		expect(params.get("query")).toBe("matrix")
		expect(params.get("rating")).toBe("5")
		expect(params.get("emotion")).toBe("1")
		expect(params.get("sort")).toBe("rating")
	})

	it("omits filters that were not provided", () => {
		const params = buildReviewSearchParams({}, undefined, 100, 0)
		expect(params.has("source")).toBe(false)
		expect(params.has("rating")).toBe(false)
		expect(params.has("emotion")).toBe(false)
	})

	it("passes date filters straight through to the API", () => {
		const params = buildReviewSearchParams(
			{ year: 2023, after: "2023-06-01", before: "2023-12-31" },
			undefined,
			100,
			0,
		)
		expect(params.get("year")).toBe("2023")
		expect(params.get("after")).toBe("2023-06-01")
		expect(params.get("before")).toBe("2023-12-31")
	})
})

describe("isRealDate", () => {
	it("accepts a year and a real day", () => {
		expect(isRealDate("2023")).toBe(true)
		expect(isRealDate("2023-07-04")).toBe(true)
		expect(isRealDate("2024-02-29")).toBe(true)
	})

	it("rejects a day that does not exist, however well-formed", () => {
		expect(isRealDate("2023-13-45")).toBe(false)
		expect(isRealDate("2023-02-30")).toBe(false)
		expect(isRealDate("2023-02-29")).toBe(false)
		expect(isRealDate("2023-04-31")).toBe(false)
	})

	it("rejects anything that isn't a year or a day", () => {
		expect(isRealDate("July 2023")).toBe(false)
		expect(isRealDate("23")).toBe(false)
	})
})

describe("resolveEmotionId", () => {
	it("matches an emotion name case-insensitively", () => {
		expect(resolveEmotionId("nostalgia", emotions)).toBe(1)
		expect(resolveEmotionId("  SADNESS ", emotions)).toBe(2)
	})

	it("returns undefined for an unknown name", () => {
		expect(resolveEmotionId("joy", emotions)).toBeUndefined()
	})
})

describe("enrichReview", () => {
	const byId = new Map(emotions.map((e) => [e.id, e]))

	it("resolves emotion ids to names, parses meta, and adds a rating label", () => {
		expect(enrichReview(apiReview(), byId)).toEqual({
			id: 1,
			type: "movie",
			title: "The Matrix",
			link: "https://themoviedb.org/movie/603",
			image: "https://img/matrix.jpg",
			rating: 5,
			rating_label: "😍 loved",
			emotions: [{ id: 1, name: "Nostalgia", emoji: "😌" }],
			comment: "Woah.",
			date: "2023-06-15T10:00:00.000Z",
			meta: { director: "The Wachowskis" },
		})
	})

	it("falls back gracefully on unknown emotion ids and unparseable meta", () => {
		const enriched = enrichReview(
			apiReview({ emotions: [99], meta: "not json" }),
			byId,
		)
		expect(enriched.emotions).toEqual([{ id: 99, name: "#99", emoji: "" }])
		expect(enriched.meta).toBe("not json")
	})
})

/** A fetch stub that routes by pathname to canned JSON. */
function stubFetch(routes: Record<string, unknown | (() => unknown)>) {
	return vi.fn(async (input: URL | string, _init?: RequestInit) => {
		const url = new URL(input.toString(), "http://x")
		const route = routes[url.pathname]
		const body =
			typeof route === "function" ? (route as () => unknown)() : route
		return {
			ok: body !== undefined,
			status: body === undefined ? 404 : 200,
			statusText: body === undefined ? "Not Found" : "OK",
			json: async () => body,
		} as Response
	})
}

describe("CatalogueClient.searchReviews", () => {
	it("walks every page the API reports and enriches the results", async () => {
		let call = 0
		const fetchFn = stubFetch({
			"/api/catalogue/emotions": emotions,
			"/api/catalogue/reviews": () => {
				// Two pages: the first reports more, the second ends it.
				call++
				return call === 1
					? {
							reviews: [apiReview({ id: 1 }), apiReview({ id: 2 })],
							hasMore: true,
						}
					: { reviews: [apiReview({ id: 3 })], hasMore: false }
			},
		})
		const client = new CatalogueClient(
			"http://x",
			fetchFn as unknown as typeof fetch,
		)

		const { reviews, hasMore } = await client.searchReviews({})
		expect(reviews.map((r) => r.id)).toEqual([1, 2, 3])
		expect(reviews[0].emotions[0].name).toBe("Nostalgia")
		expect(hasMore).toBe(false)
	})

	it("throws a helpful error for an unknown emotion, without paging reviews", async () => {
		const reviewsRoute = vi.fn(() => ({ reviews: [], hasMore: false }))
		const fetchFn = stubFetch({
			"/api/catalogue/emotions": emotions,
			"/api/catalogue/reviews": reviewsRoute,
		})
		const client = new CatalogueClient(
			"http://x",
			fetchFn as unknown as typeof fetch,
		)

		await expect(client.searchReviews({ emotion: "joy" })).rejects.toThrow(
			/Unknown emotion "joy"/,
		)
		expect(reviewsRoute).not.toHaveBeenCalled()
	})

	it("forwards date filters to the API rather than filtering locally", async () => {
		const fetchFn = stubFetch({
			"/api/catalogue/emotions": emotions,
			"/api/catalogue/reviews": { reviews: [apiReview()], hasMore: false },
		})
		const client = new CatalogueClient(
			"http://x",
			fetchFn as unknown as typeof fetch,
		)

		await client.searchReviews({ year: 2023, after: "2023-06-01" })

		const reviewUrl = fetchFn.mock.calls
			.map((c) => new URL(String(c[0]), "http://x"))
			.find((u) => u.pathname === "/api/catalogue/reviews")
		expect(reviewUrl?.searchParams.get("year")).toBe("2023")
		expect(reviewUrl?.searchParams.get("after")).toBe("2023-06-01")
	})

	it("pages with a cumulative offset", async () => {
		let call = 0
		const fetchFn = stubFetch({
			"/api/catalogue/emotions": emotions,
			"/api/catalogue/reviews": () => {
				call++
				return call === 1
					? { reviews: [apiReview(), apiReview()], hasMore: true }
					: { reviews: [apiReview()], hasMore: false }
			},
		})
		const client = new CatalogueClient(
			"http://x",
			fetchFn as unknown as typeof fetch,
		)

		await client.searchReviews({})

		const offsets = fetchFn.mock.calls
			.map((c) => new URL(String(c[0]), "http://x"))
			.filter((u) => u.pathname === "/api/catalogue/reviews")
			.map((u) => u.searchParams.get("offset"))
		expect(offsets).toEqual(["0", "2"])
	})

	it("starts from the requested offset and advances from there", async () => {
		let call = 0
		const fetchFn = stubFetch({
			"/api/catalogue/emotions": emotions,
			"/api/catalogue/reviews": () => {
				call++
				return call === 1
					? {
							reviews: [apiReview({ id: 1 }), apiReview({ id: 2 })],
							hasMore: true,
						}
					: { reviews: [apiReview({ id: 3 })], hasMore: false }
			},
		})
		const client = new CatalogueClient(
			"http://x",
			fetchFn as unknown as typeof fetch,
		)

		const result = await client.searchReviews({ offset: 50 })

		const offsets = fetchFn.mock.calls
			.map((c) => new URL(String(c[0]), "http://x"))
			.filter((u) => u.pathname === "/api/catalogue/reviews")
			.map((u) => u.searchParams.get("offset"))
		expect(offsets).toEqual(["50", "52"])
		expect(result.offset).toBe(50)
		expect(result.reviews.map((r) => r.id)).toEqual([1, 2, 3])
		expect(result.hasMore).toBe(false)
	})

	it("reports more results when paging stops mid-way at an offset", async () => {
		const fetchFn = stubFetch({
			"/api/catalogue/emotions": emotions,
			"/api/catalogue/reviews": {
				reviews: [apiReview({ id: 1 }), apiReview({ id: 2 })],
				hasMore: true,
			},
		})
		const client = new CatalogueClient(
			"http://x",
			fetchFn as unknown as typeof fetch,
		)

		const result = await client.searchReviews({ offset: 20, limit: 2 })
		expect(result.offset).toBe(20)
		expect(result.returned).toBe(2)
		expect(result.hasMore).toBe(true)
	})

	it("clamps a negative offset to the start", async () => {
		const fetchFn = stubFetch({
			"/api/catalogue/emotions": emotions,
			"/api/catalogue/reviews": { reviews: [apiReview()], hasMore: false },
		})
		const client = new CatalogueClient(
			"http://x",
			fetchFn as unknown as typeof fetch,
		)

		const result = await client.searchReviews({ offset: -10 })
		expect(result.offset).toBe(0)

		const url = fetchFn.mock.calls
			.map((c) => new URL(String(c[0]), "http://x"))
			.find((u) => u.pathname === "/api/catalogue/reviews")
		expect(url?.searchParams.get("offset")).toBe("0")
	})

	it("stops paging once limit is met when no date filter is set", async () => {
		const reviewsRoute = vi.fn(() => ({
			reviews: [apiReview({ id: 1 }), apiReview({ id: 2 })],
			hasMore: true,
		}))
		const fetchFn = stubFetch({
			"/api/catalogue/emotions": emotions,
			"/api/catalogue/reviews": reviewsRoute,
		})
		const client = new CatalogueClient(
			"http://x",
			fetchFn as unknown as typeof fetch,
		)

		const { reviews, hasMore } = await client.searchReviews({ limit: 1 })
		expect(reviews).toHaveLength(1)
		expect(hasMore).toBe(true)
		expect(reviewsRoute).toHaveBeenCalledTimes(1) // did not chase hasMore
	})

	it("caps an unbounded search at the default limit and says there is more", async () => {
		const page = Array.from({ length: 100 }, (_, i) => apiReview({ id: i }))
		const fetchFn = stubFetch({
			"/api/catalogue/emotions": emotions,
			"/api/catalogue/reviews": { reviews: page, hasMore: true },
		})
		const client = new CatalogueClient(
			"http://x",
			fetchFn as unknown as typeof fetch,
		)

		const result = await client.searchReviews({})
		expect(result.returned).toBe(DEFAULT_SEARCH_LIMIT)
		expect(result.reviews).toHaveLength(DEFAULT_SEARCH_LIMIT)
		expect(result.limit).toBe(DEFAULT_SEARCH_LIMIT)
		expect(result.hasMore).toBe(true)
	})

	it("never asks the API for more rows than the limit needs", async () => {
		const fetchFn = stubFetch({
			"/api/catalogue/emotions": emotions,
			"/api/catalogue/reviews": { reviews: [apiReview()], hasMore: false },
		})
		const client = new CatalogueClient(
			"http://x",
			fetchFn as unknown as typeof fetch,
		)

		await client.searchReviews({ limit: 3 })

		const url = fetchFn.mock.calls
			.map((c) => new URL(String(c[0]), "http://x"))
			.find((u) => u.pathname === "/api/catalogue/reviews")
		expect(url?.searchParams.get("limit")).toBe("3")
	})

	it("reports no more results when the last page exactly meets the limit", async () => {
		const page = Array.from({ length: DEFAULT_SEARCH_LIMIT }, (_, i) =>
			apiReview({ id: i }),
		)
		const fetchFn = stubFetch({
			"/api/catalogue/emotions": emotions,
			"/api/catalogue/reviews": { reviews: page, hasMore: false },
		})
		const client = new CatalogueClient(
			"http://x",
			fetchFn as unknown as typeof fetch,
		)

		const result = await client.searchReviews({})
		expect(result.returned).toBe(DEFAULT_SEARCH_LIMIT)
		expect(result.hasMore).toBe(false)
	})

	it("stops instead of re-asking when a page comes back empty", async () => {
		const reviewsRoute = vi.fn(() => ({ reviews: [], hasMore: true }))
		const fetchFn = stubFetch({
			"/api/catalogue/emotions": emotions,
			"/api/catalogue/reviews": reviewsRoute,
		})
		const client = new CatalogueClient(
			"http://x",
			fetchFn as unknown as typeof fetch,
		)

		const result = await client.searchReviews({})
		expect(result.returned).toBe(0)
		expect(reviewsRoute).toHaveBeenCalledTimes(1)
		// Claiming more would send the caller back to the same offset forever.
		expect(result.hasMore).toBe(false)
	})

	it("fails loudly when a search would page past the backstop", async () => {
		const page = Array.from({ length: 100 }, (_, i) => apiReview({ id: i }))
		const fetchFn = stubFetch({
			"/api/catalogue/emotions": emotions,
			"/api/catalogue/reviews": { reviews: page, hasMore: true },
		})
		const client = new CatalogueClient(
			"http://x",
			fetchFn as unknown as typeof fetch,
		)

		await expect(client.searchReviews({ limit: 6000 })).rejects.toThrow(
			/Gave up after 50 pages/,
		)
	})

	it("clamps a non-positive limit instead of slicing from the end", async () => {
		const fetchFn = stubFetch({
			"/api/catalogue/emotions": emotions,
			"/api/catalogue/reviews": {
				reviews: [apiReview({ id: 1 }), apiReview({ id: 2 })],
				hasMore: false,
			},
		})
		const client = new CatalogueClient(
			"http://x",
			fetchFn as unknown as typeof fetch,
		)

		const result = await client.searchReviews({ limit: -1 })
		expect(result.limit).toBe(1)
		expect(result.reviews.map((r) => r.id)).toEqual([1])
	})
})

describe("CatalogueClient.getEmotions", () => {
	it("exposes only id, emoji and name", async () => {
		const fetchFn = stubFetch({
			"/api/catalogue/emotions": [
				{ id: 1, emoji: "😌", name: "Nostalgia", is_deleted: false },
			],
		})
		const client = new CatalogueClient(
			"http://x",
			fetchFn as unknown as typeof fetch,
		)

		expect(await client.getEmotions()).toEqual([
			{ id: 1, emoji: "😌", name: "Nostalgia" },
		])
	})

	it("sends an abort signal so a request can't hang forever", async () => {
		const fetchFn = stubFetch({ "/api/catalogue/emotions": [] })
		const client = new CatalogueClient(
			"http://x",
			fetchFn as unknown as typeof fetch,
		)

		await client.getEmotions()
		const init = fetchFn.mock.calls[0][1] as RequestInit | undefined
		expect(init?.signal).toBeInstanceOf(AbortSignal)
	})

	it("surfaces a failed request as an error", async () => {
		const fetchFn = stubFetch({}) // every path 404s
		const client = new CatalogueClient(
			"http://x",
			fetchFn as unknown as typeof fetch,
		)

		await expect(client.getEmotions()).rejects.toThrow(/404/)
	})
})

describe("CatalogueClient.listTodoLists", () => {
	it("returns list summaries without their entries", async () => {
		const fetchFn = stubFetch({
			"/api/catalogue/todo": {
				lists: [
					{
						id: "movies",
						title: "Movies",
						description: "…",
						source: "TMDB_MOVIE",
						url: null,
						progress: { total: 2, doneCount: 1, percent: 50 },
						items: [{ id: 1, name: "Alien" }],
					},
				],
			},
		})
		const client = new CatalogueClient(
			"http://x",
			fetchFn as unknown as typeof fetch,
		)

		const [summary] = await client.listTodoLists()
		expect(summary).not.toHaveProperty("items")
		expect(summary.progress).toEqual({ total: 2, doneCount: 1, percent: 50 })
	})

	it("asks the API to leave the entries out", async () => {
		const fetchFn = stubFetch({ "/api/catalogue/todo": { lists: [] } })
		const client = new CatalogueClient(
			"http://x",
			fetchFn as unknown as typeof fetch,
		)

		await client.listTodoLists()

		const url = new URL(String(fetchFn.mock.calls[0][0]), "http://x")
		expect(url.searchParams.get("items")).toBe("false")
	})
})

describe("CatalogueClient.getTodoList", () => {
	const detail: TodoListDetail = {
		id: "movies-to-watch",
		title: "Movies to watch",
		description: "…",
		source: "TMDB_MOVIE",
		url: null,
		progress: { total: 2, doneCount: 1, percent: 50 },
		// Unsorted on purpose: the client sorts.
		items: [
			{
				id: 2,
				name: "Aliens",
				year: 1986,
				poster: null,
				done: false,
				emoji: null,
				href: "/y",
			},
			{
				id: 1,
				name: "Alien",
				year: 1979,
				poster: "https://img/alien.jpg",
				done: true,
				emoji: "😍",
				href: "/x",
				meta: "Horror, Sci-Fi | Ridley Scott | Sigourney Weaver",
			},
		],
	}

	it("filters entries by status", async () => {
		const fetchFn = stubFetch({
			"/api/catalogue/todo": { lists: [detail] },
		})
		const client = new CatalogueClient(
			"http://x",
			fetchFn as unknown as typeof fetch,
		)

		const todo = await client.getTodoList("movies-to-watch", { status: "todo" })
		expect(todo.items.map((i) => i.name)).toEqual(["Aliens"])
		expect(todo.matched).toBe(1)
	})

	it("asks the API for just the one list", async () => {
		const fetchFn = stubFetch({
			"/api/catalogue/todo": { lists: [detail] },
		})
		const client = new CatalogueClient(
			"http://x",
			fetchFn as unknown as typeof fetch,
		)

		await client.getTodoList("movies-to-watch")

		const url = new URL(String(fetchFn.mock.calls[0][0]), "http://x")
		expect(url.searchParams.get("list")).toBe("movies-to-watch")
	})

	it("still reports the status when the failure body isn't JSON", async () => {
		const fetchFn = vi.fn(
			async () =>
				({
					ok: false,
					status: 502,
					statusText: "Bad Gateway",
					json: async () => {
						throw new Error("not json")
					},
				}) as unknown as Response,
		)
		const client = new CatalogueClient(
			"http://x",
			fetchFn as unknown as typeof fetch,
		)

		await expect(client.getTodoList("movies")).rejects.toThrow(/502/)
	})

	it("surfaces the API's own refusal alongside the status", async () => {
		const fetchFn = vi.fn(
			async () =>
				({
					ok: false,
					status: 404,
					statusText: "Not Found",
					json: async () => ({
						error: 'Unknown to-do list "nope". Available: movies, games.',
					}),
				}) as Response,
		)
		const client = new CatalogueClient(
			"http://x",
			fetchFn as unknown as typeof fetch,
		)

		await expect(client.getTodoList("nope")).rejects.toThrow(
			/Available: movies, games/,
		)
	})

	it("matches the query against metadata, not just the title", async () => {
		const fetchFn = stubFetch({
			"/api/catalogue/todo": { lists: [detail] },
		})
		const client = new CatalogueClient(
			"http://x",
			fetchFn as unknown as typeof fetch,
		)

		const byDirector = await client.getTodoList("movies-to-watch", {
			query: "ridley scott",
		})
		expect(byDirector.items.map((i) => i.name)).toEqual(["Alien"])
	})

	it('does not match "undefined" on an entry without metadata', async () => {
		const fetchFn = stubFetch({
			"/api/catalogue/todo": { lists: [detail] },
		})
		const client = new CatalogueClient(
			"http://x",
			fetchFn as unknown as typeof fetch,
		)

		const todo = await client.getTodoList("movies-to-watch", {
			query: "undefined",
		})
		expect(todo.items).toHaveLength(0)
	})

	it("drops the website-only poster art from entries", async () => {
		const fetchFn = stubFetch({
			"/api/catalogue/todo": { lists: [detail] },
		})
		const client = new CatalogueClient(
			"http://x",
			fetchFn as unknown as typeof fetch,
		)

		const todo = await client.getTodoList("movies-to-watch")
		expect(todo.items[0]).not.toHaveProperty("poster")
		expect(todo.items[0].name).toBe("Alien")
	})

	it("caps entries at the limit while reporting how many matched", async () => {
		const fetchFn = stubFetch({
			"/api/catalogue/todo": { lists: [detail] },
		})
		const client = new CatalogueClient(
			"http://x",
			fetchFn as unknown as typeof fetch,
		)

		const todo = await client.getTodoList("movies-to-watch", { limit: 1 })
		expect(todo.items).toHaveLength(1)
		expect(todo.matched).toBe(2)
	})

	it("pages entries with offset, keeping matched at the full count", async () => {
		const fetchFn = stubFetch({
			"/api/catalogue/todo": { lists: [detail] },
		})
		const client = new CatalogueClient(
			"http://x",
			fetchFn as unknown as typeof fetch,
		)

		const page = await client.getTodoList("movies-to-watch", {
			limit: 1,
			offset: 1,
		})
		expect(page.offset).toBe(1)
		expect(page.matched).toBe(2)
		expect(page.items.map((i) => i.name)).toEqual(["Aliens"])
	})

	it("clamps an unusable limit instead of slicing from the end", async () => {
		const fetchFn = stubFetch({
			"/api/catalogue/todo": { lists: [detail] },
		})
		const client = new CatalogueClient(
			"http://x",
			fetchFn as unknown as typeof fetch,
		)

		const todo = await client.getTodoList("movies-to-watch", { limit: -1 })
		expect(todo.items.map((i) => i.name)).toEqual(["Alien"])
	})

	it("resolves a list by title", async () => {
		const fetchFn = stubFetch({
			"/api/catalogue/todo": { lists: [detail] },
		})
		const client = new CatalogueClient(
			"http://x",
			fetchFn as unknown as typeof fetch,
		)

		expect((await client.getTodoList("Movies to watch")).id).toBe(
			"movies-to-watch",
		)
	})

	it("resolves locally when the API ignores the selector", async () => {
		const other: TodoListDetail = { ...detail, id: "games", title: "Games" }
		const fetchFn = stubFetch({
			"/api/catalogue/todo": { lists: [other, detail] },
		})
		const client = new CatalogueClient(
			"http://x",
			fetchFn as unknown as typeof fetch,
		)

		expect((await client.getTodoList("movies-to-watch")).id).toBe(
			"movies-to-watch",
		)
		await expect(client.getTodoList("nope")).rejects.toThrow(
			/Unknown to-do list/,
		)
	})

	it("rejects an unknown id even when the response holds a single list", async () => {
		// An older deployment ignoring ?list= returns its sole list either way.
		const fetchFn = stubFetch({
			"/api/catalogue/todo": { lists: [detail] },
		})
		const client = new CatalogueClient(
			"http://x",
			fetchFn as unknown as typeof fetch,
		)

		await expect(client.getTodoList("nope")).rejects.toThrow(
			/Unknown to-do list/,
		)
	})
})
