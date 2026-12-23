import type { CardType, Deck, DeckNote, Exercise } from "$src/deck/exercise"

/**
 * Stands in for the Finnish deck until it is merged. Enough notes for a full
 * lesson, with the shapes that test a layout: a long phrase, a bracketed
 * hint, a sentence with a long blank. None of its clips exist.
 */
interface FixtureNote {
	id: string
	kind?: DeckNote["kind"]
	fi: string
	en: string
	sentence: { before: string; answer: string; after: string; en: string }
	hint?: string
}

const sentence = (
	before: string,
	answer: string,
	after: string,
	en: string,
) => ({
	before,
	answer,
	after,
	en,
})

const notes: readonly FixtureNote[] = [
	{
		id: "kauppa",
		fi: "kauppa",
		en: "shop",
		hint: "kauppa",
		sentence: sentence("Olen ", "kaupassa", ".", "I’m at the shop."),
	},
	{
		id: "kiitos",
		kind: "expression",
		fi: "Kiitos!",
		en: "Thank you!",
		sentence: sentence("", "Kiitos", " paljon!", "Thank you very much!"),
	},
	{
		id: "sina",
		fi: "sinä",
		en: "you (singular)",
		sentence: sentence("Oletko ", "sinä", " kotona?", "Are you at home?"),
	},
	{
		id: "tuuli",
		fi: "tuuli",
		en: "wind",
		sentence: sentence(
			"Kylmä ",
			"tuuli",
			" puhaltaa.",
			"A cold wind is blowing.",
		),
	},
	{
		id: "ika",
		kind: "expression",
		fi: "Olen kolmekymmentä vuotta vanha.",
		en: "I’m thirty years old.",
		sentence: sentence(
			"Olen kolmekymmentä vuotta ",
			"vanha",
			".",
			"I’m thirty years old.",
		),
	},
	{
		id: "kaksikymmenta",
		fi: "kaksikymmentä",
		en: "twenty",
		hint: "kaksikymmentä",
		sentence: sentence(
			"Bussi lähtee ",
			"kahdenkymmenen",
			" minuutin kuluttua.",
			"The bus leaves in twenty minutes.",
		),
	},
	{
		id: "makuuhuone",
		fi: "makuuhuone",
		en: "bedroom",
		hint: "makuuhuone",
		sentence: sentence(
			"Menen ",
			"makuuhuoneeseen",
			".",
			"I’m going to the bedroom.",
		),
	},
	{
		id: "onnea",
		kind: "expression",
		fi: "Paljon onnea!",
		en: "Congratulations! (literally: a lot of happiness)",
		sentence: sentence("Paljon ", "onnea", "!", "Congratulations!"),
	},
	{
		id: "talo",
		fi: "talo",
		en: "house",
		hint: "talo",
		sentence: sentence("Asun ", "talossa", ".", "I live in a house."),
	},
	{
		id: "vesi",
		fi: "vesi",
		en: "water",
		hint: "vesi",
		sentence: sentence("Juon ", "vettä", ".", "I’m drinking water."),
	},
	{
		id: "viesti",
		kind: "expression",
		fi: "Lähetä minulle viesti!",
		en: "Send me a message!",
		sentence: sentence("Lähetä minulle ", "viesti", "!", "Send me a message!"),
	},
	{
		id: "koira",
		fi: "koira",
		en: "dog",
		sentence: sentence("Meillä on ", "koira", ".", "We have a dog."),
	},
	{
		id: "huomenta",
		kind: "expression",
		fi: "Hyvää huomenta!",
		en: "Good morning!",
		sentence: sentence("Hyvää ", "huomenta", "!", "Good morning!"),
	},
	{
		id: "leipa",
		fi: "leipä",
		en: "bread",
		hint: "leipä",
		sentence: sentence("Ostan ", "leipää", ".", "I’m buying bread."),
	},
]

function exercise(note: FixtureNote, type: CardType): Exercise {
	const { id, fi, en, hint } = note
	const { before, answer, after } = note.sentence
	const base = { noteId: id, variant: "entry", tier: 1 }
	const audio = `/audio/fixture/${id}.m4a`
	if (type === "write") return { ...base, type, en, answer: fi, audio }
	if (type === "cloze")
		return { ...base, type, before, answer, after, hint, en: note.sentence.en }
	return {
		...base,
		type,
		audio,
		fi,
		en,
		example: { fi: `${before}${answer}${after}`, en: note.sentence.en },
	}
}

export const fixtureDeck: Deck = {
	id: "fi",
	title: "Finnish",
	notes: notes.map(({ id, kind = "word", fi, en }, index) => ({
		id,
		kind,
		fi,
		en,
		rank: index + 1,
	})),
	exercises(noteId, type) {
		const note = notes.find(({ id }) => id === noteId)
		return note ? [exercise(note, type)] : []
	},
}
