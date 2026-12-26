import { describe, expect, it } from "vitest"
import lookalikes from "../data/geography/lookalikes.json"
import { replayLog, startSession } from "$src/engine"
import { compileAtlas } from "$src/geography/compile"
import { openAtlas } from "$src/geography/deck"
import { atlasSources } from "$src/geography/sources"
import { nameJudge } from "$src/geography/names"

const atlas = compileAtlas("geography", atlasSources)
const deck = openAtlas(atlas)
const { judge } = nameJudge(deck.places)

describe("the pack", () => {
	it("asks where every place is, and never for a capital that is no question", () => {
		const types = (id: string) => deck.places.get(id)!.types.toSorted()
		expect(types("fr")).toEqual(["capital", "find", "flag", "name"])
		for (const id of ["mc", "sg", "va", "nr"])
			expect(types(id), id).toEqual(["find", "flag", "name"])
		expect(types("nile")).toEqual(["find", "name"])
		expect(types("soviet-union")).toEqual(["capital", "flag", "name"])
		expect(types("austria-hungary")).toEqual(["capital", "name"])
	})

	it("teaches an answer before it asks for it", () => {
		const introduced = (id: string) =>
			deck.notes.find((note) => note.id === id)!.introduced
		// Its name was given when it was found.
		expect(introduced("fr")).not.toContain("name")
		expect(introduced("fr")).toContain("flag")
		expect(introduced("soviet-union")).toContain("name")
	})

	it("opens with maps, capitals and flags on the first day", () => {
		const { steps } = startSession({
			deck,
			progress: replayLog([]),
			today: "2026-01-01",
		})
		expect(new Set(steps.map(({ exercise }) => exercise.type))).toEqual(
			new Set(["find", "capital", "flag"]),
		)
	})

	it("asks for all its taps before it opens a phone's keyboard", () => {
		const { steps } = startSession({
			deck,
			progress: replayLog([]),
			today: "2026-01-01",
		})
		const isTap = steps.map(({ exercise }) => exercise.type === "find")
		expect(isTap.lastIndexOf(true)).toBeLessThan(isTap.indexOf(false))
	})

	it("holds apart the places that are easy to mix up", () => {
		const rank = (id: string) => deck.places.get(id)!.rank
		const groups = [
			...lookalikes.flags.map(({ tells }) => Object.keys(tells)),
			...lookalikes.apart,
		]
		// The end of the pack has nothing left to put between the last ones.
		const last = atlas.places.length - 40
		const close = groups.flatMap((group) =>
			group.flatMap((a, i) =>
				group
					.slice(i + 1)
					.filter((b) => Math.max(rank(a), rank(b)) < last)
					.filter((b) => Math.abs(rank(a) - rank(b)) < 14)
					.map((b) => `${a} ${b}`),
			),
		)
		expect(close).toEqual([])
	})
})

describe("the order of the pack", () => {
	it("weighs the people of a city with its renown", () => {
		const rank = (id: string) => deck.places.get(id)!.rank
		expect(rank("sao-paulo")).toBeLessThan(rank("curitiba"))
	})
})

it("knows something about its rivers, ranges, deserts and cities", () => {
	expect(deck.places.get("danube")!.about).toEqual({
		from: "de",
		to: "the Black Sea",
	})
	expect(deck.places.get("alps")!.about!.peak!.name).toBe("Mont Blanc")
})

describe("what tells flags apart", () => {
	const groups = lookalikes.flags.map(({ cue = [], tells }) => ({
		cue,
		tells: Object.entries(tells),
	}))

	it("has a line for each flag of a group, in one group alone", () => {
		const ids = groups.flatMap(({ tells }) => tells.map(([id]) => id))
		expect(ids).toHaveLength(new Set(ids).size)
		for (const [id, tell] of groups.flatMap(({ tells }) => tells)) {
			const { name, flag } = deck.places.get(id)!
			expect(flag, id).toBeDefined()
			expect(tell.replaceAll("’", "'"), id).toContain(name)
		}
	})

	it("says of no two the same thing", () => {
		for (const { tells } of groups) {
			const said = tells.map(([id, tell]) =>
				tell.replaceAll("’", "'").replace(deck.places.get(id)!.name, ""),
			)
			expect(new Set(said).size, said.join()).toBe(said.length)
		}
	})

	it("adds the continent where no eye could tell", () => {
		for (const { cue, tells } of groups)
			for (const id of cue) {
				expect(tells.map(([other]) => other)).toContain(id)
				expect(deck.places.get(id)!.flag!.cue).toBe(true)
			}
	})
})

