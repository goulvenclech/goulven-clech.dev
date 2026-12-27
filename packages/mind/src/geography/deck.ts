import type {
	CardType,
	Deck,
	DeckNote,
	PlaceExercise,
} from "$src/deck/exercise"

/**
 * The geography pack as the browser receives it: what home needs to count the
 * day's cards. How a card looks and is judged is `cards.ts`, which only an
 * open lesson fetches.
 */
export interface CompiledAtlas {
	id: string
	title: string
	places: Place[]
	/** Groups of confusable flags. */
	tells: Tells[]
}

export type PlaceKind =
	"country" | "former" | "city" | "river" | "desert" | "range"

/** What tells each flag of a group from the others, by place. */
export type Tells = Partial<Record<string, string>>

export interface About {
	/** Its countries, by id, the largest share first. */
	in?: string[]
	/** The country a river rises in, by id, and what it flows into. */
	from?: string
	to?: string
	/** The highest of a range. */
	peak?: { name: string; metres: number }
}

export interface Place {
	id: string
	kind: PlaceKind
	name: string
	/** A sentence says « the » before it. */
	the?: true
	/** Other names that answer its cards. */
	accept?: string[]
	/** Order of introduction, most useful first. */
	rank: number
	/** Its cards, in the order they open. */
	types: PlaceExercise["type"][]
	/** The map that asks for it, in `/maps/`. */
	map: string
	/** The continent, as it reads. */
	where: string
	/** What two sources say of a city, a river, a desert or a range. */
	about?: About
	capital?: { name: string; accept?: string[]; note?: string }
	flag?: {
		/** Width over height. */
		ratio: number
		/** Its card says where the country is: another flag is the same. */
		cue?: true
	}
	/** Years of a former country, and what ended it. */
	was?: {
		years: string
		end: string
		/** The year its outline shows. */
		borders: number
	}
}

/** Its name inside a sentence. */
export const inSentence = ({ name, the }: Place): string =>
	the ? `the ${name}` : name

export interface Atlas extends Deck {
	places: ReadonlyMap<string, Place>
	tells: CompiledAtlas["tells"]
	exercises(noteId: string, type: CardType): readonly PlaceExercise[]
}

/**
 * Its name on the map is asked once its place was found, and needs no
 * introduction then. Nothing else teaches the answer to another card.
 */
const introducedOf = (types: Place["types"]) =>
	types.filter((type) => type !== "name" || !types.includes("find"))

export function openAtlas({ id, title, places, tells }: CompiledAtlas): Atlas {
	const byId = new Map(places.map((place) => [place.id, place]))
	return {
		id,
		title,
		places: byId,
		tells,
		notes: places.map(({ id, rank, types }): DeckNote => ({
			id,
			rank,
			types,
			introduced: introducedOf(types),
		})),
		exercises(noteId, type) {
			const place = byId.get(noteId)
			const asked = place?.types.find((other) => other === type)
			if (!place || !asked) return []
			const entry = { noteId, variant: "entry", tier: 1 }
			if (asked === "find")
				return [{ ...entry, type: asked, map: place.map, answer: place.id }]
			const { name, capital } = place
			const answer = asked === "capital" ? capital!.name : name
			return [{ ...entry, type: asked, answer }]
		},
	}
}
