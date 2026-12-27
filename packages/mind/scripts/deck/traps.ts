import type { Reading } from "./morphology.ts"

/**
 * Mistakes a Finnish deck written by a machine is likely to make. The sources
 * must tell the right form from the wrong ones, or the gate proves nothing. The
 * attestation keeps how each is read, and a correction names a form from it.
 */
interface Trap extends Reading {
	about: string
	right: string
	wrong: string[]
}

export const TRAPS: Trap[] = [
	{
		about: "strong grade kept",
		lemma: "kauppa",
		form: "sg ine",
		right: "kaupassa",
		wrong: ["kauppassa", "kaupasa"],
	},
	{
		about: "weak grade in the illative",
		lemma: "kauppa",
		form: "sg ill",
		right: "kauppaan",
		wrong: ["kaupaan", "kauppan"],
	},
	{
		about: "nk → ng",
		lemma: "kaupunki",
		form: "sg ine",
		right: "kaupungissa",
		wrong: ["kaupunkissa"],
	},
	{
		about: "k that disappears",
		lemma: "jalka",
		form: "sg gen",
		right: "jalan",
		wrong: ["jalkan"],
	},
	{
		about: "reverse gradation",
		lemma: "osoite",
		form: "sg gen",
		right: "osoitteen",
		wrong: ["osoiten"],
	},
	{
		about: "vowel harmony",
		lemma: "kylä",
		form: "sg ine",
		right: "kylässä",
		wrong: ["kylässa", "kylassa"],
	},
	{
		about: "illative with h",
		lemma: "työ",
		form: "sg ill",
		right: "työhön",
		wrong: ["työön"],
	},
	{
		about: "illative in -seen",
		lemma: "huone",
		form: "sg ill",
		right: "huoneeseen",
		wrong: ["huoneen", "huoneehen"],
	},
	{
		about: "adessive place",
		lemma: "asema",
		form: "sg ade",
		right: "asemalla",
		wrong: ["asemassa"],
	},
	{
		about: "partitive in -ta",
		lemma: "vesi",
		form: "sg par",
		right: "vettä",
		wrong: ["vesiä", "vesitä"],
	},
	{
		about: "plural partitive",
		lemma: "lapsi",
		form: "pl par",
		right: "lapsia",
		wrong: ["lapset", "lapsea"],
	},
	{
		about: "negated verb without a person",
		lemma: "mennä",
		form: "neg",
		right: "mene",
		wrong: ["menen", "menee"],
	},
	{
		about: "homograph: kuusi is six before it is spruce",
		lemma: "kuusi",
		form: "sg par",
		right: "kuutta",
		wrong: ["kuusi"],
	},
	{
		about: "homograph: tulen is of tulla and of tuli",
		lemma: "tulla",
		form: "prs sg1",
		right: "tulen",
		wrong: ["tulin"],
	},
	{
		about: "vowel length",
		lemma: "tuuli",
		form: "sg nom",
		right: "tuuli",
		wrong: ["tuli", "tulli"],
	},
	{
		about: "the homograph of a common word",
		lemma: "viini",
		form: "sg par",
		right: "viiniä",
		wrong: ["viintä"],
	},
	{
		about: "outer cases: Tampere",
		lemma: "Tampere",
		form: "sg ade",
		right: "Tampereella",
		wrong: ["Tampereessa", "Tampereeseen"],
	},
	{
		about: "outer cases: Vantaa",
		lemma: "Vantaa",
		form: "sg ade",
		right: "Vantaalla",
		wrong: ["Vantaassa", "Vantaaseen"],
	},
	{
		about: "outer cases: Rauma",
		lemma: "Rauma",
		form: "sg ade",
		right: "Raumalla",
		wrong: ["Raumassa", "Raumaan"],
	},
	{
		about: "outer cases: Rovaniemi",
		lemma: "Rovaniemi",
		form: "sg ade",
		right: "Rovaniemellä",
		wrong: ["Rovaniemessä", "Rovaniemeen"],
	},
	{
		about: "outer cases: Seinäjoki",
		lemma: "Seinäjoki",
		form: "sg ade",
		right: "Seinäjoella",
		wrong: ["Seinäjoessa", "Seinäjokeen"],
	},
]
