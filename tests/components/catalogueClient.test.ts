import { describe, it, expect, beforeEach, afterEach, vi } from "vitest"
import { createCatalogueController } from "../../src/components/catalogue/catalogueClient"
import type { Review } from "../../src/catalogue/apiTypes"

// The form is interactive before emotions/reviews finish loading; these tests
// pin that a filter change during that window is never dropped, and that both
// requests run together while cards wait for the emotions they name.

const FORM_HTML = `
	<form>
		<input id="query" type="text" />
		<select id="source-filter">
			<option value="" selected>everything</option>
			<option value="TMDB_MOVIE">movies</option>
		</select>
		<select id="emotions-filter">
			<option value="" selected>all emotions</option>
		</select>
		<select id="sort-filter">
			<option value="date" selected>by date</option>
			<option value="rating">by rating</option>
		</select>
	</form>
	<div id="reviews-container"></div>
	<button id="load-more"></button>
`

function jsonResponse(data: unknown): Response {
	return {
		ok: true,
		status: 200,
		statusText: "OK",
		json: async () => data,
		text: async () => JSON.stringify(data),
	} as unknown as Response
}

function deferred<T>() {
	let resolve!: (value: T) => void
	const promise = new Promise<T>((r) => (resolve = r))
	return { promise, resolve }
}

/** Flush pending microtasks (fetch/json resolutions) by yielding a macrotask. */
const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

const review: Review = {
	id: 1,
	source: "IGDB",
	source_id: "12345",
	source_name: "Hollow Knight (2017)",
	source_link: "https://www.igdb.com/games/hollow-knight",
	source_img: "https://example.com/cover.jpg",
	rating: 5,
	emotions: [7],
	comment: "A masterpiece",
	inserted_at: "2025-01-15T12:00:00.000Z",
	meta: "",
}

const emotions = [{ id: 7, emoji: "🌿", name: "nostalgic" }]

function selectSource(value: string) {
	const source = document.getElementById("source-filter") as HTMLSelectElement
	source.value = value
	source.dispatchEvent(new Event("change", { bubbles: true }))
}

