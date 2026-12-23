import { lookups, type Attestation } from "./checks.ts"
import { clausesOf } from "./grammar.ts"
import type { DeckSources } from "../../src/deck/schema.ts"

type Addressee = "singular" | "plural"

/** One stranger is addressed in the plural. */
const PINS: Record<Addressee, RegExp> = {
	singular: /\(singular\)/,
	plural: /\((?:plural|polite)\)/,
}

/**
 * English has one `you` where Finnish has two. Wherever the answer to type
 * depends on it, the prompt says which one it means.
 */
export function unpinnedPrompts(
	{ notes, patterns }: DeckSources,
	attestation: Attestation,
): string[] {
	const entries = notes.map(({ id, kind, fi, en }) => ({
		where: id,
		en,
		addressee:
			kind === "word" ? addresseeOf("", fi) : entryAddressee(fi, attestation),
	}))
	const sentences = notes.flatMap((note) =>
		note.sentences.map(({ id, en, form, lemma }) => ({
			where: `${note.id} ${id}`,
			en,
			addressee: addresseeOf(form, lemma ?? note.fi),
		})),
	)
	const frames = patterns.map(({ id, en, expression }) => ({
		where: `pattern ${id}`,
		en,
		addressee: expression
			? addresseeOf(expression.form, expression.lemma)
			: null,
	}))
	return [...entries, ...sentences, ...frames].flatMap(
		({ where, en, addressee }) =>
			addressee && !PINS[addressee].test(en)
				? [`${where}: "${en}" does not say that you is ${addressee}`]
				: [],
	)
}

function addresseeOf(form: string, lemma: string): Addressee | null {
	if (/\b(?:sg2|poss2sg)\b/.test(form) || lemma === "sinä") return "singular"
	if (/\b(?:pl2|poss2pl)\b/.test(form) || lemma === "te") return "plural"
	return null
}

/** An expression declares no form: its words tell whom it speaks to. */
function entryAddressee(
	entry: string,
	{ tokens }: Attestation,
): Addressee | null {
	const addressees = clausesOf(entry).flatMap((clause) =>
		lookups(clause).map((spellings, index) => {
			const readings = spellings
				.flatMap((word) => tokens[word]?.voikko ?? [])
				.map((key) => {
					const [lemma, form] = key.split("|")
					return { form, addressee: addresseeOf(form, lemma) }
				})
			const isNoun = readings.some(({ form }) => /\bnom\b/.test(form))
			// `Pala kakkua.` opens with a noun that is also an imperative.
			const canOrder = index === 0 && (entry.endsWith("!") || !isNoun)
			const speaksTo = readings.find(
				({ form, addressee }) =>
					addressee &&
					(/\b(?:prs|pst)\b/.test(form) ||
						(canOrder && /\bimp\b/.test(form)) ||
						readings.every((reading) => reading.addressee)),
			)
			return speaksTo?.addressee
		}),
	)
	return addressees.find((addressee) => addressee) ?? null
}