describe("a typed name", () => {
	it.each([
		["france", "fr", "name", "exact"],
		["cote d ivoire", "ci", "name", "slip"],
		["Côte d’Ivoire", "ci", "name", "exact"],
		["Ivory Coast", "ci", "name", "wording"],
		["the gambia", "gm", "name", "exact"],
		["St Lucia", "lc", "name", "exact"],
		["Bosnia & Herzegovina", "ba", "flag", "exact"],
		["rocky", "rocky-mountains", "name", "exact"],
		["Mississippi River", "mississippi", "name", "exact"],
		["Mississipi", "mississippi", "name", "slip"],
		["ouagadogou", "bf", "capital", "slip"],
		["washington", "us", "capital", "wording"],
		["la paz", "bo", "capital", "wording"],
		// The question says it already.
		["Kuwait", "kw", "capital", "mistaken"],
		["Ho Chi Minh", "ho-chi-minh-city", "name", "wording"],
		// Too short for a slip.
		["Pero", "pe", "name", "mistaken"],
		["", "fr", "name", "mistaken"],
	] as const)("%s, for %s, is %s: %s", (typed, id, type, verdict) => {
		expect(judge(typed, id, type).verdict).toBe(verdict)
	})

	it("names the place a wrong answer belongs to", () => {
		expect(judge("Nigeria", "ne", "name")).toEqual({
			verdict: "mistaken",
			other: "ng",
		})
		// The country, not the river, when a country is asked.
		expect(judge("Niger", "ng", "name")).toMatchObject({ other: "ne" })
		expect(judge("Lima", "bo", "capital")).toMatchObject({ other: "pe" })
		expect(judge("Atlantis", "gr", "name")).toMatchObject({ other: null })
	})

	it("passes a slip that is as close to a city", () => {
		expect(judge("Usaka", "zm", "capital")).toEqual({ verdict: "slip" })
	})

	it("takes a city for itself, before a state that is gone", () => {
		for (const [typed, country, id] of [
			["Sydney", "au", "sydney"],
			["Sidney", "au", "sydney"],
			["Istanbul", "tr", "istanbul"],
			["Naples", "it", "naples"],
			// The city has another name now: this one is the capital's.
			["Saigon", "vn", "south-vietnam"],
		] as const)
			expect(judge(typed, country, "capital"), typed).toEqual({
				verdict: "mistaken",
				other: id,
			})
	})

	it("never passes for another place of the same map", () => {
		const places = [...deck.places.values()]
		const taken: string[] = []
		for (const type of ["name", "capital"] as const) {
			const named = places.flatMap((place) => {
				const { name, accept = [] } =
					type === "name" ? place : (place.capital ?? { name: "" })
				return name ? [{ place, names: [name, ...accept] }] : []
			})
			for (const { place } of named)
				for (const other of named) {
					const isRival =
						other.place.kind === place.kind && other.place !== place
					if (!isRival) continue
					for (const name of other.names)
						if (judge(name, place.id, type).verdict !== "mistaken")
							taken.push(`${name} for ${place.name}`)
				}
		}
		// These pairs do share a capital.
		expect(new Set(taken)).toEqual(
			new Set([
				"Belgrade for Serbia and Montenegro",
				"Belgrade for Yugoslavia",
				"Berlin for East Germany",
				"Berlin for Prussia",
				"Jerusalem for Israel",
				"Jerusalem for Palestine",
			]),
		)
	})
})
