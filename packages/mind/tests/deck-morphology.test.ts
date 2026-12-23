import { describe, expect, it } from "vitest"
import {
	readOmorfi,
	readVoikko,
	readWiktionary,
	readingKey,
	wiktionaryFile,
} from "../scripts/deck/morphology"

const key = (lemma: string, form: string) => readingKey({ lemma, form })

describe("readVoikko", () => {
	it("reads a noun", () => {
		expect(
			readVoikko("kaupassa", {
				BASEFORM: "kauppa",
				CLASS: "nimisana",
				SIJAMUOTO: "sisaolento",
				NUMBER: "singular",
			}),
		).toEqual([key("kauppa", "sg ine")])
	})

	it("keeps the question ending of a verb", () => {
		expect(
			readVoikko("saisinko", {
				BASEFORM: "saada",
				MOOD: "conditional",
				TENSE: "present_simple",
				PERSON: "1",
				NUMBER: "singular",
				NEGATIVE: "false",
				KYSYMYSLIITE: "true",
			}),
		).toEqual([key("saada", "cnd sg1 ko")])
	})

	it("reads the form that follows en in its imperative look-alike", () => {
		expect(
			readVoikko("mene", {
				BASEFORM: "mennä",
				MOOD: "imperative",
				TENSE: "present_simple",
				PERSON: "2",
				NUMBER: "singular",
				NEGATIVE: "both",
			}),
		).toEqual([key("mennä", "imp sg2"), key("mennä", "neg")])
	})

	it("reads the imperative Voikko leaves out", () => {
		expect(
			readVoikko("avaa", {
				BASEFORM: "avata",
				MOOD: "indicative",
				TENSE: "present_simple",
				PERSON: "3",
				NUMBER: "singular",
				NEGATIVE: "both",
			}),
		).toEqual([
			key("avata", "prs sg3"),
			key("avata", "neg"),
			key("avata", "imp sg2"),
		])
	})

	it("reads the three forms that a possessive ending makes alike", () => {
		expect(
			readVoikko("siskoni", {
				BASEFORM: "sisko",
				SIJAMUOTO: "nimento",
				NUMBER: "singular",
				POSSESSIVE: "1s",
			}),
		).toEqual([
			key("sisko", "sg nom poss1sg"),
			key("sisko", "sg gen poss1sg"),
			key("sisko", "pl nom poss1sg"),
		])
	})

	it("ties a participle to its verb as well as to its adjective", () => {
		expect(
			readVoikko("väsynyt", {
				BASEFORM: "väsynyt",
				SIJAMUOTO: "nimento",
				NUMBER: "singular",
				PARTICIPLE: "past_active",
				WORDBASES: "+väsy(väsyä)+n+yt(+yt)",
			}),
		).toEqual([key("väsynyt", "sg nom"), key("väsyä", "nut sg")])
	})

	it("reads an adverb filed under its adjective", () => {
		expect(
			readVoikko("Nopeasti", {
				BASEFORM: "nopea",
				SIJAMUOTO: "kerrontosti",
			}),
		).toEqual([key("nopeasti", "inv")])
	})
})

describe("readOmorfi", () => {
	it.each([
		["[WORD_ID=kauppa][UPOS=NOUN][NUM=SG][CASE=INE]", "kauppa", "sg ine"],
		["[WORD_ID=minä][UPOS=PRON][PERS=SG1][CASE=ADE]", "minä", "sg ade"],
		["[WORD_ID=me][UPOS=PRON][PERS=PL1][CASE=ADE]", "me", "pl ade"],
		[
			"[WORD_ID=mennä][UPOS=VERB][VOICE=ACT][MOOD=INDV][TENSE=PRESENT][NEG=CON]",
			"mennä",
			"neg",
		],
		[
			"[WORD_ID=mennä][UPOS=VERB][VOICE=PSS][MOOD=INDV][TENSE=PRESENT][PERS=PE4]",
			"mennä",
			"prs pass",
		],
		[
			"[WORD_ID=mennä][UPOS=VERB][VOICE=ACT][INF=A][NUM=SG][CASE=LAT]",
			"mennä",
			"inf",
		],
		[
			"[WORD_ID=tehdä][UPOS=VERB][VOICE=ACT][INF=MA][NUM=SG][CASE=ILL]",
			"tehdä",
			"ma ill",
		],
		[
			"[WORD_ID=olla][UPOS=VERB][VOICE=ACT][MOOD=INDV][TENSE=PAST][NUM=PL][NEG=CON]",
			"olla",
			"nut pl",
		],
		[
			"[WORD_ID=nimi][UPOS=NOUN][NUM=SG][CASE=NOM][POSS=SG1]",
			"nimi",
			"sg nom poss1sg",
		],
		[
			"[WORD_ID=kävellä][UPOS=VERB][VOICE=ACT][INF=E][NUM=PL][CASE=INS]",
			"kävellä",
			"e",
		],
		["[WORD_ID=ei][UPOS=AUX][SUBCAT=NEG][VOICE=ACT][PERS=SG1]", "ei", "sg1"],
		["[WORD_ID=nyt][UPOS=ADV]", "nyt", "inv"],
		["[WORD_ID=koto][HOMONYM=2[UPOS=NOUN][NUM=SG][CASE=ESS]", "koto", "sg ess"],
	])("reads %s", (tags, lemma, form) => {
		expect(readOmorfi(tags)).toBe(key(lemma, form))
	})

	it.each([
		[
			"a colloquial form",
			"[WORD_ID=mä][UPOS=PRON][PERS=SG1][STYLE=DIALECTAL][NUM=SG][CASE=NOM]",
		],
		[
			"a guessed compound",
			"[WORD_ID=sai][UPOS=NOUN][NUM=SG][CASE=NOM][BOUNDARY=COMPOUND][WORD_ID=sinko][UPOS=NOUN][NUM=SG][CASE=NOM]",
		],
		[
			"a derived word",
			"[WORD_ID=juusto][UPOS=NOUN][DRV=NEN][NUM=SG][CASE=PAR]",
		],
	])("ignores %s", (_case, tags) => {
		expect(readOmorfi(tags)).toBeNull()
	})
})

describe("readWiktionary", () => {
	it.each([
		[["inessive", "singular"], "sg ine"],
		[["first-person", "indicative", "present", "singular"], "prs sg1"],
		[["indicative", "passive", "present"], "prs pass"],
		[["infinitive", "infinitive-i"], "inf"],
		[["first-person", "indicative", "negative", "present", "singular"], "neg"],
		[["indicative", "negative", "past", "plural", "third-person"], "nut pl"],
	])("reads the cell %j", (tags, form) => {
		expect(readWiktionary(tags)).toBe(form)
	})

	it.each([
		["possessive", ["essive", "first-person", "singular"]],
		["compound", ["indicative", "perfect", "second-person", "singular"]],
		["ambiguous", ["accusative", "genitive", "singular"]],
	])("skips a %s cell", (_case, tags) => {
		expect(readWiktionary(tags)).toBeNull()
	})
})

describe("wiktionaryFile", () => {
	it("keeps words apart on a disk that ignores case", () => {
		const files = ["Suomi", "suomi"].map(wiktionaryFile)
		expect(files[0].toLowerCase()).not.toBe(files[1].toLowerCase())
	})
})
