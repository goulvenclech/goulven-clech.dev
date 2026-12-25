// @vitest-environment node
import { expect, it, vi } from "vitest"
import { experimental_AstroContainer as AstroContainer } from "astro/container"
import BookBlock from "../../src/components/blocks/BookBlock.astro"
import { fetchImageWithBuildCache } from "../../src/imageUtils"

vi.mock("$src/buildFetch", () => ({
	fetchJsonWithBuildCache: async () => ({
		"ISBN:123": {
			info_url: "https://openlibrary.org/books/OL1M",
			details: {
				title: "A book",
				authors: [{ name: "Someone" }],
				publishers: ["A press"],
				publish_date: "2020",
			},
		},
	}),
}))
vi.mock("$src/imageUtils", () => ({ fetchImageWithBuildCache: vi.fn() }))

const cover = {
	src: "https://m.media-amazon.com/images/I/cover.jpg",
	width: 300,
	height: 500,
}

it("asks Open Library to fail on a missing cover", async () => {
	vi.mocked(fetchImageWithBuildCache).mockResolvedValue(cover)
	const container = await AstroContainer.create()
	const html = await container.renderToString(BookBlock, {
		props: { isbn: "123" },
	})

	const { url } = vi.mocked(fetchImageWithBuildCache).mock.calls[0]![0]
	expect(new URL(url).searchParams.get("default")).toBe("false")
	expect(html).toContain("--card-image-ratio: 0.6")
})

it("prints the year a book came out, west of UTC too", async () => {
	vi.mocked(fetchImageWithBuildCache).mockResolvedValue(cover)
	const container = await AstroContainer.create()
	const html = await container.renderToString(BookBlock, {
		props: { isbn: "123" },
	})

	expect(html).toContain("A press (2020)")
})
