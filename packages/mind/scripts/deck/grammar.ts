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
			// `Ei koskaan.` needs no verb; a verb that is there must be negated.
			const isElliptical =
				text === "ei" && !rest.some(({ forms }) => forms.some(isVerbal))
			const isNegated =
				!NEGATIONS.test(text) ||
				isElliptical ||
				rest.some(({ forms }) => forms.some(isNegative))
			const isCounted =
				!NUMERALS.has(text) ||
				words[index - 1]?.text === "kello" ||
				!next.forms.some(isNominal) ||
				next.forms.includes("par sg")
			// `Meidän keittiö` is spoken Finnish: the thing owned takes an ending.
			const ending = POSSESSORS[text]
			const isOwned =
				!ending ||
				next.forms.some(isVerbal) ||
				rest.some(({ forms }) =>
					forms.some((form) => form.split(" ").includes(ending)),
				)
			return [
				...(agrees ? [] : [problem(`breaks the person of ${text}`)]),
				...(isNegated ? [] : [problem(`has no negated verb after ${text}`)]),
				...(isCounted ? [] : [problem(`needs a partitive after ${text}`)]),
				...(isOwned ? [] : [problem(`lacks the ending of ${text}`)]),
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

const POSSESSORS: Record<string, string> = {
	minun: "poss1sg",
	sinun: "poss2sg",
	hänen: "poss3",
	meidän: "poss1pl",
	teidän: "poss2pl",
	heidän: "poss3",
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

export const clausesOf = (sentence: string): string[] =>
	sentence.split(/[,.!?:] ?/)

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
const isVerbal = (form: string): boolean => isFinite(form) || form === "inf"
const isNominal = (form: string): boolean =>
	/\b(?:nom|gen|par|acc|ess|tra|ine|ela|ill|ade|abl|all)\b/.test(form) &&
	!/\b(?:ma|e|nut|va)\b/.test(form)
const isNegative = (form: string): boolean =>
	/\b(?:neg|nut|tu|imp)\b/.test(form)
