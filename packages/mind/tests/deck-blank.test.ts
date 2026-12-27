import { describe, expect, it } from "vitest"
import { addDays } from "$src/dates"
import { sentenceOf, wordsAsked } from "$src/deck/blank"
import { compileDeck } from "$src/deck/compile"
import { openDeck } from "$src/deck/compiled"
import { isGrown, isWholeSentence, type Passed } from "$src/deck/exercise"
import type { DeckSources } from "$src/deck/schema"
import { replayLog } from "$src/engine/progress"
import { startSession } from "$src/engine/session"
import type { LogEntry } from "$src/log/schema"
import { correctionOf, review } from "./helpers/log"

const word = (
	fi: string,
	en: string,
	...sentences: [fi: string, en: string, form: string][]
): DeckSources["notes"][number] => ({
	id: fi,
	kind: "word",
	fi,
	en,
	sentences: sentences.map(([fi, en, form], index) => ({
		id: `s${index + 1}`,
		fi,
		en,
		form,
	})),
})
const notes = [
	word(
		"kahvi",
		"coffee",
		["Juon {kahvia} nyt.", "I'm drinking coffee now.", "sg par"],
		["{Kahvi}!", "Coffee!", "sg nom"],
	),
	word(
		"juoda",
		"to drink",
		["Haluan {juoda}.", "I want to drink.", "inf"],
		["{Juot} teetä.", "You drink tea.", "prs sg2"],
	),
	word(
		"nyt",
		"now",
		["Tule {nyt}!", "Come now!", "inv"],
		["{Nyt}!", "Now!", "inv"],
	),
	word(
		"olla",
		"to be",
		["{Olen} Anna.", "I'm Anna.", "prs sg1"],
		["{On} kylmä.", "It is cold.", "prs sg3"],
		["{Olen} Oulussa.", "I'm in Oulu.", "prs sg1"],
	),
	{
		...word(
			"Oulu",
			"Oulu (city)",
			["Menen {Ouluun}.", "I'm going to Oulu.", "sg ill"],
			["{Oulussa} sataa.", "It's raining in Oulu.", "sg ine"],
		),
		id: "oulu",
		cards: ["listen" as const, "cloze" as const],
	},
	word(
		"suuri",
		"large",
		["{Suuri} Saimaa!", "Great Saimaa!", "sg nom"],
		["{Suuri} kala!", "A large fish!", "sg nom"],
	),
	{
		...word("Saimaa", "Saimaa (lake)", [
			"{Saimaa} on kaunis.",
			"Saimaa is beautiful.",
			"sg nom",
		]),
		id: "saimaa",
		cards: ["find" as const],
	},
]
const deck = openDeck(
	compileDeck(
		"fi",
		{
			title: "Finnish",
			notes,
			order: notes.map(({ id }) => id),
			patterns: [],
			nouns: [],
			map: {
				name: "finland",
				question: "Missä {nom} on?",
				towns: {},
				lakes: { saimaa: 1 },
				rivers: {},
			},
		},
		{
			voice: "test",
			clips: Object.fromEntries(
				[...notes.map(({ fi }) => fi), "Missä Saimaa on?"].map((words) => [
					words,
					"0.m4a",
				]),
			),
		},
		{
			Juon: { voikko: ["juoda|prs sg1"], omorfi: [] },
			nyt: { voikko: ["nyt|inv"], omorfi: [] },
			Oulussa: { voikko: ["Oulu|sg ine"], omorfi: [] },
		},
	),
)

/** What the learner needs to write `Juon`: the verb, then the `minä` form. */
const VERB: Passed = { note: "juoda", type: "write", variant: "entry" }
const FORM: Passed = { note: "olla", type: "cloze", variant: "s1" }
const NOW: Passed = { note: "nyt", type: "write", variant: "entry" }

describe("the blanks of a sentence", () => {
	const blanks = (passed: Passed[], note = "kahvi") =>
		deck.grownBy!(passed)
			.exercises(note, "cloze")
			.filter(isGrown)
			.map(({ before, answer, after }) => `${before}[${answer}]${after}`)

	it("take in a word once its card and its form are both known", () => {
		expect(blanks([])).toEqual([])
		expect(blanks([VERB])).toEqual([])
		expect(blanks([FORM])).toEqual([])
		expect(blanks([VERB, FORM])).toEqual(["[Juon kahvia] nyt."])
		expect(blanks([NOW])).toEqual(["Juon [kahvia nyt]."])
	})

	it("grow a word at a time, to the right first", () => {
		expect(blanks([VERB, FORM, NOW])).toEqual([
			"Juon [kahvia nyt].",
			"[Juon kahvia nyt.]",
		])
	})

	it("learn a form from any gap of the sentence, however much it held", () => {
		for (const variant of ["s1.0-1", "whole.s1", "words.s1"])
			expect(blanks([VERB, { ...FORM, variant }])).toHaveLength(1)
	})

	it("give the dictionary form of the card's word until they are the sentence", () => {
		const [partial, whole] = deck.grownBy!([VERB, FORM, NOW])
			.exercises("kahvi", "cloze")
			.filter(isGrown)
		expect(partial).toMatchObject({
			variant: "s1.1-2",
			own: "kahvia",
			hint: "kahvi",
		})
		expect(isWholeSentence(partial)).toBe(false)
		expect(whole).toMatchObject({ variant: "s1.0-2", own: "kahvia" })
		expect(whole).not.toHaveProperty("hint")
		expect(isWholeSentence(whole)).toBe(true)
	})

	it("take in a name from the start: the English shows it", () => {
		expect(blanks([], "olla")).toEqual(["[Olen Anna.]"])
	})

	it("wait for the card that writes a word when it has one", () => {
		const gap: Passed = { note: "juoda", type: "cloze", variant: "s1" }
		expect(blanks([gap, FORM])).toEqual([])
	})

	it("take in a word that is never written from its English after its gap", () => {
		const town = (type: Passed["type"], variant: string) =>
			blanks([{ note: "oulu", type, variant }], "olla")
		expect(town("listen", "entry")).toEqual(["[Olen Anna.]"])
		expect(town("cloze", "s1")).toEqual(["[Olen Anna.]"])
		expect(town("cloze", "s2")).toEqual(["[Olen Anna.]", "[Olen Oulussa.]"])
	})

	it("take in a lake once it was found on the map, its only card", () => {
		const found: Passed = { note: "saimaa", type: "find", variant: "entry" }
		expect(blanks([], "suuri")).toEqual([])
		expect(blanks([found], "suuri")).toEqual(["[Suuri Saimaa!]"])
	})
})

