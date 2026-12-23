import { createHash } from "node:crypto"

/**
 * One notation for the readings of every source, so that a form declared in
 * the deck can be looked up in any of them. A form is a set of marks:
 *
 * - nominals: `sg` or `pl`, then a case (`nom gen par acc ess tra ine ela ill
 *   ade abl all abe ins com`), with `cmp` or `sup` when compared;
 * - verbs: `prs`, `pst`, `cnd` or `imp` with a person (`sg1` … `pl3`) or
 *   `pass`; `neg` for the form that follows `en`, `et`, `ei`; `inf`, or `ma`
 *   and `e` with a case; `nut sg` and `nut pl` (`ollut`, `olleet`), `tu`
 *   (`oltu`), `va` and `tava`;
 * - endings: `ko`, `kin`, `kaan`, and `poss1sg` … `poss3`;
 * - `inv` for a word that does not inflect.
 */
export interface Reading {
	lemma: string
	form: string
}

export function readingKey({ lemma, form }: Reading): string {
	return `${lemma}|${form.split(" ").sort().join(" ")}`
}

const reading = (lemma: string, ...marks: (string | undefined)[]): string =>
	readingKey({ lemma, form: marks.filter(Boolean).join(" ") || "inv" })

export type VoikkoAnalysis = Partial<Record<string, string>>

const VOIKKO_CASES: Record<string, string> = {
	nimento: "nom",
	omanto: "gen",
	osanto: "par",
	kohdanto: "acc",
	olento: "ess",
	tulento: "tra",
	sisaolento: "ine",
	sisaeronto: "ela",
	sisatulento: "ill",
	ulkoolento: "ade",
	ulkoeronto: "abl",
	ulkotulento: "all",
	vajanto: "abe",
	keinonto: "ins",
	seuranto: "com",
}
const VOIKKO_NUMBERS: Record<string, string> = { singular: "sg", plural: "pl" }
const VOIKKO_MOODS: Record<string, string> = {
	conditional: "cnd",
	imperative: "imp",
	potential: "pot",
}
const VOIKKO_PARTICIPLES: Record<string, string> = {
	past_active: "nut",
	past_passive: "tu",
	present_active: "va",
	present_passive: "tava",
}

export function readVoikko(token: string, analysis: VoikkoAnalysis): string[] {
	const lemma = analysis.BASEFORM
	if (!lemma) return []
	const number = VOIKKO_NUMBERS[analysis.NUMBER ?? ""]
	const nominalCase = VOIKKO_CASES[analysis.SIJAMUOTO ?? ""]
	const possessive = analysis.POSSESSIVE?.replace(
		/^([12])([sp])$/,
		(_, person, side) => `${person}${side === "s" ? "sg" : "pl"}`,
	)
	const endings = [
		possessive && `poss${possessive}`,
		analysis.KYSYMYSLIITE && "ko",
		analysis.FOCUS,
	]

	if (analysis.MOOD) return readVoikkoVerb(lemma, analysis, endings)
	// Adverbs in -sti are filed under their adjective.
	if (analysis.SIJAMUOTO === "kerrontosti") {
		return [reading(token.toLowerCase(), ...endings)]
	}
	const comparison = { comparative: "cmp", superlative: "sup" }[
		analysis.COMPARISON ?? ""
	]
	const nominal = reading(lemma, number, nominalCase, comparison, ...endings)
	// `siskoni` is also "of my sister" and "my sisters", for every noun; Voikko
	// only names the first.
	if (possessive && number === "sg" && nominalCase === "nom") {
		return [
			nominal,
			reading(lemma, "sg", "gen", comparison, ...endings),
			reading(lemma, "pl", "nom", comparison, ...endings),
		]
	}
	const participle = VOIKKO_PARTICIPLES[analysis.PARTICIPLE ?? ""]
	const verb = /\((.+?)\)/.exec(analysis.WORDBASES ?? "")?.[1]
	if (!participle || !verb) return [nominal]
	return [
		nominal,
		reading(
			verb,
			...participleMarks(participle, number, nominalCase),
			...endings,
		),
	]
}

