import type { Deck } from "$src/deck/exercise"

/** What a pack's button needs before its cards arrive. */
export interface Pack {
	id: string
	title: string
	load: () => Promise<Deck>
}

/** The only place that knows where the cards come from. */
export const packs: readonly Pack[] = [
	{
		id: "fi",
		title: "Finnish",
		load: async () => (await import("./fixtureDeck")).fixtureDeck,
	},
]
