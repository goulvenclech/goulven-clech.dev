import { lookups, type Attestation, type Sentence } from "./checks.ts"

/**
 * Agreement rules simple enough to check word by word. They catch what a
 * dictionary of forms cannot: a right form in the wrong place.
 */
export function grammarProblems(
	{ where, fi }: Sentence,
	attestation: Attestation,
): string[] {
	const problem = (rule: string): string => `${where}: "${fi}" ${rule}`
	return clausesOf(fi).flatMap((clause) => {
		const words = lookups(clause).map((spellings) => ({
			text: spellings[0],
			forms: formsOf(spellings, attestation),
		}))
		return words.flatMap(({ text }, index) => {
			const rest = words.slice(index + 1)
			const next = rest.at(0)
			if (!next) return []

			const person = SUBJECTS[text]
			const agrees =
				!person ||
				!next.forms.some(isFinite) ||
				next.forms.some((form) => form.split(" ").includes(person))
			const isNegated =
				!NEGATIONS.test(text) ||
				rest.some(({ forms }) => forms.some(isNegative))
			const isCounted =
				!NUMERALS.has(text) ||
				words[index - 1]?.text === "kello" ||
				!next.forms.some(isNominal) ||
				next.forms.includes("par sg")
			return [
				...(agrees ? [] : [problem(`breaks the person of ${text}`)]),
				...(isNegated ? [] : [problem(`has no negated verb after ${text}`)]),
				...(isCounted ? [] : [problem(`needs a partitive after ${text}`)]),
			]
		})
	})
}

const SUBJECTS: Record<string, string> = {
	minä: "sg1",
	sinä: "sg2",
	hän: "sg3",
	me: "pl1",
	te: "pl2",
	he: "pl3",
}

const NEGATIONS = /^(?:en|et|ei|emme|ette|eivät|älä|älkää)(?:kö)?$/

const NUMERALS = new Set([
	"kaksi",
	"kolme",
	"neljä",
	"viisi",
	"kuusi",
	"seitsemän",
	"kahdeksan",
	"yhdeksän",
	"kymmenen",
	"kaksikymmentä",
	"sata",
	"tuhat",
	"monta",
])

const clausesOf = (sentence: string): string[] => sentence.split(/[,.!?:] ?/)

function formsOf(spellings: string[], { tokens }: Attestation): string[] {
	return spellings.flatMap((word) =>
		[...(tokens[word]?.voikko ?? []), ...(tokens[word]?.omorfi ?? [])].map(
			(key) => key.slice(key.indexOf("|") + 1),
		),
	)
}

// Marks inside a form are in alphabetical order.
const isFinite = (form: string): boolean =>
	/\b(?:pass|(?:sg|pl)[123])\b/.test(form)
const isNominal = (form: string): boolean =>
	/\b(?:nom|gen|par|acc|ess|tra|ine|ela|ill|ade|abl|all)\b/.test(form) &&
	!/\b(?:ma|e|nut|va)\b/.test(form)
const isNegative = (form: string): boolean =>
	/\b(?:neg|nut|tu|imp)\b/.test(form)
