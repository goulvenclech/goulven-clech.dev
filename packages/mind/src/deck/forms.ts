import { parseCloze, type Cloze } from "./cloze.ts"
import type { CompiledForms, CompiledWord } from "./compiled.ts"
import { fold } from "../spelling.ts"
import { BASIC_FORM, ENTRY_FORM, formKey, formName } from "./formName.ts"
import type { DeckSources, NounSource } from "./schema.ts"

/**
 * What the deck's morphology check reads in each word of the deck, as
 * `lemma|form` per reading: `data/fi/attestation.generated.json`.
 */
export type Tokens = Record<string, { voikko: string[]; omorfi: string[] }>

interface Reading {
	lemma: string
	form: string
}

/** The case behind a place's `at`, `to` and `from`. */
const PLACE_CASES = {
	inner: { at: "ine", to: "ill", from: "ela" },
	outer: { at: "ade", to: "all", from: "abl" },
} as const

function nounForms({ fi, place }: NounSource): [string, string][] {
	return Object.entries(fi).flatMap(([role, spelling]): [string, string][] => {
		if (role === "at" || role === "to" || role === "from")
			return place ? [[spelling, `sg ${PLACE_CASES[place][role]}`]] : []
		return [[spelling, `sg ${role}`]]
	})
}

const readingsOf = ({ voikko, omorfi }: Tokens[string]): Reading[] =>
	(voikko.length > 0 ? voikko : omorfi).map((reading) => {
		const [lemma, form] = reading.split("|")
		return { lemma, form }
	})

/** Every word the deck asks for, by the dictionary form its files give. */
function askedLemmas({
	notes,
	patterns,
}: Pick<DeckSources, "notes" | "patterns">): Set<string> {
	return new Set(
		[
			...notes.flatMap(({ fi, sentences }) => [
				fi,
				...sentences.map(({ lemma }) => lemma ?? fi),
			]),
			...patterns.flatMap(({ expression }) => expression?.lemma ?? []),
		].map(fold),
	)
}

const isOfVerb = ({ form }: Reading): boolean =>
	/\b(prs|pst|cnd|imp|neg)\b/.test(form)

/**
 * The words around a sentence's blank, each with the note that teaches it and
 * the forms it may be in. A word stays unread, and so given on every card,
 * when it may be two words of the deck, or when its form has no name that
 * another word could share. `noteOf` finds a word's note by its folded entry.
 */
export function readWords(
	{ before, plain }: Cloze,
	en: string,
	noteOf: ReadonlyMap<string, string>,
	tokens: Tokens,
): (CompiledWord | null)[] {
	const asked = before.split(" ").length - 1
	const inEnglish = new Set(en.split(/[^\p{L}]+/u))
	return plain.split(" ").map((spelled, at) => {
		if (at === asked) return null
		const word = spelled.replace(/[.,!?:]/g, "")
		const entry = noteOf.get(fold(word))
		// `Anna` is a name, and what `antaa` gives. A town has its own note.
		if (!entry && /^\p{Lu}/u.test(word) && inEnglish.has(word)) return {}
		const readings = word in tokens ? readingsOf(tokens[word]) : []
		const taught = readings.flatMap((reading) => {
			const note = noteOf.get(fold(reading.lemma))
			return note ? [{ ...reading, note }] : []
		})
		// `minä` is also a form of `mikä` that nobody writes, but `voi` is as
		// often what `voida` gives as butter.
		if (entry)
			return taught.some(
				(reading) => reading.note !== entry && isOfVerb(reading),
			)
				? null
				: { note: entry }
		const [note, ...others] = new Set(taught.map((reading) => reading.note))
		const forms = taught
			.map(({ form }) => form)
			.filter((form) => (formName(form) ?? BASIC_FORM) !== BASIC_FORM)
		return note && others.length === 0 && forms.length > 0
			? { note, forms: [...new Set(forms.map(formKey))] }
			: null
	})
}

/**
 * By spelling, the persons it may be as a verb the deck asks for, whatever
 * else it also is: `etsin` is a noun too. An order names no subject.
 */