function readVoikkoVerb(
	lemma: string,
	analysis: VoikkoAnalysis,
	endings: (string | undefined)[],
): string[] {
	const { MOOD: mood = "", PERSON: person = "" } = analysis
	const nominalCase = VOIKKO_CASES[analysis.SIJAMUOTO ?? ""]
	if (mood === "A-infinitive") return [reading(lemma, "inf", ...endings)]
	if (mood === "MA-infinitive") {
		return [reading(lemma, "ma", nominalCase, ...endings)]
	}
	if (mood === "E-infinitive") {
		return [reading(lemma, "e", nominalCase, ...endings)]
	}

	const tense =
		VOIKKO_MOODS[mood] ??
		// The negative verb has persons but no tense.
		(analysis.TENSE && (analysis.TENSE === "past_imperfective" ? "pst" : "prs"))
	const who =
		person === "4"
			? "pass"
			: `${VOIKKO_NUMBERS[analysis.NUMBER ?? ""]}${person}`
	const finite = reading(lemma, tense, who, ...endings)
	// Voikko has no reading of its own for the form that follows `en`: it
	// marks the look-alike form as usable there.
	const negated = reading(
		lemma,
		"neg",
		tense === "cnd" ? "cnd" : undefined,
		person === "4" ? "pass" : undefined,
		...endings,
	)
	// `avaa` is also what one says to open a door, always: Voikko forgets it
	// when the word doubles as a third person.
	const ordered =
		mood === "indicative" && person !== "4"
			? [reading(lemma, "imp", "sg2", ...endings)]
			: []
	switch (analysis.NEGATIVE) {
		case "true":
			return [negated, ...ordered]
		case "both":
			return [finite, negated, ...ordered]
		default:
			return [finite]
	}
}

const OMORFI_TENSES: Record<string, string> = { PRESENT: "prs", PAST: "pst" }
const OMORFI_MOODS: Record<string, string> = {
	COND: "cnd",
	IMPV: "imp",
	POTN: "pot",
}

/**
 * `null` for a reading that proves nothing: a colloquial or archaic form, a
 * guessed compound (`saisinko` as `sai` + `sinko`), or a derived word filed
 * under the one it comes from (`juustosta` as a small `juusto`).
 */
export function readOmorfi(analysis: string): string | null {
	const tags = new Map<string, string[]>()
	for (const [, key, value] of analysis.matchAll(/([A-Z_]+)=([^[\]]+)/g)) {
		tags.set(key, [...(tags.get(key) ?? []), value])
	}
	const tag = (key: string): string | undefined => tags.get(key)?.[0]
	const lower = (key: string): string | undefined => tag(key)?.toLowerCase()

	const guessed = tag("BOUNDARY") === "COMPOUND"
	const blacklisted =
		tags.has("BLACKLIST") && tag("BLACKLIST") !== "TOOSHORTFORCOMPOUND"
	const lemma = tag("WORD_ID")
	if (!lemma || guessed || blacklisted) return null
	if (tags.has("STYLE") || tags.has("DRV")) return null

	const person = lower("PERS")
	const possessive = lower("POSS")?.replace(/^(sg|pl)(\d)$/, "$2$1")
	const endings = [possessive && `poss${possessive}`, lower("CLIT")]
	const number = lower("NUM") ?? (person?.startsWith("pl") ? "pl" : "sg")
	const nominalCase = lower("CASE")
	const passive = tag("VOICE") === "PSS"

	if (tag("PCP") && tag("UPOS") !== "ADJ") {
		const participle = {
			NUT: passive ? "tu" : "nut",
			VA: passive ? "tava" : "va",
		}[tag("PCP")!]
		if (!participle) return null
		return reading(
			lemma,
			...participleMarks(participle, number, nominalCase),
			...endings,
		)
	}
	if (tag("INF") === "A") return reading(lemma, "inf", ...endings)
	if (tag("INF")) {
		// `kävellen` is the only instructive in use, and Voikko names no case.
		const marks = [
			lower("INF"),
			nominalCase === "ins" ? undefined : nominalCase,
		]
		return reading(lemma, ...marks, ...endings)
	}
	const tense =
		OMORFI_MOODS[tag("MOOD") ?? ""] ?? OMORFI_TENSES[tag("TENSE") ?? ""]
	if (tag("NEG") === "CON") {
		if (tense === "pst") {
			return reading(
				lemma,
				...participleMarks(passive ? "tu" : "nut", number, "nom"),
			)
		}
		return reading(
			lemma,
			"neg",
			tense === "cnd" ? "cnd" : undefined,
			passive ? "pass" : undefined,
			...endings,
		)
	}
	if (tense || tag("SUBCAT") === "NEG") {
		if (person === "sg0") return null
		return reading(lemma, tense, person === "pe4" ? "pass" : person, ...endings)
	}
	if (nominalCase) {
		const comparison = ["CMP", "SUP"].find((degree) =>
			tags.get("CMP")?.includes(degree),
		)
		return reading(
			lemma,
			number,
			nominalCase,
			comparison?.toLowerCase(),
			...endings,
		)
	}
	return reading(lemma, ...endings)
}

