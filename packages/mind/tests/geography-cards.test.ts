// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest"
import type { LessonScreen } from "$src/client/card"
import {
	clipOf,
	createLesson,
	SETTLE_MS,
	type Lesson,
} from "$src/client/lesson"
import { lessonView } from "$src/client/lessonView"
import { replayLog, startSession } from "$src/engine"
import type { PlaceExercise } from "$src/deck/exercise"
import type { LogEntry } from "$src/log/schema"
import { placeCards } from "$src/geography/cards"
import { openAtlas, type Place } from "$src/geography/deck"
import type { MapData } from "$src/map/mapData"
import { createMap } from "$src/map/mapView"
import { uuid } from "./helpers/log"
import { stubMap } from "./helpers/map"

const today = "2026-01-01"

const place = (id: string, name: string, over: Partial<Place> = {}): Place => ({
	id,
	name,
	kind: "country",
	rank: 9,
	types: [],
	map: "test",
	where: "Africa",
	capital: { name: `${name} City` },
	flag: { ratio: 1.5 },
	...over,
})
const twin: Partial<Place> = { flag: { ratio: 1.5, cue: true } }
const places = [
	place("ne", "Niger", { the: true }),
	place("ng", "Nigeria"),
	place("td", "Chad", {
		...twin,
		capital: { name: "Chad City", note: "The king sits in Port." },
	}),
	place("ro", "Romania", {
		...twin,
		where: "Europe",
		capital: { name: "Romania City", note: "It was Port before." },
	}),
	place("sm", "San Marino", { map: "elsewhere" }),
	place("nile", "Nile", {
		kind: "river",
		the: true,
		about: { from: "ro", to: "the Black Sea" },
	}),
	place("volga", "Volga", { kind: "river" }),
	...["Port", "Harbour"].map((name) =>
		place(name.toLowerCase(), name, { kind: "city", about: { in: ["ro"] } }),
	),
	place("old", "Old Union", {
		kind: "former",
		capital: { name: "Old Union City", accept: ["Harbour"] },
		was: { years: "1922–1991", end: "It split.", borders: 1945 },
	}),
]
/** In a row, from west to east. */
const shape = (x: number) => ({
	d: `M${x} 0h100v100h-100z`,
	box: [x, 0, 100, 100] as [number, number, number, number],
	at: [x + 50, 50] as [number, number],
	seat: [x + 20, 20] as [number, number],
})
const map: MapData = {
	w: 500,
	h: 100,
	neutral: "M0 0h1v1z",
	countries: {
		ne: shape(0),
		ng: shape(200),
		td: shape(400),
		ro: shape(600),
		sm: { d: "M495 48h4v4h-4z", box: [495, 48, 4, 4], at: [497, 50] },
	},
	features: {
		old: { ...shape(200), box: [100, 0, 300, 100] },
		nile: { ...shape(0), box: [0, 45, 10, 10] },
		volga: { ...shape(300), box: [300, 40, 100, 20] },
		port: { at: [650, 80] },
		harbour: { at: [610, 80] },
	},
}

let clock: number
let log: LogEntry[]
beforeEach(() => {
	clock = 0
	log = []
	stubMap(map)
	document.body.innerHTML = ""
	return () => vi.unstubAllGlobals()
})

