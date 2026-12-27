import { existsSync, readdirSync, readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import finnishMap from "../data/fi/map.json"
import attested from "../data/geography/attested.json"
import countries from "../data/geography/countries.json"
import flagFacts from "../data/geography/flags.attested.json"
import formerFile from "../data/geography/former.json"
import places from "../data/geography/places.json"
import about from "../data/geography/about.json"
import settled from "../data/geography/settled.json"
import witnesses from "../data/geography/witnesses.json"
import { mapOf } from "$src/geography/compile"
import type { About } from "$src/geography/deck"
import type { MapData } from "$src/map/mapData"

/** Every fact has two sources behind it, or the reason why one is enough. */

const former = formerFile.countries
const fact = <T>(table: Record<string, T>, id: string): T => {
	const found = table[id]
	if (!found) throw new Error(`Nothing attested for ${id}`)
	return found
}
const idsWhere = <T extends { id: string }>(
	list: readonly T[],
	isOff: (item: T) => boolean,
) => list.filter(isOff).map(({ id }) => id)

const mapsFolder = new URL("../public/maps/", import.meta.url)
const maps = new Map(
	readdirSync(mapsFolder).map((file): [string, MapData] => [
		file.replace(".json", ""),
		JSON.parse(readFileSync(new URL(file, mapsFolder), "utf8")) as MapData,
	]),
)

/** Whether a point is inside a path made of relative steps, holes left out. */
function holds(d: string, [x, y]: readonly [number, number]): boolean {
	let isIn = false
	for (const ring of d.split("z").filter(Boolean)) {
		const [px = 0, py = 0, ...steps] = ring.match(/-?\d+/g)!.map(Number)
		const points = [[px, py]]
		for (let i = 0; i < steps.length; i += 2) {
			const [a, b] = points.at(-1)!
			points.push([a! + steps[i]!, b! + steps[i + 1]!])
		}
		points.forEach(([a, b], i) => {
			const [c, e] = points.at(i - 1)!
			if (b! > y !== e! > y && x < ((c! - a!) * (y - b!)) / (e! - b!) + a!)
				isIn = !isIn
		})
	}
	return isIn
}

describe("countries", () => {
	it("are the members and observers of the United Nations", () => {
		expect(countries).toHaveLength(195)
		expect(
			idsWhere(
				countries,
				({ id }) =>
					!fact(attested.countries, id).un && !(id in settled.unNames),
			),
		).toEqual([])
	})

	it("have the capital two sources give, or a reason", () => {
		expect(
			idsWhere(countries, ({ id, capital }) => {
				if (!capital) return false
				const { capital: seen } = fact(
					attested.countries as Record<string, { capital?: { agree: number } }>,
					id,
				)
				return (seen?.agree ?? 0) < 2 && !(id in settled.capitals)
			}),
		).toEqual([])
	})

	it("say why when they ask for no capital", () => {
		expect(
			idsWhere(countries, ({ capital, noCapital }) => !capital && !noCapital),
		).toEqual([])
	})
})

describe("former countries", () => {
	it("have the years Wikidata gives, or a reason", () => {
		expect(
			idsWhere(former, ({ id, from, to }) => {
				const seen = fact(
					attested.former as Record<string, { from: number[]; to: number[] }>,
					id,
				)
				const agrees = seen.from.includes(from) && seen.to.includes(to)
				return !agrees && !(id in settled.former)
			}),
		).toEqual([])
	})

	it("have a capital Wikidata gives", () => {
		expect(
			idsWhere(former, ({ id, capital }) => {
				const { capitals } = fact(
					attested.former as Record<string, { capitals: string[] }>,
					id,
				)
				return !capitals.includes(capital.name)
			}),
		).toEqual([])
	})

	it("have a page of a second source for each year and capital", () => {
		for (const { id, from, to, capital } of former) {
			const seen = fact(
				witnesses.former as Record<string, { facts: string[]; says: string }[]>,
				id,
			)
			const says = (what: string) =>
				seen.find(({ facts }) => facts.includes(what))?.says.toLowerCase()
			expect(says("from"), id).toContain(String(from))
			expect(says("to"), id).toContain(String(to))
			// One page lost its accents.
			expect(says("capital"), id).toContain(
				capital.name.toLowerCase().replace("á", ""),
			)
		}
	})

	it("hold their capital inside their borders, or on the shore", () => {
		const outside = idsWhere(former, ({ id, frame }) => {
			const { d, seat } = maps.get(frame)!.features[id]!
			const [x, y] = seat!
			// Naples is a port: the outline is rounded to the unit.
			const around = [-1, 0, 1].flatMap((dx) =>
				[-1, 0, 1].map((dy) => [x + dx, y + dy] as const),
			)
			return !around.some((point) => holds(d!, point))
		})
		expect(outside).toEqual([])
	})

	it("ended within the last two centuries", () => {
		expect(idsWhere(former, ({ to }) => to < 1825)).toEqual([])
	})
})

describe("cities, rivers, deserts and ranges", () => {
	it("stand where both sources put them, or a reason", () => {
		expect(
			idsWhere(places, ({ id }) => {
				const { apart, span = 0 } = fact(
					attested.places as Record<string, { apart?: number; span?: number }>,
					id,
				)
				// The point of a river is often its mouth, or its very source.
				const isNear = apart !== undefined && apart <= Math.max(20, span / 4)
				return !isNear && !(id in settled.places)
			}),
		).toEqual([])
	})

	it("say what two sources agree on, about nearly all of them", () => {
		const ids = new Set(countries.map(({ id }) => id))
		const said = Object.entries(about as Record<string, About>)
		expect(idsWhere(places, ({ id }) => !(id in about)).length).toBeLessThan(15)
		for (const [id, { in: among = [], from, to, peak }] of said) {
			expect(
				places.some((place) => place.id === id),
				id,
			).toBe(true)
			for (const country of [...among, ...(from ? [from] : [])])
				expect(ids, id).toContain(country)
			if (to) expect(to, id).toMatch(/^the [A-Z]|^Lake |Bay$/)
			if (peak) expect(peak.metres, id).toBeGreaterThan(500)
		}
	})

	it("stay between five and fifteen cities and rivers a continent", () => {
		const counts = Map.groupBy(
			places.filter(({ kind }) => kind === "city" || kind === "river"),
			({ kind, continent }) => `${continent} ${kind}`,
		)
		expect(counts.size).toBe(12)
		for (const [what, list] of counts) {
			expect(list.length, what).toBeGreaterThanOrEqual(5)
			expect(list.length, what).toBeLessThanOrEqual(15)
		}
	})
})

describe("pictures", () => {
	it("have every flag, under a licence that allows it", () => {
		const allowed = /^(Public domain|CC0|CC BY(-SA)? [34]\.0|OGL|Attribution)/i
		const flown = [
			...countries.map(({ id }) => id),
			...former
				.filter(({ id }) => id !== "austria-hungary")
				.map(({ id }) => id),
		]
		for (const id of flown) {
			const { licence } = fact(
				flagFacts as Record<string, { licence: string }>,
				id,
			)
			expect(licence, id).toMatch(allowed)
			expect(
				existsSync(new URL(`../public/flags/${id}.webp`, import.meta.url)),
				id,
			).toBe(true)
		}
	})

	it("credit every flag that is not in the public domain", () => {
		const credits = readFileSync(
			new URL("../public/flags/LICENSE.txt", import.meta.url),
			"utf8",
		)
		const owed = Object.entries(flagFacts)
			.filter(([, { licence }]) => !/^(Public domain|CC0)/i.test(licence))
			.map(([id]) => `${id}.webp`)
		expect(credits.match(/^\S+\.webp$/gm)?.toSorted()).toEqual(owed.toSorted())
	})

	it("draw every place on the map that asks for it", () => {
		const undrawn = [
			...idsWhere(
				countries,
				({ id, frame }) => !maps.get(frame)?.countries[id],
			),
			...idsWhere(former, ({ id, frame }) => !maps.get(frame)?.features[id]?.d),
			...idsWhere(places, ({ id, kind, continent }) => {
				const shape = maps.get(mapOf({ continent }))?.features[id]
				return kind === "city" ? !shape : !shape?.d
			}),
		]
		expect(undrawn).toEqual([])
	})

	it("draw every town, lake and river of the Finnish pack", () => {
		const { name, towns, lakes, rivers } = finnishMap
		const { features } = maps.get(name)!
		for (const id of Object.keys({ ...lakes, ...rivers }))
			expect(features[id]?.d, id).toBeTruthy()
		expect(Object.keys(features).toSorted()).toEqual(
			Object.keys({ ...towns, ...lakes, ...rivers }).toSorted(),
		)
	})

	it("draw a city, and what it is in, on the map of its country too", () => {
		const cities = places.filter(({ kind }) => kind === "city")
		const undrawn = idsWhere(cities, ({ id, continent, country }) => {
			const { frame } = countries.find((one) => one.id === country)!
			return [frame, mapOf({ continent })].some((name) => {
				const map = maps.get(name)!
				return !map.features[id] || !map.countries[country!]
			})
		})
		expect(undrawn).toEqual([])
	})

	it("keep each of them in sight before the map is moved", () => {
		const outside = [...maps].flatMap(
			([name, { w, h, countries: drawn, features }]) => {
				const asked = [
					...countries
						.filter(({ frame }) => frame === name)
						.map(({ id }) => [id, drawn[id]!] as const),
					...Object.entries(features),
				]
				return asked
					.filter(
						([, { at }]) => at[0] < 0 || at[1] < 0 || at[0] > w || at[1] > h,
					)
					.map(([id]) => `${name}: ${id}`)
			},
		)
		expect(outside).toEqual([])
	})
})
