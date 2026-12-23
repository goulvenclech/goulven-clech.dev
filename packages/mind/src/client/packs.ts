import { openDeck, type CompiledDeck } from "$src/deck/compiled"
import type { Deck } from "$src/deck/exercise"

/** What a pack's button needs before its cards arrive. */
export interface Pack {
	id: string
	title: string
	load: () => Promise<Deck>
}

/** The only place that knows where the cards come from. */
export const packs: readonly Pack[] = [
	{ id: "fi", title: "Finnish", load: () => fetchDeck("/decks/fi.json") },
]

async function fetchDeck(url: string): Promise<Deck> {
	const response = await fetch(url)
	if (!response.ok) throw new Error(`${url} answered ${response.status}`)
	return openDeck((await response.json()) as CompiledDeck)
}
