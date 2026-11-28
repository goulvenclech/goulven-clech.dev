// @vitest-environment node
import { describe, it, expect } from "vitest"
import { experimental_AstroContainer as AstroContainer } from "astro/container"
import { Window } from "happy-dom"
import StarRating from "../../src/components/blocks/StarRating.astro"

async function renderRating(rating: number) {
	const container = await AstroContainer.create()
	const { document } = new Window()
	document.body.innerHTML = await container.renderToString(StarRating, {
		props: { rating },
	})
	return document.querySelector("[role=img]")
}

describe("StarRating", () => {
	it("reads out the exact rating", async () => {
		const rating = await renderRating(4.6)
		expect(rating?.getAttribute("aria-label")).toBe("Rated 4.6 out of 5")
	})

	it("draws the rating rounded to whole stars, hidden from screen readers", async () => {
		const rating = await renderRating(3.6)
		const stars = rating?.querySelectorAll("svg") ?? []
		expect(stars).toHaveLength(4)
		for (const star of stars) {
			expect(star.getAttribute("aria-hidden")).toBe("true")
		}
	})
})
