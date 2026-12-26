import {
	openDeck,
	type CompiledDeck,
	type FinnishDeck,
} from "$src/deck/compiled"
import type { Deck } from "$src/deck/exercise"
import { openAtlas, type Atlas, type CompiledAtlas } from "$src/geography/deck"
import type { CardSet } from "./card"
import { finnishCards } from "./finnishCards"

/** What a pack's button needs before its cards arrive. */
export interface Pack {
	id: string
	title: string
	/** What home counts the day's cards from. */
	load(): Promise<Deck>
	/**
	 * How it shows them, given what `load` returned. A promise only the first
	 * time, for a pack whose code is fetched when it opens.
	 */
	cards(deck: Deck): CardSet | Promise<CardSet>
}

let placeCards: typeof import("$src/geography/cards").placeCards | undefined

/** The only place that knows where the cards come from. */
export const packs: readonly Pack[] = [
	{
		id: "fi",
		title: "Finnish",
		load: async () => openDeck(await fetchJson<CompiledDeck>("/decks/fi.json")),
		cards: (deck: FinnishDeck) => finnishCards(deck),
	},
	{
		id: "geography",
		title: "Geography",
		load: async () =>
			openAtlas(await fetchJson<CompiledAtlas>("/decks/geography.json")),
		// Its maps and its code wait for the first lesson of the visit.
		cards: (deck: Atlas) =>
			placeCards?.(deck) ??
			import("$src/geography/cards").then((module) => {
				placeCards = module.placeCards
				return placeCards(deck)
			}),
	},
]

async function fetchJson<T>(url: string): Promise<T> {
	const response = await fetch(url)
	if (!response.ok) throw new Error(`${url} answered ${response.status}`)
	return (await response.json()) as T
}