describe("catalogueClient", () => {
	let reviewsRequests: string[]

	beforeEach(() => {
		document.body.innerHTML = FORM_HTML
		reviewsRequests = []
		vi.spyOn(history, "replaceState").mockImplementation(() => {})
	})

	afterEach(() => {
		history.pushState(null, "", "/")
		vi.restoreAllMocks()
		vi.unstubAllGlobals()
		document.body.innerHTML = ""
	})

	it("requests reviews without waiting for emotions, and renders once both are in", async () => {
		const emotionsResponse = deferred<Response>()
		vi.stubGlobal(
			"fetch",
			vi.fn((input: RequestInfo | URL) => {
				const url = String(input)
				if (url.startsWith("/api/catalogue/emotions"))
					return emotionsResponse.promise
				reviewsRequests.push(url)
				return Promise.resolve(
					jsonResponse({ reviews: [review], hasMore: false }),
				)
			}),
		)

		const bootstrapped = createCatalogueController().bootstrap()
		await flush()

		expect(reviewsRequests).toHaveLength(1)
		expect(reviewsRequests[0]).not.toContain("source=")
		expect(document.querySelector("review-card")).toBeNull()

		emotionsResponse.resolve(jsonResponse(emotions))
		await bootstrapped

		expect(document.querySelector("review-card")?.textContent).toContain(
			"nostalgic",
		)
	})

	it("keeps the URL's emotion in the first request before its option loads", async () => {
		history.pushState(null, "", "/catalogue/?emotion=7")
		const emotionsResponse = deferred<Response>()
		vi.stubGlobal(
			"fetch",
			vi.fn((input: RequestInfo | URL) => {
				const url = String(input)
				if (url.startsWith("/api/catalogue/emotions"))
					return emotionsResponse.promise
				reviewsRequests.push(url)
				return Promise.resolve(jsonResponse({ reviews: [], hasMore: false }))
			}),
		)

		const bootstrapped = createCatalogueController().bootstrap()
		await flush()

		expect(reviewsRequests[0]).toContain("emotion=7")
		expect(history.replaceState).toHaveBeenLastCalledWith(
			null,
			"",
			"/catalogue/?emotion=7",
		)

		emotionsResponse.resolve(jsonResponse(emotions))
		await bootstrapped

		const select = document.getElementById(
			"emotions-filter",
		) as HTMLSelectElement
		expect(select.value).toBe("7")
		expect(select.selectedOptions[0].textContent).toBe("🌿 nostalgic")
	})

	it("falls back to all emotions and reloads when the URL's emotion is unknown", async () => {
		history.pushState(null, "", "/catalogue/?emotion=999")
		vi.stubGlobal(
			"fetch",
			vi.fn((input: RequestInfo | URL) => {
				const url = String(input)
				if (url.startsWith("/api/catalogue/emotions"))
					return Promise.resolve(jsonResponse(emotions))
				reviewsRequests.push(url)
				return Promise.resolve(jsonResponse({ reviews: [], hasMore: false }))
			}),
		)

		await createCatalogueController().bootstrap()
		await flush()

		const select = document.getElementById(
			"emotions-filter",
		) as HTMLSelectElement
		expect(select.value).toBe("")
		expect(select.selectedIndex).toBe(0)
		expect(reviewsRequests.at(-1)).not.toContain("emotion=")
	})

	it("shows the error state when emotions fail to load", async () => {
		vi.spyOn(console, "error").mockImplementation(() => {})
		vi.stubGlobal(
			"fetch",
			vi.fn((input: RequestInfo | URL) => {
				const url = String(input)
				if (url.startsWith("/api/catalogue/emotions"))
					return Promise.resolve({
						ok: false,
						status: 500,
						statusText: "Internal Server Error",
						text: async () => "boom",
					} as Response)
				return Promise.resolve(
					jsonResponse({ reviews: [review], hasMore: false }),
				)
			}),
		)

		await createCatalogueController().bootstrap()

		expect(document.querySelector("error-state")).not.toBeNull()
		expect(document.querySelector("review-card")).toBeNull()
	})

	it("fires a fresh request when a filter changes during the initial load", async () => {
		const firstReviews = deferred<Response>()
		vi.stubGlobal(
			"fetch",
			vi.fn((input: RequestInfo | URL) => {
				const url = String(input)
				if (url.startsWith("/api/catalogue/emotions"))
					return Promise.resolve(jsonResponse([]))
				reviewsRequests.push(url)
				return reviewsRequests.length === 1
					? firstReviews.promise
					: Promise.resolve(jsonResponse({ reviews: [], hasMore: false }))
			}),
		)

		const bootstrapped = createCatalogueController().bootstrap()
		await flush()

		expect(reviewsRequests).toHaveLength(1)

		selectSource("TMDB_MOVIE")

		expect(reviewsRequests).toHaveLength(2)
		expect(reviewsRequests[1]).toContain("source=TMDB_MOVIE")

		firstReviews.resolve(jsonResponse({ reviews: [], hasMore: false }))
		await bootstrapped
	})

	it("reloads reviews when a filter changes after the initial load", async () => {
		vi.stubGlobal(
			"fetch",
			vi.fn((input: RequestInfo | URL) => {
				const url = String(input)
				if (url.startsWith("/api/catalogue/emotions"))
					return Promise.resolve(jsonResponse([]))
				reviewsRequests.push(url)
				return Promise.resolve(jsonResponse({ reviews: [], hasMore: false }))
			}),
		)

		await createCatalogueController().bootstrap()
		expect(reviewsRequests).toHaveLength(1)

		selectSource("TMDB_MOVIE")
		await flush()

		expect(reviewsRequests).toHaveLength(2)
		expect(reviewsRequests[1]).toContain("source=TMDB_MOVIE")
	})

	it("renders nothing from a request superseded while emotions were loading", async () => {
		const emotionsResponse = deferred<Response>()
		const secondReviews = deferred<Response>()
		vi.stubGlobal(
			"fetch",
			vi.fn((input: RequestInfo | URL) => {
				const url = String(input)
				if (url.startsWith("/api/catalogue/emotions"))
					return emotionsResponse.promise
				reviewsRequests.push(url)
				return reviewsRequests.length === 1
					? Promise.resolve(jsonResponse({ reviews: [review], hasMore: false }))
					: secondReviews.promise
			}),
		)

		const bootstrapped = createCatalogueController().bootstrap()
		await flush()
		selectSource("TMDB_MOVIE")
		expect(reviewsRequests).toHaveLength(2)

		emotionsResponse.resolve(jsonResponse(emotions))
		await flush()

		expect(document.querySelector("review-card")).toBeNull()

		secondReviews.resolve(jsonResponse({ reviews: [], hasMore: false }))
		await bootstrapped
	})
})