/** `ollut` is `nut sg`; the case is only told when it is not the nominative. */
function participleMarks(
	participle: string,
	number: string | undefined,
	nominalCase: string | undefined,
): (string | undefined)[] {
	const isNominative = nominalCase === "nom"
	if (participle === "tu" && isNominative) return ["tu"]
	return [participle, number, isNominative ? undefined : nominalCase]
}

const WIKTIONARY_CASES: Record<string, string> = {
	nominative: "nom",
	genitive: "gen",
	partitive: "par",
	essive: "ess",
	translative: "tra",
	inessive: "ine",
	elative: "ela",
	illative: "ill",
	adessive: "ade",
	ablative: "abl",
	allative: "all",
}
const WIKTIONARY_PERSONS: Record<string, string> = {
	"first-person": "1",
	"second-person": "2",
	"third-person": "3",
}

/** The verb of `en aukea` or `en auennut`, whoever the subject is. */
function negatedForm(
	has: (tag: string) => boolean,
	number: "sg" | "pl" | undefined,
): string | null {
	if (!has("indicative") || has("passive")) return null
	if (has("present")) return "neg"
	return has("past") && number ? `nut ${number}` : null
}

/**
 * File a word's Wiktionary page is cached in. On a disk that ignores case,
 * `Suomi` and `suomi` would otherwise share one page.
 */
export function wiktionaryFile(lemma: string): string {
	const hash = createHash("sha256").update(lemma).digest("hex").slice(0, 8)
	return `${lemma}-${hash}.jsonl`
}

/** `null` for the cells of an inflection table that the deck never uses. */
export function readWiktionary(tags: readonly string[]): string | null {
	const has = (tag: string): boolean => tags.includes(tag)
	const find = (names: Record<string, string>): string | undefined =>
		names[tags.find((tag) => tag in names) ?? ""]
	const number = has("singular") ? "sg" : has("plural") ? "pl" : undefined
	const isSkipped = [
		"perfect",
		"pluperfect",
		"potential",
		"possessive",
		"accusative",
		"participle",
		"optative",
	].some(has)
	if (isSkipped) return null
	if (has("infinitive")) return has("infinitive-i") ? "inf" : null
	if (has("negative")) return negatedForm(has, number)

	const nominalCase = find(WIKTIONARY_CASES)
	const person = find(WIKTIONARY_PERSONS)
	// With a person, the cell is a possessive form: `kotinani`.
	if (nominalCase) return number && !person ? `${number} ${nominalCase}` : null

	const tense = has("conditional")
		? "cnd"
		: has("imperative")
			? "imp"
			: has("past")
				? "pst"
				: has("indicative") && has("present")
					? "prs"
					: undefined
	if (!tense) return null
	if (has("passive")) return `${tense} pass`
	return number && person ? `${tense} ${number}${person}` : null
}
