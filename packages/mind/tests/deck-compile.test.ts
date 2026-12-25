import { describe, expect, it, vi } from "vitest"
import type { AudioManifest } from "$src/deck/audioManifest"
import { clipTexts, compileDeck, parseDeckSources } from "$src/deck/compile"
import { openDeck, type CompiledDeck } from "$src/deck/compiled"
import type { DeckSources } from "$src/deck/schema"

const sources = {
	title: "Finnish",
	notes: [
		{
			id: "kahvi",
			kind: "word",
			fi: "kahvi",
			en: "coffee",
			sentences: [
				{
					id: "s1",
					fi: "Juon {kahvia}.",
					en: "I drink coffee.",
					form: "sg par",
				},
				{
					id: "s2",
					fi: "{Kahvi} on kuumaa.",
					en: "The coffee is hot.",
					form: "sg nom",
				},
			],
		},
		{
			id: "saisinko-laskun",
			kind: "expression",
			fi: "Saisinko laskun?",
			en: "Could I have the bill?",
			sentences: [
				{
					id: "s1",
					fi: "{Saisinko} laskun, kiitos?",
					en: "Could I have the bill, please?",
					lemma: "saada",
					form: "cnd sg1 ko",
				},
				{
					id: "s2",
					fi: "Anteeksi, saisinko {laskun}?",
					en: "Excuse me, could I have the bill?",
					lemma: "lasku",
					form: "sg gen",
				},
			],
		},
	],
	order: ["saisinko-laskun", "kahvi"],
	patterns: [
		{
			id: "en-juo",
			tier: 3,
			fi: "En juo {par}.",
			en: "I don't drink {bare}.",
			accepts: ["drink"],
		},
		{
			id: "saisinko",
			tier: 2,
			fi: "Saisinko {gen}, kiitos?",
			en: "Could I have {indef}, please?",
			accepts: ["order"],
			expression: {
				note: "saisinko-laskun",
				blank: "Saisinko",
				lemma: "saada",
				form: "cnd sg1 ko",
			},
		},
	],
	nouns: [
		{
			note: "kahvi",
			classes: ["drink", "order"],
			fi: { par: "kahvia", gen: "kahvin" },
			en: { bare: "coffee", indef: "a coffee" },
		},
	],
} satisfies DeckSources

const manifest: AudioManifest = {
	voice: "test",
	clips: {
		kahvi: "0000000000000001.m4a",
		"Saisinko laskun?": "0000000000000002.m4a",
		"Juon kahvia.": "0000000000000003.m4a",
	},
}

/** The deck as the browser gets it, after a trip through JSON. */
const open = (compiled: CompiledDeck) =>
	openDeck(JSON.parse(JSON.stringify(compiled)) as CompiledDeck)

const deck = open(compileDeck("fi", sources, manifest))

