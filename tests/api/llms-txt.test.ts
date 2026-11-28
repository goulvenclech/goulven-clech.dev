import { describe, expect, it } from "vitest"
import { renderBody } from "../../src/pages/llms.txt"
import { htmlPageUrls } from "../helpers"

const site = "https://example.com"

describe("llms.txt", () => {
	it("links each wrap year at its served, trailing-slash URL", () => {
		const urls =
			renderBody(site, [2025, 2026]).match(
				/https?:\/\/[^)\s]+\/catalogue\/wrapped[^)\s]*/g,
			) ?? []
		expect(urls).toEqual([
			"https://example.com/catalogue/wrapped/2025/",
			"https://example.com/catalogue/wrapped/2026/",
		])
	})

	it("links every HTML page at its served, trailing-slash URL", () => {
		const pageUrls = htmlPageUrls(renderBody(site, [2025]), site)
		expect(pageUrls).toContain("https://example.com/about/")
		for (const url of pageUrls) expect(url).toMatch(/\/$/)
	})

	it("keeps the page list intact before any year is wrapped", () => {
		const body = renderBody(site, [])
		expect(body).not.toContain("/catalogue/wrapped")
		expect(body).toMatch(
			/\(https:\/\/example\.com\/catalogue\/todo\.md\).*\n- \[Body\]/,
		)
	})

	it("names every section of the about page", () => {
		const about = renderBody(site, []).match(/^- \[About\].*$/m)?.[0] ?? ""
		for (const section of [
			"legal notice",
			"philosophy",
			"colophon",
			"changelog",
		])
			expect(about).toContain(section)
	})
})
