// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest"
import type { LessonScreen } from "$src/client/card"
import { finnishCards } from "$src/client/finnishCards"
import {
	clipOf,
	clipsOf,
	createLesson,
	SETTLE_MS,
	startsWithSound,
	type Lesson,
} from "$src/client/lesson"
import { lessonView } from "$src/client/lessonView"
import { compileDeck } from "$src/deck/compile"
import { openDeck } from "$src/deck/compiled"
import { replayLog, startSession } from "$src/engine"
import type { LogEntry } from "$src/log/schema"
import { uuid } from "./helpers/log"
import { stubMap } from "./helpers/map"

const today = "2026-01-01"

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
const notes = [
	town("Oulu", ["Oulussa", "Ouluun"]),
	town("Turku", ["Turussa", "Turkuun"]),
]
const deck = openDeck(
	compileDeck(
		"fi",
		{
			title: "Finnish",
			notes,
			order: ["oulu", "turku"],
			patterns: [],
			nouns: [],
			map: {
				name: "test",
				question: "Missä {nom} on?",
				places: { oulu: [25, 65], turku: [22, 60] },
			},
		},
		{
			voice: "test",
			clips: {
				Oulu: "1.m4a",
				Turku: "2.m4a",
				"Missä Oulu on?": "3.m4a",
				"Missä Turku on?": "4.m4a",
			},
		},
	),
)

let clock: number
let log: LogEntry[]
let screen: Partial<LessonScreen>
beforeEach(() => {
	clock = 0
	log = []
	screen = {}
	stubMap({
		w: 500,
		h: 500,
		neutral: "M0 0h1v1z",
		countries: { fi: { d: "M0 0h500v500h-500z", at: [250, 250] } },
		features: { oulu: { at: [250, 100] }, turku: { at: [150, 400] } },
	})
	document.body.innerHTML = ""
	return () => vi.unstubAllGlobals()
})

/** The first lesson, on its first card: Oulu, shown on the map. */
function open(): Lesson {
	const cards = finnishCards(deck)
	const render = () => {
		const { element } = lessonView(
			{
				lesson,
				sound: "idle",
				notice: null,
				unsaved: false,
				touch: false,
				...screen,
			} as LessonScreen,
			cards,
		)
		document.body.replaceChildren(element)
	}
	const lesson = createLesson({
		session: startSession({ deck, progress: replayLog([]), today }),
		judge: cards.judge,
		record: (entry) => log.push(entry),
		onChange: () => render(),
		now: () => (clock += SETTLE_MS),
		stamp: () => ({
			id: uuid(log.length + 1),
			at: `${today}T08:00:00.000Z`,
			day: today,
		}),
	})
	render()
	return lesson
}
/** The same lesson, on the question about Oulu. */
function ask(): Lesson {
	const lesson = open()
	while (lesson.session.phase.kind === "learn") lesson.next()
	return lesson
}
const text = (selector: string) =>
	document.querySelector(selector)?.textContent ?? null
const mark = (role: string) =>
	document.querySelector(`.spot.${role}`)?.getAttribute("data-of")
const mapDrawn = () =>
	vi.waitFor(() => expect(document.querySelector(".spot")).toBeTruthy())

describe("finding a town", () => {
	it("shows where it is, with a sentence that uses its name", async () => {
		const { session } = open()
		await mapDrawn()
		expect(text(".given")).toContain("Missä Oulu on?")
		expect(mark("right")).toBe("oulu")
		expect(text(".example")).toBe("Asun Oulussa.I live in Oulu.")
		expect(startsWithSound(session)).toBe(true)
		expect(clipOf(session)).toBe("/audio/fi/3.m4a")
	})

	it("asks aloud, with every town to pick from and no answer in sight", async () => {
		const { session } = ask()
		await mapDrawn()
		expect(text(".kind")).toContain("Find it on the map")
		expect(document.querySelectorAll(".spot")).toHaveLength(2)
		expect(mark("right")).toBeUndefined()
		expect(text(".example")).toBeNull()
		expect(text(".names")).toBe("")
		expect(startsWithSound(session)).toBe(true)
		expect(clipOf(session)).toBe("/audio/fi/3.m4a")
		expect(clipsOf(session)).toEqual(["/audio/fi/3.m4a", "/audio/fi/4.m4a"])
	})

	it("says so when its question did not play", () => {
		screen = { sound: "failed" }
		ask()
		expect(text(".says")).toBe("The sound didn’t play.")
	})

	it("passes the right one", async () => {
		const lesson = ask()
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
		const lesson = ask()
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
