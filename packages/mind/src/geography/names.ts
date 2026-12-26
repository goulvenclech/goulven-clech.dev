import type { Judgement } from "$src/deck/exercise"
import type { Atlas, Place } from "./deck"

/**
 * Reads a typed name the way a person would: accents, case, hyphens and a
 * leading « the » say nothing, and one slip of a finger is no mistake, unless
 * it lands on the name of another place.
 */
export interface NameJudge {
	judge(
		typed: string,
		noteId: string,
		type: "name" | "capital" | "flag",
	): Judgement
}

const WORDS: Record<string, string> = { st: "saint", "&": "and" }
/** Said or not: the Alps, Rio Negro river, Gobi desert. */
const GENERIC = /\b(the|river|desert|mountains?|mts|range)\b/g

export function normalise(name: string): string {
	return name
		.normalize("NFD")
		.replace(/\p{Diacritic}/gu, "")
		.toLowerCase()
		.replace(/ß/g, "ss")
		.replace(/ł/g, "l")
		.replace(/ı/g, "i")
		.replace(/['’ʻ.]/g, "")
		.replace(/&/g, " & ")
		.split(/[\s,\-–/]+/)
		.map((word) => WORDS[word] ?? word)
		.join(" ")
		.trim()
}

/** « Rocky » for the Rocky Mountains, but never nothing at all. */
const core = (name: string): string => {
	const whole = normalise(name)
	return whole.replace(GENERIC, "").replace(/\s+/g, " ").trim() || whole
}

/** Slips allowed: a short name has none to spare. */
const allowance = (name: string): number =>
	name.length >= 9 ? 2 : name.length >= 5 ? 1 : 0

/** Letters missed, added, changed or swapped, to get from one to the other. */
export function slips(a: string, b: string): number {
	const rows = Array.from({ length: a.length + 1 }, (_, i) =>
		Array.from({ length: b.length + 1 }, (_, j) =>
			i === 0 ? j : j === 0 ? i : 0,
		),
	)
	for (let i = 1; i <= a.length; i++)
		for (let j = 1; j <= b.length; j++) {
			const same = a[i - 1] === b[j - 1]
			rows[i]![j] = Math.min(
				rows[i - 1]![j]! + 1,
				rows[i]![j - 1]! + 1,
				rows[i - 1]![j - 1]! + (same ? 0 : 1),
				i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]
					? rows[i - 2]![j - 2]! + 1
					: Infinity,
			)
		}
	return rows[a.length]![b.length]!
}

type Field = "name" | "capital"
/** No spelling is close enough. */
const NOBODY = { id: null, gap: Infinity }
/** A spelling of the pack, and whose it is. */
interface Known {
	spelling: string
	id: string
}

export function nameJudge(places: Atlas["places"]): NameJudge {
	const spellings = (place: Place, field: Field): string[] => {
		const { name, accept = [] } =
			field === "name" ? place : (place.capital ?? { name: "" })
		return name === "" ? [] : [name, ...accept].map(core)
	}
	const index = (field: Field): Known[] =>
		[...places.values()].flatMap((place) =>
			spellings(place, field).map((spelling) => ({ spelling, id: place.id })),
		)
	let known: Record<Field | "city", Known[]> | undefined

	return {
		judge(typed, noteId, type) {
			const field = type === "capital" ? "capital" : "name"
			const place = places.get(noteId)!
			const own = spellings(place, field)
			const said = core(typed)
			if (said === "") return { verdict: "mistaken", other: null }
			if (said === own[0]) return { verdict: "exact" }
			if (own.includes(said)) return { verdict: "wording" }

			known ??= {
				name: index("name"),
				capital: index("capital"),
				city: index("name").filter(({ id }) => places.get(id)!.kind === "city"),
			}
			const isOther = ({ id, spelling }: Known) =>
				id !== noteId && !own.includes(spelling)
			// Niger is a country before it is a river, when a country is asked.
			const isAlike = ({ id }: Known) => places.get(id)!.kind === place.kind
			const same = known[field].filter(
				(one) => one.spelling === said && isOther(one),
			)
			const cities = field === "capital" ? known.city.filter(isOther) : []
			const city = cities.find(({ spelling }) => spelling === said)
			// Istanbul is a city before it is another name for Constantinople.
			const isCity =
				city && (same.length === 0 || core(places.get(city.id)!.name) === said)
			const exact = isCity ? city : (same.find(isAlike) ?? same[0])
			if (exact) return { verdict: "mistaken", other: exact.id }

			const closest = (names: readonly Known[]) =>
				names
					.filter(
						({ spelling }) =>
							Math.abs(spelling.length - said.length) <= allowance(spelling),
					)
					.map(({ spelling, id }) => ({
						id,
						gap: slips(said, spelling),
						most: allowance(spelling),
					}))
					.filter(({ gap, most }) => gap <= most)
					.sort((a, b) => a.gap - b.gap)[0] ?? NOBODY
			const mine = closest(own.map((spelling) => ({ spelling, id: noteId })))
			const theirs = closest(known[field].filter(isOther))
			const town = closest(cities)
			// « Usaka » is as close to Osaka, and still means Lusaka.
			if (mine.gap < theirs.gap && mine.gap <= town.gap)
				return { verdict: "slip" }
			const { id: other } = town.gap <= theirs.gap ? town : theirs
			return { verdict: "mistaken", other }
		},
	}
}
