import deck from "../../data/fi/deck.json"
import map from "../../data/fi/map.json"
import nouns from "../../data/fi/nouns.json"
import order from "../../data/fi/order.json"
import patterns from "../../data/fi/patterns.json"
import pictures from "../../data/fi/pictures.generated.json"

const noteFiles = import.meta.glob<unknown[]>("../../data/fi/notes/*.json", {
	eager: true,
	import: "default",
})

/**
 * The Finnish deck files, unchecked: `compileDeck("fi", …)` validates them.
 *
 * Words were picked by hand, then compared with the frequency list of Yle news
 * by Daniel Radice, CC BY 4.0:
 * https://github.com/danradice/yle-uutiset-taajuussanakirja
 */
export const finnishSources: unknown = {
	...deck,
	notes: Object.values(noteFiles).flat(),
	order,
	patterns,
	nouns,
	map,
	pictures,
}
