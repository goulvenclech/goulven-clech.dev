// @vitest-environment node
import { describe, it, expect } from "vitest"
import { experimental_AstroContainer as AstroContainer } from "astro/container"
import { Window } from "happy-dom"
import YoutubeBlock from "../../src/components/blocks/YoutubeBlock.astro"

async function renderVideo(props: Record<string, unknown>) {
	const container = await AstroContainer.create()
	const { document } = new Window()
	document.body.innerHTML = await container.renderToString(YoutubeBlock, {
		props,
	})
	return document
}

describe("YoutubeBlock", () => {
	it("renders a poster instead of the YouTube player", async () => {
		const document = await renderVideo({ id: "6nshvMILgfU" })
		expect(document.querySelector("iframe")).toBeNull()
		expect(
			document.querySelector("lite-youtube")?.getAttribute("style"),
		).toContain("https://i.ytimg.com/vi/6nshvMILgfU/hqdefault.jpg")
	})

	it("falls back to a labelled link to the video without JavaScript", async () => {
		const document = await renderVideo({ id: "6nshvMILgfU" })
		const link = document.querySelector("lite-youtube a")
		expect(link?.getAttribute("href")).toBe(
			"https://youtube.com/watch?v=6nshvMILgfU",
		)
		expect(link?.textContent?.trim()).toBe("Play YouTube video")
	})

	it("keeps the classes a post passes", async () => {
		const document = await renderVideo({ id: "6nshvMILgfU", class: "mt-0!" })
		expect(document.querySelector("lite-youtube")?.classList).toContain("mt-0!")
	})
})