/** A lesson on one card, on screen. */
function open(id: string, type: PlaceExercise["type"]) {
	const deck = openAtlas({
		id: "geography",
		title: "Geography",
		places: places.map((one) =>
			one.id === id ? { ...one, types: [type] } : one,
		),
		tells: [
			{ td: "Chad’s blue is dark.", ro: "Romania’s is lighter than Chad’s." },
		],
	})
	const cards = placeCards(deck)
	const render = () => {
		const screen = {
			lesson,
			sound: "idle",
			notice: null,
			unsaved: false,
			touch: false,
		} as unknown as LessonScreen
		const view = lessonView(screen, cards)
		document.body.replaceChildren(view.element)
	}
	const lesson: Lesson = createLesson({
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
const text = (selector: string) =>
	document.querySelector(selector)?.textContent ?? null
const atlas = () => document.querySelector<HTMLElement>(".atlas")!
const mapDrawn = () =>
	vi.waitFor(() => expect(atlas().querySelector("[data-id]")).toBeTruthy())
const press = (key: string) =>
	atlas().dispatchEvent(new KeyboardEvent("keydown", { key, cancelable: true }))
const onMap = (role: string) =>
	atlas().querySelector(`.land .${role}`)?.getAttribute("data-id")

describe("finding a place", () => {
	it("shows it first, then asks for it by keyboard, and marks it right", async () => {
		const lesson = open("ng", "find")
		await mapDrawn()
		expect(onMap("right")).toBe("ng")
		lesson.next()
		await mapDrawn()
		expect(onMap("right")).toBeUndefined()
		expect(text(".acts")).toContain("I don’t know")
		// The map asks aloud only where a pack has a clip for it.
		expect(clipOf(lesson.session)).toBeUndefined()

		// The first one is in the middle of the map.
		for (const [key, id] of [
			["ArrowRight", "ng"],
			["ArrowLeft", "ne"],
			["ArrowRight", "ng"],
		] as const) {
			press(key)
			expect(onMap("picked")).toBe(id)
		}
		press("ArrowRight")
		expect(onMap("picked")).toBe("td")
		// San Marino is a dot the edge would cut, and Romania is off the map.
		const spot = atlas().querySelector('.spot[data-of="sm"]')!
		expect(spot.hasAttribute("hidden")).toBe(true)
		press("ArrowRight")
		expect(onMap("picked")).toBe("td")
		press("ArrowLeft")
		expect(text(".acts")).toContain("Check")
		document.querySelector<HTMLElement>("[data-key=enter]")!.click()
		expect(log).toMatchObject([
			{ note: "ng", type: "find", grade: "good", answer: "ng" },
		])
		expect(onMap("right")).toBe("ng")
	})

	it("names both places when the wrong one was picked", async () => {
		const lesson = open("ng", "find")
		lesson.next()
		await mapDrawn()
		lesson.check("ne")
		expect(log).toMatchObject([{ grade: "again", answer: "ne" }])
		expect(onMap("right")).toBe("ng")
		expect(onMap("wrong")).toBe("ne")
		expect(text(".names")).toBe("NigerNigeria")
		expect(text(".note")).toBe("You picked the Niger.")
		// A tap says where: there is nothing to argue.
		expect(text(".acts")).not.toContain("I was right")
	})

	it("opens on the possible answers, then comes closer to the one missed", async () => {
		const lesson = open("nile", "find")
		const width = () =>
			Number(
				atlas().querySelector("svg")!.getAttribute("viewBox")!.split(" ")[2],
			)
		expect(text(".note")).toContain("rises in Romania")
		lesson.next()
		await mapDrawn()
		expect(text(".note")).toBeNull()
		const asked = width()
		expect(asked).toBeLessThan(map.w)
		lesson.check("")
		expect(text(".note")).toBe(
			"The Nile rises in Romania and flows into the Black Sea.",
		)
		await vi.waitFor(() => expect(width()).toBeLessThan(asked))
	})

	it("takes a tap for the land it is on, not for one across a border", async () => {
		const lesson = open("ng", "find")
		lesson.next()
		await mapDrawn()
		const canvas = atlas().querySelector("svg")!
		canvas.setPointerCapture = () => {}
		const tapOn = (...paths: string[]) => {
			document.elementsFromPoint = () =>
				paths.map((path) => canvas.querySelector(path)!)
			for (const type of ["pointerdown", "pointerup"])
				canvas.dispatchEvent(new PointerEvent(type, { pointerId: 1 }))
		}
		tapOn('.touch [data-id="ne"]', '.land [data-id="ng"]')
		expect(onMap("picked")).toBe("ng")
		// Land that no card asks for is no near miss either.
		tapOn('.touch [data-id="ne"]', ".land .neutral")
		expect(onMap("picked")).toBeUndefined()
	})

	it("keeps on screen the dots that a tap could mean, once closer", async () => {
		const twoDots: MapData = {
			w: 500,
			h: 500,
			neutral: "M0 0h1v1z",
			countries: {},
			features: { west: { at: [12, 250] }, east: { at: [24, 250] } },
		}
		stubMap(twoDots)
		vi.stubGlobal("matchMedia", () => ({ matches: true }))
		const { element, ask } = createMap("point", "Map", async () => twoDots)
		ask(["west", "east"], [], () => {})
		await vi.waitFor(() =>
			expect(element.querySelector("[data-id]")).toBeTruthy(),
		)
		const canvas = element.querySelector("svg")!
		canvas.setPointerCapture = () => {}
		document.elementsFromPoint = () => [
			...canvas.querySelectorAll(".touch [data-id]"),
		]
		const right = { pointerId: 1, clientX: 30, clientY: 250 }
		for (const type of ["pointerdown", "pointerup"])
			canvas.dispatchEvent(new PointerEvent(type, right))

		const [x, , w] = canvas.getAttribute("viewBox")!.split(" ").map(Number)
		expect(w).toBeLessThan(500)
		expect(x).toBeLessThan(12)
		expect(x! + w!).toBeGreaterThan(24)
	})

	it("offers the map again when it did not load", async () => {
		const load = vi
			.fn<() => Promise<MapData>>()
			.mockRejectedValueOnce(new Error("offline"))
			.mockResolvedValue(map)
		const { element } = createMap("land", "Map", load)
		await vi.waitFor(() =>
			expect(element.textContent).toContain("The map didn’t load."),
		)
		element.querySelector<HTMLElement>(".btn")!.click()
		await vi.waitFor(() =>
			expect(element.querySelector("[data-id]")).toBeTruthy(),
		)
		expect(element.textContent).not.toContain("didn’t load")
	})
})

describe("typing an answer", () => {
	it("tells of a river when it is new, not while it is asked", () => {
		const lesson = open("nile", "name")
		expect(text(".note")).toContain("rises in Romania")
		lesson.next()
		expect(text(".note")).toBeNull()
	})

	it("leaves off the map what was named for a river and is none", async () => {
		const lesson = open("nile", "name")
		lesson.next()
		await mapDrawn()
		lesson.check("Chad")
		expect(text(".note")).toBe(
			"You wrote Chad. The Nile rises in Romania and flows into the Black Sea.",
		)
		expect(atlas().querySelector(".places .right")).toBeTruthy()
		expect(atlas().querySelector(".wrong")).toBeNull()
	})

	it("shows a flag beside the one it was taken for, and what tells them apart", () => {
		const lesson = open("td", "flag")
		lesson.next()
		expect(text(".note")).toBe("In Africa")
		lesson.check("Romania")
		expect(text(".pictures")).toBe("ChadRomania")
		expect(text(".note")).toBe(
			"Chad’s blue is dark. Romania’s is lighter than Chad’s.",
		)
		expect(text(".acts")).toContain("I was right")
	})

	it("says it once when the line of a flag names the other", () => {
		const lesson = open("ro", "flag")
		lesson.next()
		lesson.check("Chad")
		expect(text(".note")).toBe("Romania’s is lighter than Chad’s.")
	})

	it("says whose capital the wrong one is, and shows both", async () => {
		const lesson = open("ng", "capital")
		lesson.next()
		lesson.check("Chad City")
		expect(text(".note")).toBe("Chad City is the capital of Chad.")
		await mapDrawn()
		expect(onMap("right")).toBe("ng")
		expect(onMap("wrong")).toBe("td")
		expect(text(".names")).toBe("ChadNigeria")
		expect(atlas().querySelectorAll(".spot.seat")).toHaveLength(2)
	})

	it("keeps both in sight when one country holds the other", async () => {
		const lesson = open("ng", "capital")
		lesson.next()
		lesson.check("Old Union City")
		expect(text(".note")).toBe("Old Union City was the capital of Old Union.")
		await mapDrawn()
		const areas = [...atlas().querySelectorAll(".places .area")]
		expect(areas.map((area) => area.getAttribute("class"))).toEqual([
			"area wrong",
			"area right",
		])
		const former = open("old", "name")
		former.next()
		await mapDrawn()
		former.check("Nigeria")
		expect(
			[...atlas().querySelectorAll(".places .area")].map((area) =>
				area.getAttribute("class"),
			),
		).toEqual(["area right", "area wrong"])
	})

	it("tells the story of a capital to who missed it", () => {
		const lesson = open("ro", "capital")
		lesson.next()
		lesson.check("Old Town")
		expect(text(".note")).toBe("You wrote Old Town. It was Port before.")
	})

	it("says where a city is that is no capital, and shows both", async () => {
		// Another name for the capital of the old union, and nobody means that.
		for (const typed of ["Harbour", "harbor"]) {
			const lesson = open("ro", "capital")
			lesson.next()
			lesson.check(typed)
			expect(text(".note")).toBe(
				"Harbour is in Romania, but is not its capital. It was Port before.",
			)
			await mapDrawn()
			expect(text(".names")).toBe("HarbourRomania City")
			expect(onMap("home")).toBe("ro")
			expect(atlas().querySelectorAll(".spot.right, .spot.wrong")).toHaveLength(
				2,
			)
		}
	})

	it("keeps to the city when it is in another country", async () => {
		const lesson = open("td", "capital")
		lesson.next()
		lesson.check("Port")
		expect(text(".note")).toBe("Port is in Romania, but is not its capital.")
		await mapDrawn()
		expect(onMap("home")).toBe("td")
	})

	it("keeps the old borders in sight when a city was named for their capital", async () => {
		const lesson = open("old", "capital")
		lesson.next()
		lesson.check("Port")
		await mapDrawn()
		expect(atlas().querySelector(".places .area.right")).toBeTruthy()
		expect(atlas().querySelector(".spot.wrong")).toBeTruthy()
		expect(text(".names")).toBe("PortOld Union, 1945")
	})

	it("leaves it to the country’s note when that names the city", () => {
		const lesson = open("ro", "capital")
		lesson.next()
		lesson.check("Port")
		expect(text(".note")).toBe("It was Port before.")
	})

	it("tints the country of a city, but not while it is asked", async () => {
		for (const type of ["find", "name"] as const) {
			const lesson = open("port", type)
			await mapDrawn()
			expect(onMap("home")).toBe("ro")
			lesson.next()
			await mapDrawn()
			expect(onMap("home")).toBeUndefined()
			lesson.check("")
			expect(onMap("home")).toBe("ro")
		}
	})

	it("passes a slip, and shows the letters it missed", () => {
		const lesson = open("ro", "capital")
		lesson.next()
		lesson.check("Romaia City")
		expect(log).toMatchObject([{ grade: "good", answer: "Romaia City" }])
		expect(text(".reply u")).toBe("n")
		expect(text(".note")).toBe("You wrote Romaia City.")
	})

	it("sets in italics what the learner wrote, and nothing else", () => {
		const italics = (
			id: string,
			typed: string,
			type: PlaceExercise["type"] = "capital",
		) => {
			const lesson = open(id, type)
			lesson.next()
			lesson.check(typed)
			return ["reply", "note"].map((line) => text(`.${line} i`))
		}
		expect(italics("ro", "romania-city")).toEqual(["Romania City", null])
		expect(italics("ro", "Romaia City")).toEqual([null, "Romaia City"])
		expect(italics("ro", "Old Town")).toEqual([null, "Old Town"])
		expect(italics("ro", "nigeria", "name")).toEqual([null, "Nigeria"])
		// Another accepted name, another place, a name put right, and no answer.
		expect(italics("old", "Harbour")).toEqual([null, null])
		expect(italics("ro", "Harbour")).toEqual([null, null])
		expect(italics("ro", "Nigerai", "name")).toEqual([null, null])
		expect(italics("ro", "")).toEqual([null, null])
	})

	it("dates a former country, whose flag or land may still be in use", async () => {
		const lesson = open("old", "name")
		expect(text(".note")).toBe("1922–1991. It split.")
		expect(text(".year")).toBe("Borders of 1945")
		lesson.next()
		expect(text(".note")).toBe("1922–1991")
	})
})