describe("a compiled deck", () => {
	it("lists its notes in the order of introduction", () => {
		expect(deck.notes.map(({ id, rank }) => [id, rank])).toEqual([
			["saisinko-laskun", 1],
			["kahvi", 2],
		])
	})

	it("carries the title of its lesson button", () => {
		expect(deck.title).toBe("Finnish")
	})

	it("plays the entry alone first, then its sentences that have a clip", () => {
		expect(deck.exercises("kahvi", "listen")).toEqual([
			{
				type: "listen",
				noteId: "kahvi",
				variant: "entry",
				tier: 1,
				audio: "/audio/fi/0000000000000001.m4a",
				fi: "kahvi",
				en: "coffee",
				example: {
					fi: "Juon kahvia.",
					en: "I drink coffee.",
					audio: "/audio/fi/0000000000000003.m4a",
				},
			},
			{
				type: "listen",
				noteId: "kahvi",
				variant: "s1",
				tier: 3,
				audio: "/audio/fi/0000000000000003.m4a",
				fi: "Juon kahvia.",
				en: "I drink coffee.",
				word: { fi: "kahvi", en: "coffee" },
			},
		])
	})

	it("asks for the entry to write", () => {
		expect(deck.exercises("kahvi", "write")).toMatchObject([
			{ type: "write", en: "coffee", answer: "kahvi" },
		])
	})

	it("tells how to word an answer only on the cards one writes", () => {
		const [kahvi, laskun] = sources.notes
		const [sentence, ...others] = kahvi.sentences
		const cued = {
			...kahvi,
			cue: "one word",
			sentences: [{ ...sentence, cue: "in the partitive" }, ...others],
		}
		const { notes, exercises } = open(
			compileDeck("fi", { ...sources, notes: [cued, laskun] }, manifest),
		)
		expect(exercises("kahvi", "write")[0]).toHaveProperty("cue", "one word")
		const [first, second] = exercises("kahvi", "cloze")
		expect(first).toHaveProperty("cue", "in the partitive")
		expect(second).not.toHaveProperty("cue")
		expect(exercises("kahvi", "listen")).toEqual(
			deck.exercises("kahvi", "listen"),
		)
		expect(notes).toEqual(deck.notes)
	})

	it("blanks fixed sentences first, then generated ones by tier", () => {
		const clozes = deck.exercises("kahvi", "cloze")
		expect(clozes.map(({ variant, tier }) => [variant, tier])).toEqual([
			["s1", 1],
			["s2", 1],
			["saisinko", 2],
			["en-juo", 3],
		])
		expect(clozes[3]).toEqual({
			type: "cloze",
			noteId: "kahvi",
			variant: "en-juo",
			tier: 3,
			before: "En juo ",
			answer: "kahvia",
			after: ".",
			hint: "kahvi",
			en: "I don\u2019t drink coffee.",
		})
	})

	it("gives no hint when the blank is the dictionary form", () => {
		const [inflected, plain] = deck.exercises("kahvi", "cloze")
		expect(inflected).toHaveProperty("hint", "kahvi")
		expect(plain).not.toHaveProperty("hint")
	})

	it("varies an expression with the nouns of its pattern", () => {
		expect(deck.exercises("saisinko-laskun", "cloze").at(-1)).toMatchObject({
			variant: "saisinko.kahvi",
			before: "",
			answer: "Saisinko",
			after: " kahvin, kiitos?",
			hint: "saada",
			en: "Could I have a coffee, please?",
		})
	})

	it("leaves a sentence without a clip silent", () => {
		expect(deck.exercises("kahvi", "cloze")[1]).not.toHaveProperty("audio")
	})

	it("has nothing for a note it does not know", () => {
		expect(deck.exercises("tee", "write")).toEqual([])
	})

	it("opens without loading Zod", async () => {
		vi.resetModules()
		vi.doMock("zod", () => {
			throw new Error("Zod reached the browser")
		})
		await expect(import("$src/deck/compiled")).resolves.toHaveProperty(
			"openDeck",
		)
		vi.doUnmock("zod")
	})
})

describe("a sentence to write whole", () => {
	const thanks = {
		id: "kiitos",
		kind: "word",
		fi: "kiitos",
		en: "thanks",
		sentences: [
			{ id: "s1", fi: "{Kiitos}!", en: "Thanks!", form: "inv" },
			{ id: "s2", fi: "Ei, {kiitos}.", en: "No, thanks.", form: "inv" },
		],
	} satisfies DeckSources["notes"][number]
	/** With `kiitos` asked, « Saisinko laskun, kiitos? » holds no other word. */
	const withThanks = {
		...sources,
		notes: [...sources.notes, thanks],
		order: [...sources.order, "kiitos"],
	}
	const clips = {
		voice: "test",
		clips: { ...manifest.clips, kiitos: "0000000000000004.m4a" },
	}
	const reading = (...voikko: string[]) => ({ voikko, omorfi: [] })
	const tokens = {
		Saisinko: reading("saada|cnd sg1 ko"),
		laskun: reading("lasku|gen sg", "laskea|prs sg1"),
		kiitos: reading("kiitos|inv"),
	}
	const sentencesOf = (note: string, readings = tokens) =>
		open(compileDeck("fi", withThanks, clips, readings))
			.exercises(note, "cloze")
			.filter(({ variant }) => /^(words|whole)\./.test(variant))

	it("is asked once every word in it is asked somewhere in the deck", () => {
		expect(sentencesOf("saisinko-laskun")).toEqual([
			{
				type: "cloze",
				noteId: "saisinko-laskun",
				variant: "words.s1",
				tier: 3,
				before: "",
				answer: "Saisinko laskun, kiitos?",
				after: "",
				en: "Could I have the bill, please?",
				whole: {
					gap: "s1",
					word: "Saisinko",
					given: ["saada", "lasku", "kiitos"],
				},
			},
			{
				type: "cloze",
				noteId: "saisinko-laskun",
				variant: "whole.s1",
				tier: 4,
				before: "",
				answer: "Saisinko laskun, kiitos?",
				after: "",
				en: "Could I have the bill, please?",
				whole: { gap: "s1", word: "Saisinko" },
			},
		])
	})

	it("is not asked while it holds a word no card asks for", () => {
		// « Anteeksi, saisinko laskun? » and « Juon kahvia. »
		const variants = (note: string) =>
			sentencesOf(note).map(({ variant }) => variant)
		expect(variants("saisinko-laskun")).not.toContain("whole.s2")
		expect(variants("kahvi")).toEqual([])
		expect(
			deck.exercises("saisinko-laskun", "cloze").map(({ variant }) => variant),
		).toEqual(["s1", "s2", "saisinko.kahvi"])
	})

	it("is not asked when its gap already is the sentence", () => {
		expect(sentencesOf("kiitos")).toEqual([])
	})

	it.each([
		["has no reading", { ...tokens, laskun: reading() }],
		[
			"may be two words of the deck",
			{ ...tokens, laskun: reading("lasku|gen sg", "kahvi|gen sg") },
		],
	])("is not asked from its words when one of them %s", (_, readings) => {
		expect(
			sentencesOf("saisinko-laskun", readings).map(({ variant }) => variant),
		).toEqual(["whole.s1"])
	})

	it("keeps the analysers' reading of a word that the deck files two ways", () => {
		const bill = {
			id: "lasku",
			kind: "word",
			fi: "lasku",
			en: "bill",
			sentences: [
				{
					id: "s1",
					fi: "{Laskun}!",
					en: "I count!",
					form: "prs sg1",
					lemma: "laskea",
				},
				{
					id: "s2",
					fi: "Ei {laskun}.",
					en: "Not of the bill.",
					form: "sg gen",
				},
			],
		} satisfies DeckSources["notes"][number]
		const twoWays = {
			...withThanks,
			notes: [...withThanks.notes, bill],
			order: [...withThanks.order, "lasku"],
		}
		const withBill = {
			voice: "test",
			clips: { ...clips.clips, lasku: "0000000000000005.m4a" },
		}
		const readings = { ...tokens, laskun: reading("laskea|prs sg1") }
		const [fromWords] = open(compileDeck("fi", twoWays, withBill, readings))
			.exercises("saisinko-laskun", "cloze")
			.filter(({ variant }) => variant === "words.s1")
		expect(fromWords).toHaveProperty("whole.given", [
			"saada",
			"laskea",
			"kiitos",
		])
	})

	it("reads no name in a word written without a capital", () => {
		// As `pellolla` is of `pelto`, and of a town called Pello.
		const town = {
			...tokens,
			laskun: reading("lasku|gen sg", "Lasku|gen sg", "Laski|gen sg"),
		}
		expect(sentencesOf("saisinko-laskun", town)[0]).toHaveProperty(
			"whole.given",
			["saada", "lasku", "kiitos"],
		)
	})
})

