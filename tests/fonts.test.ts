// @vitest-environment node
import { readFileSync, globSync } from "node:fs"
import { describe, it, expect } from "vitest"
import { experimental_AstroContainer as AstroContainer } from "astro/container"
import split from "$assets/fonts/split.json"
import BaseLayout from "$layouts/BaseLayout.astro"

const codepoints = (ranges: string[]) =>
	ranges.flatMap((range) => {
		const [first = 0, last = first] = range
			.replace("U+", "")
			.split("-")
			.map((bound) => parseInt(bound, 16))
		return Array.from({ length: last - first + 1 }, (_, i) => first + i)
	})

describe("split fonts", () => {
	it("keep every OpenType feature the styles turn on", () => {
		const styles = globSync("src/**/*.{css,astro}").map((file) =>
			readFileSync(file, "utf8"),
		)
		const used = styles
			.flatMap((css) => css.match(/font-feature-settings:[^;]+/g) ?? [])
			.flatMap((rule) => rule.match(/(?<=")\w{4}(?=")/g) ?? [])

		expect(used).toContain("c2sc")
		expect(split.features).toEqual(expect.arrayContaining(used))
	})

	it.each(Object.entries(split.unicodeRanges))(
		"declare each character of %s in one file only",
		(_family, { latin, rest }) => {
			const inLatin = new Set(codepoints(latin))
			expect(codepoints(rest).filter((c) => inLatin.has(c))).toEqual([])
		},
	)

	it.each(Object.entries(split.unicodeRanges))(
		"leave the combining accents of %s out of the Latin file",
		(_family, { latin }) => {
			const accents = codepoints(latin).filter((c) =>
				/\p{M}/u.test(String.fromCodePoint(c)),
			)
			expect(accents).toEqual([])
		},
	)

	describe("in the page", async () => {
		const container = await AstroContainer.create()
		const html = await container.renderToString(BaseLayout, {
			props: { title: "A page" },
		})
		const splitFaces = (html.match(/@font-face\s*\{[^}]*\}/g) ?? []).filter(
			(face) => face.includes("unicode-range"),
		)
		const isLatin = (face: string) => /unicode-range:\s*U\+0-FF/.test(face)

		it("declare the Latin file last", () => {
			expect(splitFaces.map(isLatin)).toEqual(
				Array.from({ length: 8 }, (_, i) => i % 2 === 1),
			)
		})

		it("preload the Latin file of the body face alone", () => {
			const preloaded = [
				...html.matchAll(/<link rel="preload" href="([^"]+)"/g),
			]

			expect(preloaded).toHaveLength(1)
			expect(splitFaces.filter(isLatin)[0]).toContain("EB Garamond")
			expect(splitFaces.filter(isLatin)[0]).toContain(preloaded[0]![1])
		})
	})
})
