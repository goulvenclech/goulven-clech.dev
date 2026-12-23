import nouns from "../../data/fi/nouns.json"
import order from "../../data/fi/order.json"
import patterns from "../../data/fi/patterns.json"

const noteFiles = import.meta.glob<unknown[]>("../../data/fi/notes/*.json", {
	eager: true,
	import: "default",
})

/** The Finnish deck files, unchecked: `compileDeck("fi", …)` validates them. */
export const finnishSources: unknown = {
	notes: Object.values(noteFiles).flat(),
	order,
	patterns,
	nouns,
}
