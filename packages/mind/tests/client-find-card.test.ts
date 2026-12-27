// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest"
import type { LessonScreen } from "$src/client/card"
import { finnishCards } from "$src/client/finnishCards"
import { clipOf, clipsOf, type Lesson } from "$src/client/lesson"
import { compileDeck } from "$src/deck/compile"
import { openDeck } from "$src/deck/compiled"
import type { LogEntry } from "$src/log/schema"
import { openLesson, text } from "./helpers/lesson"
import { stubMap } from "./helpers/map"

const town = (fi: string, forms: [string, string]) => ({
	id: fi.toLowerCase(),
	kind: "word",
	fi,
	en: `${fi} (city)`,
	cards: ["find", "cloze"],
	sentences: [
		{
			id: "s1",
			fi: `Asun {${forms[0]}}.`,
			en: `I live in ${fi}.`,
			form: "sg ine",
		},
		{
			id: "s2",
			fi: `Menen {${forms[1]}}.`,
			en: `I'm going to ${fi}.`,
			form: "sg ill",
		},
	],
})
const water = (id: string, fi: string, kind: string) => ({
	id,
	kind: "word",
	fi,
	en: `${fi} (${kind})`,
	cards: ["find"],
	sentences: [
		{ id: "s1", fi: `{${fi}} on kaunis.`, en: "It is.", form: "sg nom" },
	],
})
const notes = [
	town("Oulu", ["Oulussa", "Ouluun"]),
	town("Turku", ["Turussa", "Turkuun"]),
	water("saimaa", "Saimaa", "lake"),
	water("paijanne", "Päijänne", "lake"),
	water("kemijoki", "Kemijoki", "river"),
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
				name: "test",
				question: "Missä {nom} on?",
				towns: { oulu: [25, 65], turku: [22, 60] },
				lakes: { saimaa: 1, paijanne: 2 },
				rivers: { kemijoki: 1 },
			},
		},
		{
			voice: "test",
			clips: Object.fromEntries(
				[
					"Oulu",
					"Turku",
					"Missä Oulu on?",
					"Missä Turku on?",
					...["Saimaa", "Päijänne", "Kemijoki"].flatMap((name) => [
						name,
						`Missä ${name} on?`,
					]),
				].map((words, index) => [words, `${index + 1}.m4a`]),
			),
		},
	),
)

const TOWNS = ["oulu", "turku"]

let log: LogEntry[]
let screen: Partial<LessonScreen>
beforeEach(() => {
	log = []
	screen = {}
	stubMap({
		w: 500,
		h: 500,
		neutral: "M0 0h1v1z",
		countries: { fi: { d: "M0 0h500v500h-500z", at: [250, 250] } },
		features: {
			oulu: { at: [250, 100] },
			turku: { at: [150, 400] },
			saimaa: { at: [300, 350], d: "M300 350h40v40z" },
			paijanne: { at: [220, 350], d: "M220 350h20v40z" },
			kemijoki: { at: [260, 60], d: "M260 60l20 60" },
		},
	})
	document.body.innerHTML = ""
	return () => vi.unstubAllGlobals()
})

/** The first lesson on these places, with the first of them on the map. */
const open = (...ids: string[]) =>
	openLesson(
		{
			...deck,
			notes: deck.notes.filter(({ id }) => ids.includes(id)),
			grownBy: undefined,
		},
		finnishCards(deck),
		log,
		screen,
	)
/** The same lesson, on its first question. */
function ask(...ids: string[]): Lesson {
	const lesson = open(...ids)
	while (lesson.session.phase.kind === "learn") lesson.next()
	return lesson
}
const mark = (role: string) =>
	document.querySelector(`.spot.${role}`)?.getAttribute("data-of")
const mapDrawn = () =>
	vi.waitFor(() => expect(document.querySelector(".spot")).toBeTruthy())

describe("finding a town", () => {
	it("shows where it is, with a sentence that uses its name", async () => {
		const { session } = open(...TOWNS)
		await mapDrawn()
		expect(text(".given")).toContain("Missä Oulu on?")
		expect(mark("right")).toBe("oulu")
		expect(text(".example")).toBe("Asun Oulussa.I live in Oulu.")
		expect(clipOf(session)).toBe("/audio/fi/3.m4a")
	})

	it("asks aloud, with every town to pick from and no answer in sight", async () => {
		const { session } = ask(...TOWNS)
		await mapDrawn()
		expect(text(".kind")).toContain("Find it on the map")
		expect(document.querySelectorAll(".spot")).toHaveLength(2)
		expect(mark("right")).toBeUndefined()
		expect(text(".example")).toBeNull()
		expect(text(".names")).toBe("")
		expect(clipOf(session)).toBe("/audio/fi/3.m4a")
		expect(clipsOf(session)).toEqual(["/audio/fi/3.m4a", "/audio/fi/4.m4a"])
	})

	it("says so when its question did not play", () => {
		screen = { sound: "failed" }
		ask(...TOWNS)
		expect(text(".says")).toBe("The sound didn’t play.")
	})

	it("passes the right one", async () => {
		const lesson = ask(...TOWNS)
		await mapDrawn()
		lesson.check("oulu")
		expect(log).toMatchObject([
			{ note: "oulu", type: "find", grade: "good", answer: "oulu" },
		])
		expect(mark("right")).toBe("oulu")
		expect(document.querySelector(".given .tick")).toBeTruthy()
		expect(text(".example")).toBe("Asun Oulussa.I live in Oulu.")
	})

	it("names both towns when the wrong one was picked", async () => {
		const lesson = ask(...TOWNS)
		await mapDrawn()
		lesson.check("turku")
		expect(log).toMatchObject([{ grade: "again", answer: "turku" }])
		expect(mark("wrong")).toBe("turku")
		expect(mark("right")).toBe("oulu")
		expect(text(".names")).toBe("TurkuOulu")
		// A tap says where: there is nothing to argue.
		expect(text(".acts")).not.toContain("I was right")
	})
})

describe("finding a lake or a river", () => {
	const touched = () =>
		[...document.querySelectorAll(".touch [data-id]")]
			.map((one) => one.getAttribute("data-id"))
			.toSorted()

	it.each([
		["a lake among the lakes", "saimaa", ["paijanne", "saimaa"]],
		["a river among the rivers", "kemijoki", ["kemijoki"]],
		["a town among the towns", "turku", ["oulu", "turku"]],
	])("asks for %s alone", async (_, id, targets) => {
		ask(id)
		await vi.waitFor(() => expect(touched()).not.toEqual([]))
		expect(touched()).toEqual(targets)
	})

	it("names both lakes when the wrong one was picked", async () => {
		const lesson = ask("saimaa")
		await vi.waitFor(() => expect(touched()).not.toEqual([]))
		lesson.check("paijanne")
		expect(log).toMatchObject([
			{ note: "saimaa", type: "find", grade: "again", answer: "paijanne" },
		])
		expect(text(".names")).toBe("PäijänneSaimaa")
		expect(text(".example")).toBe("Saimaa on kaunis.It is.")
	})
})
