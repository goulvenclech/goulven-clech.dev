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
	pictures: [],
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

/** The same deck, with a coffee to find on a map. */
const mapped = {
	...sources,
	notes: [
		{ ...sources.notes[0]!, cards: ["find", "cloze"] as const },
		sources.notes[1]!,
	],
	map: {
		name: "finland",
		question: "Missä {nom} on?",
		towns: { kahvi: [25, 60] },
	},
}
const QUESTION = "Missä kahvi on?"
const photo = {
	note: "kahvi",
	file: "0a1b2c3d.webp",
	ratio: 1.5,
	alt: "A cup on a table",
	credit: "Someone, CC BY 4.0",
}
/** The same deck, with a coffee known by its photo alone. */
const pictured = {
	...sources,
	notes: [
		{
			...sources.notes[0]!,
			cards: ["write"] as const,
			sentences: sources.notes[0]!.sentences.slice(0, 1),
		},
		sources.notes[1]!,
	],
	pictures: [photo],
}
const mappedManifest = {
	...manifest,
	clips: { ...manifest.clips, [QUESTION]: "0000000000000004.m4a" },
}

describe("a compiled deck", () => {
	it("lists its notes in the order of introduction", () => {
		expect(deck.notes.map(({ id, rank }) => [id, rank])).toEqual([
			["saisinko-laskun", 1],
			["kahvi", 2],
		])
	})

	it("gives a note its three cards, or those it names", () => {
		const [kahvi, laskun] = sources.notes
		const notes = [{ ...kahvi, cards: ["listen", "cloze"] as const }, laskun]
		const { notes: opened } = open(
			compileDeck("fi", parseDeckSources({ ...sources, notes }), manifest),
		)
		expect(opened.map(({ types }) => types)).toEqual([
			["listen", "write", "cloze"],
			["listen", "cloze"],
		])
	})

	it("asks aloud where a place is, once it has shown it", () => {
		const opened = open(compileDeck("fi", mapped, mappedManifest))
		expect(opened.exercises("kahvi", "find")).toEqual([
			{
				type: "find",
				noteId: "kahvi",
				variant: "entry",
				tier: 1,
				map: "finland",
				answer: "kahvi",
				fi: QUESTION,
				audio: "/audio/fi/0000000000000004.m4a",
				example: {
					fi: "Juon kahvia.",
					en: "I drink coffee.",
				},
			},
		])
		expect([...opened.places]).toEqual([
			["kahvi", { name: "kahvi", kind: "town" }],
		])
		const [laskun, kahvi] = opened.notes
		expect(kahvi!.introduced).toEqual(["find"])
		expect(laskun!.introduced).toEqual(["listen"])
		expect(opened.exercises("saisinko-laskun", "find")).toEqual([])
	})

	it("asks for a note by its photo, on the card that first shows it", () => {
		const opened = open(compileDeck("fi", pictured, manifest))
		const kahvi = opened.notes.find(({ id }) => id === "kahvi")!
		expect(kahvi.types).toEqual(["write"])
		expect(kahvi.introduced).toEqual(["write"])
		expect(opened.exercises("kahvi", "write")).toMatchObject([
			{
				answer: "kahvi",
				picture: {
					src: "/pictures/fi/0a1b2c3d.webp",
					ratio: 1.5,
					alt: "A cup on a table",
					credit: "Someone, CC BY 4.0",
				},
				example: { fi: "Juon kahvia.", en: "I drink coffee." },
			},
		])
	})

	it("shows a photo with a word met by ear, and keeps its other cards", () => {
		const opened = open(
			compileDeck("fi", { ...sources, pictures: [photo] }, manifest),
		)
		const pictures = (type: "listen" | "write" | "cloze") =>
			opened.exercises("kahvi", type).map((exercise) => "picture" in exercise)
		expect(pictures("listen")).toEqual([true, false])
		expect(pictures("write")).toEqual([true])
		expect(pictures("cloze").includes(true)).toBe(false)
		expect(opened.exercises("saisinko-laskun", "write")[0]).not.toHaveProperty(
			"picture",
		)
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

describe("the words around a blank", () => {
	const word = (fi: string, sentence: object) => ({
		id: fi.toLowerCase(),
		kind: "word",
		fi,
		en: `the ${fi}`,
		sentences: [
			{ id: "s1", form: "inv", ...sentence },
			{ id: "s2", fi: `{${fi}}!`, en: `${fi}!`, form: "inv" },
		],
	})
	/** The words read in one sentence of `nyt`, beside notes for the others. */
	function read(
		sentence: { fi: string; en: string },
		tokens: Record<string, string[]>,
		taught: string[],
	) {
		const others = ["nyt", ...taught]
		const { notes } = compileDeck(
			"fi",
			{
				...sources,
				notes: [
					word("nyt", sentence),
					...taught.map((id) =>
						word(id, { fi: `Se on {${id}}.`, en: `It is ${id}.` }),
					),
				],
				order: others.map((fi) => fi.toLowerCase()),
				patterns: [],
				nouns: [],
			},
			{
				voice: "test",
				clips: Object.fromEntries(others.map((id) => [id, "0.m4a"])),
			},
			Object.fromEntries(
				Object.entries(tokens).map(([text, voikko]) => [
					text,
					{ voikko, omorfi: [] },
				]),
			),
		)
		return notes[0].sentences[0].words
	}

	it("are each read as the note that teaches them, and their form", () => {
		expect(
			read(
				{ fi: "Juon {nyt} kahvia, kiitos.", en: "I drink coffee now, thanks." },
				{
					Juon: ["juoda|prs sg1"],
					kahvia: ["kahvi|sg par"],
					kiitos: ["kiitos|inv"],
				},
				["juoda", "kahvi", "kiitos"],
			),
		).toEqual([
			{ note: "juoda", forms: ["prs sg1"] },
			null,
			{ note: "kahvi", forms: ["par sg"] },
			{ note: "kiitos" },
		])
	})

	it.each([
		["no note teaches it", ["kahvi|sg par"], []],
		["no analyser reads it", [], ["kahvi"]],
		[
			"it may be two words of the deck",
			["kahvi|sg par", "kahvio|sg par"],
			["kahvi", "kahvio"],
		],
		["its form has no name", ["kahvi|sg par poss"], ["kahvi"]],
	])("stay given when %s", (_, kahvia, taught) => {
		const sentence = { fi: "{Nyt} kahvia.", en: "Coffee now." }
		expect(read(sentence, { kahvia }, taught)).toEqual([null, null])
	})

	it("stay given when a verb is spelled like another entry", () => {
		// `voi` is butter, and what `voida` gives.
		const readings = { voi: ["voi|sg nom", "voida|prs sg3"] }
		const sentence = { fi: "Se voi {nyt}.", en: "It can now." }
		expect(read(sentence, readings, ["voi", "voida"])[1]).toBeNull()
	})

	it("are asked for outright when they are names the English gives", () => {
		// `Anna` is also what `antaa` gives.
		const readings = { Anna: ["antaa|imp sg2"] }
		expect(
			read({ fi: "Anna on {nyt}.", en: "Anna is now." }, readings, ["antaa"]),
		).toEqual([{}, null, null])
		expect(
			read({ fi: "Anna se {nyt}!", en: "Give it now!" }, readings, ["antaa"]),
		).toEqual([{ note: "antaa", forms: ["imp sg2"] }, null, null])
	})

	it("go by their note when they are names that have one", () => {
		const sentence = { fi: "Oulu on {nyt}.", en: "Oulu is now." }
		const readings = { Oulu: ["Oulu|sg nom"] }
		expect(read(sentence, readings, ["Oulu"])).toEqual([
			{ note: "oulu" },
			null,
			null,
		])
	})
})

describe("compileDeck", () => {
	it("names every note without a clip", () => {
		const build = () => compileDeck("fi", sources, { voice: "test", clips: {} })
		expect(build).toThrow("Saisinko laskun?")
		expect(build).toThrow("kahvi")
	})

	it("names a map card whose question has no clip", () => {
		expect(() => compileDeck("fi", mapped, manifest)).toThrow(QUESTION)
	})
})

describe("clipTexts", () => {
	it("lists entries and sentences without their marks", () => {
		expect(clipTexts(sources)).toEqual({
			entries: ["kahvi", "Saisinko laskun?"],
			sentences: [
				"Juon kahvia.",
				"Kahvi on kuumaa.",
				"Saisinko laskun, kiitos?",
				"Anteeksi, saisinko laskun?",
			],
		})
		expect(clipTexts(parseDeckSources(mapped)).entries).toContain(QUESTION)
		// No card plays the sentence of a note asked by its photo alone.
		expect(clipTexts(parseDeckSources(pictured)).sentences).not.toContain(
			"Juon kahvia.",
		)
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
		["no sentence", withKahvi({ sentences: [] }), '"sentences"'],
		[
			"a single sentence, for a card that asks for it",
			withKahvi({ sentences: [kahvi.sentences[0]] }),
			"kahvi asks for its sentences, and has only one",
		],
		["a decomposed ä", withKahvi({ fi: "ta\u0308ma\u0308" }), '"fi"'],
		["a no-break space", withKahvi({ en: "hot\u00a0coffee" }), '"en"'],
		["a curly apostrophe", withKahvi({ en: "a cup o\u2019 tea" }), '"en"'],
		["braces outside a pattern", withKahvi({ en: "{coffee}" }), '"en"'],
		["a trailing space", withKahvi({ fi: "kahvi " }), '"fi"'],
		[
			"a note first met on a gap",
			withKahvi({ cards: ["cloze", "write"] }),
			'"cards"',
		],
		[
			"a note first met on a photo it does not have",
			{ ...pictured, pictures: [] },
			"kahvi is first met on a write card, and has no picture",
		],
		[
			"a photo of nothing the pack teaches",
			{ ...pictured, pictures: [photo, { ...photo, note: "tee" }] },
			"a picture shows tee, which does not exist",
		],
		[
			"two photos of one note",
			{ ...pictured, pictures: [photo, photo] },
			"kahvi has two pictures",
		],
		[
			"a photo whose file name could give the answer",
			{ ...pictured, pictures: [{ ...photo, file: "kahvi.webp" }] },
			'"file"',
		],
		[
			"a place the map does not have",
			{ ...mapped, map: { ...mapped.map, towns: {} } },
			"kahvi is to find, and the map has no such place",
		],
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