describe("compileDeck", () => {
	it("names every note without a clip", () => {
		const build = () => compileDeck("fi", sources, { voice: "test", clips: {} })
		expect(build).toThrow("Saisinko laskun?")
		expect(build).toThrow("kahvi")
	})
})

describe("clipTexts", () => {
	it("lists entries and sentences without their marks", () => {
		expect(clipTexts(sources.notes)).toEqual({
			entries: ["kahvi", "Saisinko laskun?"],
			sentences: [
				"Juon kahvia.",
				"Kahvi on kuumaa.",
				"Saisinko laskun, kiitos?",
				"Anteeksi, saisinko laskun?",
			],
		})
	})
})

describe("parseDeckSources", () => {
	const [kahvi, laskun] = sources.notes
	const withKahvi = (change: object) => ({
		...sources,
		notes: [{ ...kahvi, ...change }, laskun],
	})
	const withSentence = (change: object) =>
		withKahvi({
			sentences: [{ ...kahvi.sentences[0], ...change }, kahvi.sentences[1]],
		})
	const [enJuo, saisinko] = sources.patterns
	const [coffee] = sources.nouns
	const withSaisinko = (change: object) => ({
		...sources,
		patterns: [enJuo, { ...saisinko, ...change }],
	})

	it.each([
		[
			"a single sentence",
			withKahvi({ sentences: [kahvi.sentences[0]] }),
			'"sentences"',
		],
		["a decomposed ä", withKahvi({ fi: "ta\u0308ma\u0308" }), '"fi"'],
		["a no-break space", withKahvi({ en: "hot\u00a0coffee" }), '"en"'],
		["a curly apostrophe", withKahvi({ en: "a cup o\u2019 tea" }), '"en"'],
		["braces outside a pattern", withKahvi({ en: "{coffee}" }), '"en"'],
		["a trailing space", withKahvi({ fi: "kahvi " }), '"fi"'],
		["a cue in parentheses", withKahvi({ cue: "(one word)" }), '"cue"'],
		["a cue with a capital", withSentence({ cue: "One word" }), '"cue"'],
		[
			"a word note of two words",
			withKahvi({ fi: "kuuma kahvi" }),
			"kahvi is not a single word",
		],
		[
			"an expression note of one word",
			{
				...sources,
				notes: [kahvi, { ...laskun, fi: "Saisinko" }],
			},
			"saisinko-laskun is not an expression",
		],
		[
			"a sentence without a blank",
			withSentence({ fi: "Juon kahvia." }),
			'"fi"',
		],
		["a blank of two words", withSentence({ fi: "{Juon kahvia}." }), '"fi"'],
		[
			"a reused sentence id",
			withSentence({ id: "s2" }),
			"kahvi has two sentences s2",
		],
		[
			"a repeated sentence",
			withSentence({ fi: "{Kahvi} on kuumaa." }),
			'"Kahvi on kuumaa." appears twice',
		],
		[
			"the same entry",
			{
				...withKahvi({
					fi: "Saisinko laskun?",
					kind: "expression",
					sentences: kahvi.sentences.map((one) => ({ ...one, lemma: "kahvi" })),
				}),
				nouns: [],
			},
			'two notes teach "Saisinko laskun?"',
		],
		[
			"the same English prompt",
			withKahvi({ en: "Could I have the bill?" }),
			'two notes ask for "Could I have the bill?"',
		],
		[
			"the same English prompt with the same cue",
			{
				...sources,
				notes: sources.notes.map((note) => ({
					...note,
					en: "the bill",
					cue: "one word",
				})),
			},
			'two notes ask for "the bill [one word]"',
		],
		[
			"two notes with one id",
			{ ...sources, notes: [...sources.notes, { ...kahvi, fi: "tee" }] },
			"two notes are called kahvi",
		],
		[
			"another answer that no note teaches",
			{
				...sources,
				notes: [{ ...kahvi, also: ["tee"] }, ...sources.notes.slice(1)],
			},
			'kahvi also takes "tee", which no other note teaches',
		],
		[
			"a note ranked twice",
			{ ...sources, order: [...sources.order, "kahvi"] },
			"kahvi is ranked twice",
		],
		[
			"an unranked note",
			{ ...sources, order: ["kahvi"] },
			"saisinko-laskun has no rank",
		],
		[
			"a rank without a note",
			{ ...sources, order: [...sources.order, "tee"] },
			"tee is ranked but does not exist",
		],
		[
			"an expression without a lemma",
			{
				...sources,
				notes: [
					kahvi,
					{
						...laskun,
						sentences: laskun.sentences.map(({ id, fi, en, form }) => ({
							id,
							fi,
							en,
							form,
						})),
					},
				],
			},
			"saisinko-laskun s1 has no lemma",
		],
		[
			"two patterns with one id",
			withSaisinko({ id: enJuo.id }),
			"two patterns are called en-juo",
		],
		[
			"two noun entries for one note",
			{ ...sources, nouns: [coffee, coffee] },
			"kahvi has two noun entries",
		],
		[
			"a noun on an expression",
			{ ...sources, nouns: [{ ...coffee, note: "saisinko-laskun" }] },
			"noun saisinko-laskun is not a word note",
		],
		[
			"a pattern from a word note",
			withSaisinko({ expression: { ...saisinko.expression, note: "kahvi" } }),
			"pattern saisinko comes from no known expression",
		],
		[
			"a pattern that blanks a word after its hole",
			withSaisinko({ fi: "Kiitos, {gen} Saisinko?" }),
			'pattern saisinko must hold "Saisinko" once before its hole',
		],
		[
			"a pattern with the word it blanks twice",
			withSaisinko({ fi: "Saisinko siis, Saisinko {gen}, kiitos?" }),
			'pattern saisinko must hold "Saisinko" once before its hole',
		],
		[
			"a noun without the English a pattern needs",
			{ ...sources, nouns: [{ ...coffee, en: { bare: "coffee" } }] },
			'noun kahvi needs gen and "indef" for saisinko',
		],
		[
			"a noun without the form a pattern needs",
			{ ...sources, nouns: [{ ...coffee, fi: { par: "kahvia" } }] },
			'noun kahvi needs gen and "indef" for saisinko',
		],
		[
			"a noun that no note teaches",
			{ ...sources, nouns: [{ ...coffee, note: "tee" }] },
			"noun tee is not a word note",
		],
		[
			"a place that does not say inner or outer",
			{ ...sources, nouns: [{ ...coffee, classes: ["place"] }] },
			"noun kahvi must say inner or outer",
		],
		[
			"a noun that says inner without being a place",
			{ ...sources, nouns: [{ ...coffee, place: "inner" }] },
			"noun kahvi must say inner or outer",
		],
		[
			"a pattern whose hole opens the sentence",
			{
				...sources,
				patterns: [{ ...enJuo, fi: "{par} en juo." }],
			},
			'"patterns"',
		],
	])("refuses %s", (_case, broken, message) => {
		expect(() => parseDeckSources(sources)).not.toThrow()
		expect(() => parseDeckSources(broken)).toThrow(message)
	})

	it("accepts the same English prompt with another cue", () => {
		const notes = [
			{ ...kahvi, en: "the bill", cue: "one word" },
			{ ...laskun, en: "the bill", cue: "two words" },
		]
		expect(() => parseDeckSources({ ...sources, notes })).not.toThrow()
	})
})
