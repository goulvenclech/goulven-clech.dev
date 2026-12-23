import { describe, expect, it, vi } from "vitest"
import type { AudioManifest } from "$src/deck/audioManifest"
import { clipTexts, compileDeck, parseDeckSources } from "$src/deck/compile"
import { openDeck, type CompiledDeck } from "$src/deck/compiled"
import type { DeckSources } from "$src/deck/schema"

const sources = {
	notes: [
		{
			id: "kahvi",
			kind: "word",
			fi: "kahvi",
			fr: "le café",
			sentences: [
				{
					id: "s1",
					fi: "Juon {kahvia}.",
					fr: "Je bois du café.",
					form: "sg par",
				},
				{
					id: "s2",
					fi: "{Kahvi} on kuumaa.",
					fr: "Le café est chaud.",
					form: "sg nom",
				},
			],
		},
		{
			id: "saisinko-laskun",
			kind: "expression",
			fi: "Saisinko laskun?",
			fr: "Je pourrais avoir l'addition ?",
			sentences: [
				{
					id: "s1",
					fi: "{Saisinko} laskun, kiitos?",
					fr: "Je pourrais avoir l'addition, s'il vous plaît ?",
					lemma: "saada",
					form: "cnd sg1 ko",
				},
				{
					id: "s2",
					fi: "Anteeksi, saisinko {laskun}?",
					fr: "Excusez-moi, je pourrais avoir l'addition ?",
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
			fr: "Je ne bois pas {of}.",
			accepts: ["drink"],
		},
		{
			id: "saisinko",
			tier: 2,
			fi: "Saisinko {gen}, kiitos?",
			fr: "Je pourrais avoir {indef}, s'il vous plaît ?",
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
			fr: { of: "de café", indef: "un café" },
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

	it("plays the entry and shows a sentence to listen", () => {
		expect(deck.exercises("kahvi", "listen")).toEqual([
			{
				type: "listen",
				noteId: "kahvi",
				variant: "entry",
				tier: 1,
				audio: "/audio/fi/0000000000000001.m4a",
				fi: "kahvi",
				fr: "le café",
				example: {
					fi: "Juon kahvia.",
					fr: "Je bois du café.",
					audio: "/audio/fi/0000000000000003.m4a",
				},
			},
		])
	})

	it("asks for the entry to write", () => {
		expect(deck.exercises("kahvi", "write")).toMatchObject([
			{ type: "write", fr: "le café", answer: "kahvi" },
		])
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
			fr: "Je ne bois pas de café.",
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
			fr: "Je pourrais avoir un café, s\u2019il vous plaît\u00a0?",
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
		["a no-break space", withKahvi({ fr: "le\u00a0café" })],
		["a curly apostrophe", withKahvi({ fr: "l\u2019eau" })],
		["braces outside a pattern", withKahvi({ fr: "{le café}" })],
		["a trailing space", withKahvi({ fi: "kahvi " })],
		["a word note of two words", withKahvi({ fi: "kuuma kahvi" })],
		["a sentence without a blank", withSentence({ fi: "Juon kahvia." })],
		["a blank of two words", withSentence({ fi: "{Juon kahvia}." })],
		["a reused sentence id", withSentence({ id: "s2" })],
		["a repeated sentence", withSentence({ fi: "{Kahvi} on kuumaa." })],
		[
			"the same entry in another case",
			{
				...withKahvi({
					fi: "saisinko laskun",
					kind: "expression",
					sentences: kahvi.sentences.map((one) => ({ ...one, lemma: "kahvi" })),
				}),
				nouns: [],
			},
		],
		[
			"the same French prompt",
			withKahvi({ fr: "Je pourrais avoir l'addition" }),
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
						sentences: laskun.sentences.map(({ id, fi, fr, form }) => ({
							id,
							fi,
							fr,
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
})