export function compilePersons(
	{ notes, patterns }: DeckSources,
	tokens: Tokens,
): Record<string, string[]> {
	const asked = askedLemmas({ notes, patterns })
	const persons: Record<string, string[]> = {}
	const read = (spelling: string, form: string) => {
		const tags = form.split(" ")
		const found = tags.filter((tag) => /^(sg|pl)[12]$/.test(tag))
		if (found.length === 0 || tags.includes("imp")) return
		const key = fold(spelling)
		persons[key] = [...new Set([...(persons[key] ?? []), ...found])]
	}
	// What a sentence says of its own word holds, whatever word the analysers
	// file it under: `seisot`, of `seistä`.
	for (const { sentences } of notes)
		for (const { fi, form } of sentences) read(parseCloze(fi)!.answer, form)
	for (const [spelling, token] of Object.entries(tokens))
		for (const { lemma, form } of readingsOf(token))
			if (asked.has(fold(lemma))) read(spelling, form)
	return persons
}

/**
 * For each word the deck asks for, the spellings that are forms of it, each
 * with its label when one name is certain and `""` when it is not: a spelling
 * that is two forms of the word (`voi`), also another word of the deck
 * (`voit`, of `voida` and of `voi`), or a word the deck asks for in itself
 * (`missään`, which one analyser reads as a form of `mikä`). A form is then
 * never explained as another word, and named only when the name cannot be
 * wrong.
 *
 * An entry that is also a form of a word the deck does not teach (`koe`, of
 * `kokea`) is listed under that word too, so that it is known to have two
 * readings.
 */
export function compileForms(
	{ notes, nouns, patterns }: DeckSources,
	tokens: Tokens,
): CompiledForms {
	const readings = new Map<string, Reading[]>()
	const read = (spelling: string, lemma: string, form: string) => {
		const key = fold(spelling)
		const known = readings.get(key) ?? []
		readings.set(key, known)
		known.push({ lemma: fold(lemma), form })
	}
	const entries = new Set(notes.map((note) => fold(note.fi)))
	const asked = askedLemmas({ notes, patterns })
	/** `missä` is an entry, and what its own note files under `mikä`. */
	const filedUnder = new Set<string>()
	const declare = (lemma: string, spelling: string, form: string) => {
		read(spelling, lemma, form)
		read(lemma, lemma, ENTRY_FORM)
	}

	const byId = new Map(notes.map((note) => [note.id, note]))
	for (const note of notes) {
		read(note.fi, note.fi, ENTRY_FORM)
		for (const sentence of note.sentences) {
			const lemma = sentence.lemma ?? note.fi
			const { answer } = parseCloze(sentence.fi)!
			declare(lemma, answer, sentence.form)
			if (fold(answer) === fold(note.fi) && fold(lemma) !== fold(note.fi))
				filedUnder.add(`${fold(lemma)}/${fold(answer)}`)
		}
	}
	for (const noun of nouns)
		for (const [spelling, form] of nounForms(noun))
			declare(byId.get(noun.note)!.fi, spelling, form)
	for (const { expression } of patterns)
		if (expression) declare(expression.lemma, expression.blank, expression.form)
	for (const [spelling, token] of Object.entries(tokens))
		for (const { lemma, form } of readingsOf(token)) read(spelling, lemma, form)

	// `me` is plural as the dictionary gives it: for such a word the plural is
	// no part of a form's name.
	const pluralOnly = new Set(
		[...readings].flatMap(([spelling, list]) =>
			list
				.filter(
					({ lemma, form }) =>
						lemma === spelling && /\bnom\b/.test(form) && /\bpl\b/.test(form),
				)
				.map(({ lemma }) => lemma),
		),
	)
	const nameOf = ({ lemma, form }: Reading): string | null =>
		formName(pluralOnly.has(lemma) ? form.replace(/\bpl\b/, "sg") : form)

	const forms: CompiledForms = {}
	for (const [spelling, list] of readings)
		for (const lemma of new Set(list.map((reading) => reading.lemma))) {
			if (!asked.has(lemma) && !entries.has(spelling)) continue
			if (filedUnder.has(`${lemma}/${spelling}`)) continue
			const own = list.filter((reading) => reading.lemma === lemma)
			const names = new Set(own.map(nameOf))
			const alsoAnotherWord = list.some(
				(reading) => reading.lemma !== lemma && entries.has(reading.lemma),
			)
			const isItsOwnWord = spelling !== lemma && asked.has(spelling)
			const certain =
				names.size === 1 &&
				!names.has(null) &&
				!alsoAnotherWord &&
				!isItsOwnWord
			const { form } = own[0]
			forms[lemma] ??= {}
			forms[lemma][spelling] = certain
				? pluralOnly.has(lemma)
					? form.replace(/\bpl\b/, "sg")
					: form
				: ""
		}
	return forms
}
