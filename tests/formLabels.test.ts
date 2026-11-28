// @vitest-environment node
import { describe, it, expect, vi } from "vitest"
import { experimental_AstroContainer as AstroContainer } from "astro/container"
import Search from "../src/components/home/Search.astro"
import CataloguePage from "../src/pages/catalogue.astro"
import NewReviewPage from "../src/pages/catalogue/new.astro"
import { unlabelledControls } from "./helpers"

vi.mock("astro:content", () => ({
	getCollection: async () => [
		{
			id: "2025/an-entry",
			data: {
				title: "An entry",
				abstract: "An abstract.",
				date: new Date("2025-01-01"),
				tags: ["code"],
				published: "1.0.0",
			},
		},
	],
}))

describe("form controls", () => {
	it.each([
		["the home search", Search],
		["the catalogue", CataloguePage],
		["the review form", NewReviewPage],
	])("all have an accessible name in %s", async (_, component) => {
		const container = await AstroContainer.create({
			astroConfig: { site: "https://goulven-clech.dev" },
		})
		const html = await container.renderToString(component)
		expect(unlabelledControls(html)).toEqual([])
	})
})