describe("the name of a blank", () => {
	it.each([
		["s1", "s1", 1],
		["s1.0-2", "s1", 3],
		["saisinko.kahvi", "saisinko.kahvi", 1],
		// Before blanks grew: a sentence asked whole, first from its words.
		["words.s2", "s2", 4],
		["whole.s2", "s2", 4],
	])("%s asks sentence %s for %i words", (variant, sentence, count) => {
		expect(sentenceOf(variant)).toBe(sentence)
		expect(wordsAsked(variant)).toBe(count)
	})
})

describe("a gap card, from lesson to lesson", () => {
	const START = "2026-01-01"
	/** Further and further apart, for the card to be due each time. */
	const dayOf = (lesson: number) => addDays(START, 5 ** lesson)
	const passed = (day: string, { note, type, variant }: Passed) =>
		review(day, { note, type, variant })
	const COFFEE = (["listen", "write"] as const).map((type): Passed => ({
		note: "kahvi",
		type,
		variant: "entry",
	}))
	const gap = (variant: string): Passed => ({
		note: "kahvi",
		type: "cloze",
		variant,
	})

	function askedOn(log: readonly LogEntry[], today: string) {
		// The note's two other cards are fresh, so the lesson asks for this one.
		const fresh = COFFEE.map((one) => passed(addDays(today, -1), one))
		const progress = replayLog([...log, ...fresh])
		const asked = startSession({ deck, progress, today })
			.steps.map(({ exercise }) => exercise)
			.find(({ noteId, type }) => noteId === "kahvi" && type === "cloze")
		if (asked?.type !== "cloze") throw new Error(`no gap card on ${today}`)
		return asked
	}

	/** What each lesson asks, all passed, with what else is learnt in it. */
	function play(
		log: readonly LogEntry[],
		from: number,
		learnt: readonly Passed[][],
	): string[] {
		const played = [...log]
		return learnt.map((others, index) => {
			const today = dayOf(from + index)
			const { before, answer, after, variant } = askedOn(played, today)
			for (const one of [gap(variant), ...others])
				played.push(passed(today, one))
			return `${before}[${answer}]${after}`
		})
	}

	it("asks for one word, then two, then the sentence, as its words are learnt", () => {
		const log = [gap("s1"), NOW].map((one) => passed(START, one))
		expect(play(log, 1, [[], [], [VERB, FORM], [], []])).toEqual([
			"Juon [kahvia nyt].",
			"[Kahvi]!",
			// `Juon` stays given until its verb and its form were passed.
			"Juon [kahvia nyt].",
			"[Kahvi]!",
			"[Juon kahvia nyt.]",
		])
	})

	it.each(["words.s1", "whole.s1"])(
		"carries on from %s, of the log before blanks grew",
		(variant) => {
			const log = [
				...[VERB, FORM, NOW, gap("s1")].map((one) => passed(START, one)),
				passed(dayOf(1), gap(variant)),
			]
			// Its two passes count: another gap, then the three words at once.
			expect(play(log, 2, [[], []])).toEqual(["[Kahvi]!", "[Juon kahvia nyt.]"])
		},
	)

	it("asks for the same blank when the lesson is opened again", () => {
		const log = [VERB, FORM, gap("s1")].map((one) => passed(START, one))
		const today = dayOf(1)
		const opened = askedOn(log, today)
		expect(opened.answer).toBe("Juon kahvia")
		expect(askedOn([...log, passed(today, NOW)], today)).toEqual(opened)
	})

	it("counts an answer the learner overruled, and no other miss", () => {
		const missed = review(START, { ...VERB, grade: "again" })
		const log = [...[FORM, gap("s1")].map((one) => passed(START, one)), missed]
		expect(isGrown(askedOn(log, dayOf(1)))).toBe(false)
		const overruled = [...log, correctionOf(missed.id, { day: START })]
		expect(askedOn(overruled, dayOf(1)).answer).toBe("Juon kahvia")
	})
})
