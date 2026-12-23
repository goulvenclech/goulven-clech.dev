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

	it("plays the entry and shows a sentence to listen", () => {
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

	it.each([
		["a single sentence", withKahvi({ sentences: [kahvi.sentences[0]] })],
		["a decomposed ä", withKahvi({ fi: "ta\u0308ma\u0308" })],
		["a no-break space", withKahvi({ en: "hot\u00a0coffee" })],
		["a curly apostrophe", withKahvi({ en: "a cup o\u2019 tea" })],
		["braces outside a pattern", withKahvi({ en: "{coffee}" })],
		["a trailing space", withKahvi({ fi: "kahvi " })],
		["a cue in parentheses", withKahvi({ cue: "(one word)" })],
		["a cue with a capital", withSentence({ cue: "One word" })],
		["a word note of two words", withKahvi({ fi: "kuuma kahvi" })],
		["a sentence without a blank", withSentence({ fi: "Juon kahvia." })],
		["a blank of two words", withSentence({ fi: "{Juon kahvia}." })],
		["a reused sentence id", withSentence({ id: "s2" })],
		["a repeated sentence", withSentence({ fi: "{Kahvi} on kuumaa." })],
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
		],
		["the same English prompt", withKahvi({ en: "Could I have the bill?" })],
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
		],
		["an unranked note", { ...sources, order: ["kahvi"] }],
		["a rank without a note", { ...sources, order: [...sources.order, "tee"] }],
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
		],
		[
			"a noun without the form a pattern needs",
			{ ...sources, nouns: [{ ...sources.nouns[0], fi: { par: "kahvia" } }] },
		],
		[
			"a noun that no note teaches",
			{ ...sources, nouns: [{ ...sources.nouns[0], note: "tee" }] },
		],
		[
			"a place that does not say inner or outer",
			{ ...sources, nouns: [{ ...sources.nouns[0], classes: ["place"] }] },
		],
		[
			"a pattern whose hole opens the sentence",
			{
				...sources,
				patterns: [{ ...sources.patterns[0], fi: "{par} en juo." }],
			},
		],
	])("refuses %s", (_case, broken) => {
		expect(() => parseDeckSources(sources)).not.toThrow()
		expect(() => parseDeckSources(broken)).toThrow()
	})

	it("accepts the same English prompt with another cue", () => {
		const notes = [
			{ ...kahvi, en: "the bill", cue: "one word" },
			{ ...laskun, en: "the bill", cue: "two words" },
		]
		expect(() => parseDeckSources({ ...sources, notes })).not.toThrow()
	})
})
