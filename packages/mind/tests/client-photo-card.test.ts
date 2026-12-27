// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from "vitest"
import { finnishCards } from "$src/client/finnishCards"
import { clipOf } from "$src/client/lesson"
import { compileDeck } from "$src/deck/compile"
import { openDeck } from "$src/deck/compiled"
import type { LogEntry } from "$src/log/schema"
import { openLesson, text } from "./helpers/lesson"

const photoOf = (note: string, file: string) => ({
	note,
	file,
	ratio: 1.5,
	alt: `What ${file} shows`,
	credit: "Someone, CC BY 4.0",
})
const deck = openDeck(
	compileDeck(
		"fi",
		{
			title: "Finnish",
			notes: [
				{
					id: "saana",
					kind: "word",
					fi: "Saana",
					en: "Saana (fell)",
					cue: "in the north",
					cards: ["write"],
					sentences: [
						{
							id: "s1",
							fi: "{Saana} on kaunis.",
							en: "Saana is beautiful.",
							form: "sg nom",
						},
					],
				},
				{
					id: "pipo",
					kind: "word",
					fi: "pipo",
					en: "woolly hat",
					sentences: [
						{
							id: "s1",
							fi: "Tämä {pipo} on lämmin.",
							en: "This hat is warm.",
							form: "sg nom",
						},
						{
							id: "s2",
							fi: "Laita {pipo} päähän!",
							en: "Put your hat on!",
							form: "sg nom",
						},
					],
				},
			],
			order: ["saana", "pipo"],
			patterns: [],
			nouns: [],
			pictures: [
				photoOf("saana", "0a1b2c3d.webp"),
				photoOf("pipo", "4e5f6a7b.webp"),
			],
		},
		{ voice: "test", clips: { Saana: "1.m4a", pipo: "2.m4a" } },
	),
)

let log: LogEntry[]
beforeEach(() => {
	log = []
	document.body.innerHTML = ""
})

/** The first lesson on one note, on its first card. */
const open = (note: string) =>
	openLesson(
		{
			...deck,
			notes: deck.notes.filter(({ id }) => id === note),
			grownBy: undefined,
		},
		finnishCards(deck),
		log,
	)
const photo = () => document.querySelector("img")
const page = () => document.body.innerHTML

describe("a place known by its photo", () => {
	it("is shown once with its name and its credit, then asked by the photo alone", () => {
		const lesson = open("saana")
		expect(clipOf(lesson.session)).toBe("/audio/fi/1.m4a")
		expect(photo()?.getAttribute("src")).toBe("/pictures/fi/0a1b2c3d.webp")
		expect(text(".reply")).toBe("Saana")
		expect(text(".about")).toContain("Saana is beautiful.")
		expect(text(".credit")).toBe("Photo: Someone, CC BY 4.0")

		lesson.next()
		expect(lesson.session.phase).toMatchObject({
			kind: "test",
			exercise: { type: "write", noteId: "saana" },
		})
		expect(clipOf(lesson.session)).toBeUndefined()
		expect(photo()?.alt).toBe("What 0a1b2c3d.webp shows")
		expect(text("figcaption")).toBe("in the north")
		expect(text(".credit")).toBeNull()
		expect(page()).not.toMatch(/saana/i)

		lesson.check("saana")
		expect(log).toMatchObject([{ note: "saana", type: "write", grade: "good" }])
		expect(text(".about")).toContain("Saana is beautiful.")
		expect(text(".credit")).toBe("Photo: Someone, CC BY 4.0")
		lesson.next()
		expect(lesson.session.phase.kind).toBe("done")
	})

	it("says what it was when it is missed, and asks again", () => {
		const lesson = open("saana")
		lesson.next()
		lesson.check("koli")
		expect(log).toMatchObject([
			{ note: "saana", type: "write", grade: "again", answer: "koli" },
		])
		expect(photo()).toBeTruthy()
		expect(text(".reply")).toContain("koli")
		expect(text(".told .answer")).toContain("Saana")
		expect(text(".about")).toContain("Saana is beautiful.")
		expect(text(".credit")).toBe("Photo: Someone, CC BY 4.0")

		lesson.next()
		expect(lesson.session.phase.kind).toBe("test")
		expect(page()).not.toMatch(/saana/i)
	})
})

describe("a word with a photo", () => {
	it("is shown with it, then heard without it", () => {
		const lesson = open("pipo")
		expect(photo()?.getAttribute("src")).toBe("/pictures/fi/4e5f6a7b.webp")
		expect(text(".reply")).toBe("pipo")
		expect(text(".about")).toContain("woolly hat")
		lesson.next()
		expect(lesson.session.phase).toMatchObject({
			kind: "test",
			exercise: { type: "listen" },
		})
		expect(photo()).toBeNull()
	})
})
