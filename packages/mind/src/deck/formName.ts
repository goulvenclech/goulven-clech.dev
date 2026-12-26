/**
 * The deck's form labels (`sg ine`, `prs sg1 ko`) in words, for the line under
 * a correction. Names are the grammar's own, true of the form in any sentence.
 * A mark with no certain name gives `null`, and the line is left out.
 */
export const BASIC_FORM = "the basic form"

/**
 * A case's usual sense follows its name only where it holds across the pack.
 * The elative is also what one likes, the adessive who owns and by what
 * means, the ablative at what time, the allative for whom.
 */
const CASES: Record<string, string> = {
	gen: "genitive",
	par: "partitive",
	ess: "essive",
	tra: "translative",
	ine: "inessive (in)",
	ela: "elative",
	ill: "illative (into)",
	ade: "adessive",
	abl: "ablative",
	all: "allative",
}

/** With the pronoun the form goes with, as Finnish courses name them. */
const PERSONS: Record<string, string> = {
	sg1: "minä",
	sg2: "sinä",
	sg3: "hän",
	pl1: "me",
	pl2: "te",
	pl3: "he",
}

const TENSES: Record<string, string> = {
	prs: "present",
	pst: "past",
	cnd: "conditional",
}

/** The label of a word as the dictionary gives it. */
export const ENTRY_FORM = "entry"

/** A label's marks come in the order of whoever wrote them: `sg ine`, `ine sg`. */
export const formKey = (label: string): string =>
	label.split(" ").sort().join(" ")

export function formName(label: string): string | null {
	if (label === ENTRY_FORM || label === "inv" || label === "inf")
		return BASIC_FORM
	const marks = label.split(" ")
	const take = (table: Record<string, string>): string | undefined => {
		const at = marks.findIndex((mark) => mark in table)
		return at === -1 ? undefined : table[marks.splice(at, 1)[0]]
	}
	const has = (mark: string): boolean => {
		const at = marks.indexOf(mark)
		if (at !== -1) marks.splice(at, 1)
		return at !== -1
	}

	// `-ko` or `-kö`: the ending follows the word's vowels.
	const question = has("ko") ? ", as a question" : ""
	const name = verbForm(marks, take, has) ?? nominalForm(marks, take, has)
	// What is left is a mark with no certain name: a possessive ending, which
	// hides the case (`mieheni` is three forms), a comparative, an infinitive.
	return name && marks.length === 0 ? `${name}${question}` : null
}

type Take = (table: Record<string, string>) => string | undefined
type Has = (mark: string) => boolean

function verbForm(marks: string[], take: Take, has: Has): string | null {
	if (marks.length === 1 && has("neg")) return "the negative form"
	if (marks.length === 2 && marks.includes("nut") && has("nut"))
		return has("sg") ? "the past participle" : null
	// For one person; the one for several is also the polite one.
	if (has("imp")) return take(PERSONS) === "sinä" ? "the command form" : null
	const tense = take(TENSES)
	if (tense && has("pass")) return `the ${tense} passive`
	const person = take(PERSONS)
	if (tense && person) return `the ${tense} ${person} form`
	// `en`, `et`, `ei`: the negative verb has persons and no tense.
	if (!tense && person && marks.length === 0) return `the ${person} form`
	return null
}

function nominalForm(marks: string[], take: Take, has: Has): string | null {
	const plural = has("pl")
	if (!plural && !has("sg")) return null
	if (has("nom")) return plural ? "the plural" : BASIC_FORM
	const name = take(CASES)
	if (!name) return null
	return plural ? `the plural ${name}` : `the ${name}`
}
