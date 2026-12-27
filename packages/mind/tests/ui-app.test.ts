// @vitest-environment happy-dom
import "fake-indexeddb/auto"
import { IDBFactory } from "fake-indexeddb"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { startApp } from "$src/client/app"
import type { Player, Sound } from "$src/client/audio"
import type { CardSet } from "$src/client/card"
import { SETTLE_MS } from "$src/client/lesson"
import type { Pack } from "$src/client/packs"
import { finnishCards } from "$src/client/finnishCards"
import type { FinnishDeck } from "$src/deck/compiled"
import type { FinnishExercise } from "$src/deck/exercise"
import { addDays, localDay } from "$src/dates"
import { appendEntries, readLog } from "$src/store"
import { review } from "./helpers/log"
import { memoryStorage } from "./helpers/memoryStorage"
import { fakeWorker } from "./helpers/worker"

const today = () => localDay(new Date())
const yesterday = () => addDays(today(), -1)

/** Two notes, with answers that would be markup if anything let them. */
const deck: FinnishDeck = {
	id: "fi",
	title: "Finnish",
	notes: ["tuuli", "talo"].map((id, index) => ({
		id,
		rank: index + 1,
		types: ["listen", "write", "cloze"],
		introduced: ["listen"],
	})),
	places: new Map(),
	exercises(noteId, type): FinnishExercise[] {
		const base = { noteId, variant: "entry", tier: 1, en: `<b>${noteId}</b>` }
		if (type === "listen")
			return [{ ...base, type, fi: noteId, audio: `/${noteId}.m4a` }]
		if (type === "write") return [{ ...base, type, answer: noteId }]
		return [
			{ ...base, type: "cloze", before: "On ", answer: noteId, after: "." },
		]
	},
	explain: () => null,
	judge: () => ({ verdict: "exact" }),
}
const pack = (load: Pack["load"] = async () => deck): Pack => ({
	id: "fi",
	title: "Finnish",
	load,
	cards: finnishCards,
})

let worker: ReturnType<typeof fakeWorker>
let listeners: AbortController

beforeEach(() => {
	// Noon, so that no run crosses midnight. Only the clocks the app reads are
	// faked: the storage and `vi.waitFor` keep their real timers.
	vi.useFakeTimers({
		toFake: ["Date", "performance"],
		now: new Date(2026, 5, 15, 12),
	})
	worker = fakeWorker()
	vi.stubGlobal("indexedDB", new IDBFactory())
	vi.stubGlobal("localStorage", memoryStorage())
	vi.stubGlobal("fetch", worker.fetch)
	history.replaceState(null, "")
	document.documentElement.className = ""
	document.body.innerHTML = `<main id="app"></main><div id="live"></div>`
	// The app lives as long as its page: end it with the test.
	listeners = new AbortController()
	for (const target of [window, document]) {
		const add = target.addEventListener.bind(target)
		vi.spyOn(target, "addEventListener").mockImplementation(
			(type: string, listener: unknown) =>
				add(type, listener as EventListener, { signal: listeners.signal }),
		)
	}
})
afterEach(() => {
	listeners.abort()
	vi.useRealTimers()
	vi.restoreAllMocks()
	vi.unstubAllGlobals()
})

const $ = <E extends HTMLElement>(selector: string) =>
	document.querySelector<E>(selector)
const page = () => $("#app")!.textContent!
const live = () => $("#live")!.textContent!
const button = (label: string) => {
	const found = [...document.querySelectorAll("button")].find(
		({ textContent, ariaLabel }) =>
			textContent?.includes(label) || ariaLabel?.includes(label),
	)
	if (!found) throw new Error(`no « ${label} » in: ${page()}`)
	return found
}
/** Returns whether the browser may still act on the key. */
const press = (key: string, options: KeyboardEventInit = {}) =>
	document.activeElement!.dispatchEvent(
		new KeyboardEvent("keydown", {
			key,
			bubbles: true,
			cancelable: true,
			...options,
		}),
	)
const show = (state: "hidden" | "visible") => {
	vi.spyOn(document, "visibilityState", "get").mockReturnValue(state)
	document.dispatchEvent(new Event("visibilitychange"))
}
/** Storage that refuses everything, until the returned function is called. */
function blockStorage() {
	const stored = globalThis.indexedDB
	vi.stubGlobal("indexedDB", {
		open: () => {
			throw new Error("blocked")
		},
	})
	return () => vi.stubGlobal("indexedDB", stored)
}
const answersToday = async () =>
	(await readLog()).filter(({ day }) => day === today())
/** The page ignores a tap that comes too soon after a change. */
const settle = () => vi.advanceTimersByTime(SETTLE_MS)
/**
 * Real time for the app to act on what its storage or the server answered,
 * before asserting what it must not do.
 */
const reaction = () => new Promise((resolve) => setTimeout(resolve, 50))
const answer = (text: string) => {
	const field = $<HTMLInputElement>(".field")!
	field.value = text
	field.dispatchEvent(new Event("input", { bubbles: true }))
	field.form!.requestSubmit()
}

/** What a screen reader adds to the field's name. */
const fieldDescription = () =>
	$(".field")!
		.getAttribute("aria-describedby")!
		.split(" ")
		.map((id) => $(`#${id}`)!.textContent)
		.join(" ")
/** A phone, for the page. */
const onTouchScreen = () => {
	const real = globalThis.matchMedia
	vi.stubGlobal("matchMedia", (query: string) =>
		query === "(pointer: coarse)" ? { matches: true } : real(query),
	)
}

function silentPlayer(sound: Sound = "idle") {
	let onChange: (sound: Sound) => void = () => {}
	const player = {
		sound,
		unlock: vi.fn(),
		preload: vi.fn(),
		play: vi.fn(async () => {}),
		stop: vi.fn(),
	} satisfies Player
	return {
		player,
		factory: (listener: typeof onChange) => {
			onChange = listener
			return player
		},
		become(next: Sound) {
			player.sound = next
			onChange(next)
		},
	}
}

async function open({
	load,
	others = [],
}: { load?: Pack["load"]; others?: Pack[] } = {}) {
	const audio = silentPlayer()
	await startApp($("#app")!, $("#live")!, {
		packs: [pack(load), ...others],
		player: audio.factory,
	})
	return audio
}

const signIn = () => localStorage.setItem("mind-sync-token", worker.token)
const passYesterday = (...types: ("listen" | "write")[]) =>
	appendEntries(
		["tuuli", "talo"].flatMap((note) =>
			types.map((type) => review(yesterday(), { note, type })),
		),
	)

describe("the password", () => {
	it("stands between the first tap and the first card", async () => {
		const { player } = await open()
		button("Finnish").click()
		expect(player.unlock).toHaveBeenCalledOnce()
		// happy-dom does not act on it; browsers focus the close button without.
		expect($("#password")!.hasAttribute("autofocus")).toBe(true)

		const submit = () => $<HTMLFormElement>("dialog form")!.requestSubmit()
		submit()
		expect($(".note")!.textContent).toBe("Type your password first.")

		$<HTMLInputElement>("#password")!.value = "nope"
		submit()
		await vi.waitFor(() =>
			expect($(".note")!.textContent).toBe("Wrong password. Try again."),
		)
		$<HTMLInputElement>("#password")!.value = "secret"
		submit()
		await vi.waitFor(() => expect($(".lesson")).not.toBeNull())
		expect($("dialog")).toBeNull()
		expect(player.play).toHaveBeenCalledExactlyOnceWith("/tuuli.m4a")
	})

	it("says when the server cannot be reached", async () => {
		await open()
		vi.stubGlobal("fetch", async () => {
			throw new TypeError("offline")
		})
		button("Finnish").click()
		$<HTMLInputElement>("#password")!.value = "secret"
		$<HTMLFormElement>("dialog form")!.requestSubmit()
		await vi.waitFor(() =>
			expect($(".note")!.textContent).toMatch(/^Couldn’t reach the server/),
		)
		button("Continue")
	})

	it("starts from what the other devices did", async () => {
		worker.insert(
			...["tuuli", "talo"].map((note) =>
				review(yesterday(), { note, type: "listen" }),
			),
		)
		await open()
		button("Finnish").click()
		$<HTMLInputElement>("#password")!.value = "secret"
		$<HTMLFormElement>("dialog form")!.requestSubmit()
		await vi.waitFor(() => expect($(".lesson")).not.toBeNull())
		expect(page()).toContain("Write")
	})
})

describe("a lesson", () => {
	it("runs on the keyboard alone, and ends at home with all of it saved", async () => {
		signIn()
		await passYesterday("listen")
		await open()
		button("Finnish").click()
		expect(page()).toContain("<b>tuuli</b>")
		expect(document.activeElement).toBe($(".field"))
		expect(button("I don’t know").textContent).toContain("Enter")

		settle()
		answer("tuli")
		expect(live()).toBe("You wrote tuli.Answer tuuli")
		settle()
		press("r")
		expect(page()).toContain("<b>talo</b>")
		settle()
		answer("<i>talo")
		expect($(".cut")!.textContent).toBe("<i>")
		settle()
		document.activeElement!.closest("form")!.requestSubmit()
		settle()
		answer("Talo")
		expect(live()).toBe("Right.talo")
		expect($(".reply i")!.textContent).toBe("talo")
		settle()
		document.activeElement!.closest("form")!.requestSubmit()

		await vi.waitFor(() => expect($(".home")).not.toBeNull())
		await vi.waitFor(() => expect(worker.rows).toHaveLength(6))
		expect(await answersToday()).toHaveLength(4)
	})

	it.each(["write", "cloze"] as const)(
		"says how to word a %s answer, until the card is over",
		async (type) => {
			signIn()
			await passYesterday(
				"listen",
				...(type === "cloze" ? ["write" as const] : []),
			)
			const cue = "starting with minulla"
			const cued: FinnishDeck = {
				...deck,
				exercises: (noteId, asked) =>
					deck
						.exercises(noteId, asked)
						.map((exercise) =>
							exercise.type === type ? { ...exercise, cue } : exercise,
						),
			}
			await open({ load: async () => cued })
			button("Finnish").click()
			for (let card = 0; card < 4 && !page().includes(cue); card++) {
				settle()
				answer("x")
				settle()
				press("r")
			}
			expect(fieldDescription()).toMatch(/<\/b> starting with minulla/)
			settle()
			answer("x")
			expect(live()).toContain("You wrote x.")
			expect($(".given")!.textContent).toContain(cue)
		},
	)

	it("reads out the sentence around a gap, whatever is typed in it", async () => {
		signIn()
		await passYesterday("listen", "write")
		const hinted: FinnishDeck = {
			...deck,
			exercises: (noteId, asked) =>
				deck
					.exercises(noteId, asked)
					.map((exercise) =>
						exercise.type === "cloze"
							? { ...exercise, hint: "tuuli" }
							: exercise,
					),
		}
		await open({ load: async () => hinted })
		button("Finnish").click()
		$<HTMLInputElement>(".field")!.value = "tuu"
		expect(fieldDescription()).toBe("<b>tuuli</b> On gap (tuuli).")
		// The card already shows the sentence, around the field.
		expect($<HTMLElement>("#sentence")!.hidden).toBe(true)
	})

	it("keeps a correction without a sound on screen when Space is pressed", async () => {
		signIn()
		await passYesterday("listen")
		await open()
		// At home, Space opens the pack like any button.
		expect(press(" ")).toBe(true)
		button("Finnish").click()
		settle()
		answer("x")
		expect(document.activeElement).toBe(button("Next"))
		expect(press(" ")).toBe(false)
		expect(live()).toContain("You wrote x.")
		press("Tab")
		expect(press(" ")).toBe(true)
	})

	it("keeps a phone's keyboard open, and types the letters it lacks", async () => {
		onTouchScreen()
		signIn()
		await passYesterday("listen")
		await open()
		button("Finnish").click()
		const field = $<HTMLInputElement>(".field")!
		field.value = "tli"
		field.setSelectionRange(1, 1)
		button("ä").click()
		expect(field.value).toBe("täli")
		expect(document.activeElement).toBe(field)
		settle()
		field.form!.requestSubmit()
		expect(live()).toContain("You wrote täli.")
		expect(document.activeElement!.matches("input")).toBe(true)
	})

	it("hides nothing when a clip is missing, and can go on without it", async () => {
		signIn()
		const audio = await open()
		button("Finnish").click()
		audio.become("failed")
		expect($(".says")!.textContent).toBe("The sound didn’t play.")
		audio.become("idle")
		settle()
		button("Next").click()
		settle()
		button("Next").click()
		audio.become("failed")
		expect(page()).toContain("Try again, or read it instead.")
		settle()
		button("Read it instead").click()
		expect(press(" ")).toBe(false)
		expect($(".stage")!.textContent).toBe("tuuli")
		settle()
		button("Show the answer").click()
		press("Enter")
		expect($("[role=group]")!.getAttribute("aria-label")).toBe(
			"Did you know it?",
		)
	})

	it("stops on an answer it could not store, and stores that same one", async () => {
		signIn()
		await passYesterday("listen")
		await open()
		button("Finnish").click()
		const unblock = blockStorage()
		settle()
		answer("tuuli")
		await vi.waitFor(() =>
			expect(page()).toContain("This answer wasn’t saved."),
		)
		expect(press(" ")).toBe(false)
		button("Try again").click()
		settle()
		await reaction()
		expect(page()).toContain("This answer wasn’t saved.")
		// The connection has its own line, but not on this screen.
		const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false)
		dispatchEvent(new Event("offline"))
		expect($(".says")!.textContent).toBe("")
		online.mockReturnValue(true)
		dispatchEvent(new Event("online"))
		unblock()
		button("Try again").click()
		await vi.waitFor(() => expect(live()).toBe("Right.tuuli"))
		expect(await answersToday()).toMatchObject([
			{ answer: "tuuli", grade: "good" },
		])
	})

	it("does not take a second tap on « Try again » for the card behind it", async () => {
		signIn()
		await passYesterday("listen")
		await open()
		button("Finnish").click()
		const unblock = blockStorage()
		settle()
		answer("x")
		await vi.waitFor(() =>
			expect(page()).toContain("This answer wasn’t saved."),
		)
		settle()
		unblock()
		button("Try again").click()
		await vi.waitFor(() => expect(live()).toContain("You wrote x."))
		button("Next").click()
		expect(live()).toContain("You wrote x.")
	})

	it("still stores and sends an answer left behind on that screen", async () => {
		signIn()
		await passYesterday("listen")
		await open()
		button("Finnish").click()
		const unblock = blockStorage()
		settle()
		answer("tuuli")
		await vi.waitFor(() =>
			expect(page()).toContain("This answer wasn’t saved."),
		)
		press("Escape")
		dispatchEvent(new PopStateEvent("popstate"))
		await vi.waitFor(() => expect($(".home")).not.toBeNull())
		unblock()
		show("hidden")
		await vi.waitFor(() => expect(worker.rows).toHaveLength(3))
		expect(await answersToday()).toHaveLength(1)
	})

	it("leaves an open card alone when another device's answers arrive", async () => {
		signIn()
		await passYesterday("listen")
		await open()
		button("Finnish").click()
		$<HTMLInputElement>(".field")!.value = "tuu"
		worker.insert(review(yesterday(), { note: "talo", type: "write" }))
		show("visible")
		await vi.waitFor(async () => expect(await readLog()).toHaveLength(3))
		await reaction()
		expect($<HTMLInputElement>(".field")!.value).toBe("tuu")
	})

	it("ignores a held Enter, and stops the sound of the card it leaves", async () => {
		signIn()
		const { player } = await open()
		button("Finnish").click()
		expect(press("Enter", { repeat: true })).toBe(false)
		expect(press("Enter")).toBe(true)
		player.stop.mockClear()
		settle()
		button("Next").click()
		expect(player.stop).toHaveBeenCalledOnce()
	})

	it("plays a listen card by itself, then again with Space", async () => {
		signIn()
		const { player } = await open()
		button("Finnish").click()
		expect($(".given [lang=fi]")!.textContent).toBe("tuuli")
		for (let card = 0; card < 2; card++) {
			settle()
			player.play.mockClear()
			button("Next").click()
		}
		button("Show the answer")
		expect(player.play).toHaveBeenCalledExactlyOnceWith("/tuuli.m4a")
		press(" ")
		expect(player.play).toHaveBeenCalledTimes(2)
		expect(player.play).toHaveBeenLastCalledWith("/tuuli.m4a")
	})

	it("says the name of a photo when it is new, and not when it asks for it", async () => {
		signIn()
		const photo = {
			picture: { src: "/tuuli.webp", ratio: 1.5, alt: "", credit: "" },
			example: { fi: "Kova tuuli!", en: "A strong wind!" },
			audio: "/tuuli.m4a",
		}
		const { player } = await open({
			load: async () => ({
				...deck,
				notes: [
					{ id: "tuuli", rank: 1, types: ["write"], introduced: ["write"] },
				],
				exercises: (...card) =>
					deck
						.exercises(...card)
						.map((exercise) => ({ ...exercise, ...photo })),
			}),
		})
		button("Finnish").click()
		expect(player.play).toHaveBeenCalledExactlyOnceWith("/tuuli.m4a")
		settle()
		button("Next").click()
		button("I don’t know")
		expect(player.play).toHaveBeenCalledOnce()
	})

	it("takes what was heard, shows it against the answer, and grades on the meaning", async () => {
		signIn()
		await open()
		button("Finnish").click()
		for (let card = 0; card < 2; card++) {
			settle()
			button("Next").click()
		}
		const field = $<HTMLInputElement>(".field")!
		expect(document.activeElement).toBe(field)
		expect(field.getAttribute("aria-label")).toBe("What you heard in Finnish")
		expect(page()).not.toContain("tuuli")
		settle()
		answer("tuli")
		expect($(".given [lang=fi]")!.textContent).toBe("tuuli")
		expect($(".given u")!.textContent).toBe("u")
		expect($(".given i")).toBeNull()
		expect(live()).toContain("You wrote tuli.")
		settle()
		press("2")
		await vi.waitFor(async () =>
			expect(await answersToday()).toMatchObject([
				{ type: "listen", grade: "good", answer: "tuli" },
			]),
		)
	})

	it("shows the answer of a listen card with nothing typed", async () => {
		signIn()
		await open()
		button("Finnish").click()
		for (const label of ["Next", "Next", "Show the answer"]) {
			settle()
			button(label).click()
		}
		expect($(".given [lang=fi]")!.textContent).toBe("tuuli")
		expect(live()).not.toContain("You wrote")
		expect($(".tick")).toBeNull()
		settle()
		press("1")
		await vi.waitFor(async () => {
			const answers = await answersToday()
			expect(answers).toMatchObject([{ type: "listen", grade: "again" }])
			expect(answers[0]).not.toHaveProperty("answer")
		})
	})

	it("ticks what was heard right, whatever its capitals and full stop", async () => {
		signIn()
		await open()
		button("Finnish").click()
		for (let card = 0; card < 2; card++) {
			settle()
			button("Next").click()
		}
		settle()
		answer("Tuuli.")
		expect($(".given .tick")).not.toBeNull()
		expect($(".given i")!.textContent).toBe("tuuli")
		expect(live()).toMatch(/^Right\. tuuli/)
		expect(live()).not.toContain("You wrote")
	})

	it("types a space in what was heard, once there is something to follow", async () => {
		signIn()
		const { player } = await open()
		button("Finnish").click()
		for (let card = 0; card < 2; card++) {
			settle()
			button("Next").click()
		}
		player.play.mockClear()
		expect(press(" ")).toBe(false)
		expect(player.play).toHaveBeenCalledOnce()
		const field = $<HTMLInputElement>(".field")!
		field.value = "tuuli"
		field.dispatchEvent(new Event("input", { bubbles: true }))
		expect(press(" ")).toBe(true)
		expect(player.play).toHaveBeenCalledOnce()
	})

	it("plays a sentence of a word heard twice, and asks whether it was understood", async () => {
		signIn()
		await appendEntries(
			[-90, -60].map((days) =>
				review(addDays(today(), days), {
					note: "tuuli",
					type: "listen",
					variant: "entry",
				}),
			),
		)
		const spoken: FinnishDeck = {
			...deck,
			exercises(noteId, type) {
				const [word, ...others] = deck.exercises(noteId, type)
				if (word.type !== "listen") return [word, ...others]
				const sentence = {
					...word,
					variant: "s1",
					tier: 3,
					audio: `/${noteId}-s1.m4a`,
					fi: `On ${noteId}.`,
					en: "It is so.",
					word: { fi: word.fi, en: "the word" },
				}
				return [word, sentence]
			},
		}
		const { player } = await open({ load: async () => spoken })
		button("Finnish").click()
		expect(player.preload).toHaveBeenCalledWith(
			expect.arrayContaining(["/tuuli-s1.m4a", "/tuuli.m4a"]),
		)
		// The other note is new, and shown first.
		settle()
		player.play.mockClear()
		button("Next").click()
		expect(player.play).toHaveBeenCalledExactlyOnceWith("/tuuli-s1.m4a")
		settle()
		answer("on tuuli")
		expect($(".given [lang=fi]")!.textContent).toBe("On tuuli.")
		expect(page()).toContain("the word")
		expect($("[role=group]")!.getAttribute("aria-label")).toBe(
			"Did you understand it?",
		)
		settle()
		press("1")
		await vi.waitFor(async () =>
			expect(await answersToday()).toMatchObject([
				{ note: "tuuli", variant: "s1", grade: "again", answer: "on tuuli" },
			]),
		)
	})

	it("adds to a correction the one line the pack is certain of", async () => {
		signIn()
		const explained: FinnishDeck = {
			...deck,
			explain: (typed) =>
				typed === "talo"
					? { kind: "word", fi: "talo", en: "<b>house</b>." }
					: null,
		}
		await open({ load: async () => explained })
		button("Finnish").click()
		for (let card = 0; card < 2; card++) {
			settle()
			button("Next").click()
		}
		settle()
		answer("talo")
		expect($(".why")!.textContent).toBe("talo means <b>house</b>.")
		expect(live()).toContain("talo means <b>house</b>.")
		settle()
		press("2")
		settle()
		answer("talu")
		expect(live()).toContain("You wrote talu.")
		expect($(".why")).toBeNull()
	})

	it("names the form that was written, and the one that was asked", async () => {
		signIn()
		await passYesterday("listen")
		const explain: FinnishDeck["explain"] = (typed) =>
			typed !== "talo"
				? null
				: {
						kind: "form",
						fi: "talo",
						typedForm: "the basic form",
						answerForm: "the partitive",
					}
		await open({ load: async () => ({ ...deck, explain }) })
		button("Finnish").click()
		settle()
		answer("talo")
		const line = "talo is the basic form. The answer is the partitive."
		expect($(".why")!.textContent).toBe(line)
		expect(live()).toContain(line)
	})

	it("holds a phone's keyboard open on the answer, with the keys still the card's", async () => {
		onTouchScreen()
		signIn()
		const { player } = await open()
		button("Finnish").click()
		for (let card = 0; card < 2; card++) {
			settle()
			button("Next").click()
		}
		settle()
		answer("tuli")
		const keeper = document.activeElement as HTMLInputElement
		expect(keeper.matches("input")).toBe(true)
		expect(keeper.getAttribute("aria-label")).toBe("Did you know it?")
		expect(keeper.getAttribute("enterkeyhint")).toBe("next")
		player.play.mockClear()
		expect(press(" ")).toBe(false)
		expect(player.play).toHaveBeenCalledOnce()
		settle()
		press("2")
		await vi.waitFor(async () =>
			expect(await answersToday()).toMatchObject([{ grade: "good" }]),
		)
	})

	it("goes on from a correction with the Enter and R of a phone's keyboard", async () => {
		onTouchScreen()
		signIn()
		await passYesterday("listen")
		await open()
		button("Finnish").click()
		settle()
		answer("x")
		expect(document.activeElement!.getAttribute("enterkeyhint")).toBe("next")
		settle()
		expect(press("r")).toBe(false)
		await vi.waitFor(async () => expect(await readLog()).toHaveLength(4))
		expect(page()).toContain("<b>talo</b>")
		settle()
		answer("x")
		settle()
		expect(press("Enter")).toBe(false)
		await vi.waitFor(() => expect(live()).not.toContain("You wrote"))
	})

	it.each([
		["1", { key: "&", code: "Digit1" }, "again"],
		["2", { key: "é", code: "Digit2" }, "good"],
	])(
		"grades with %s, even on a keyboard that shifts its digits",
		async (_, { key, code }, grade) => {
			signIn()
			await open()
			button("Finnish").click()
			for (const label of ["Next", "Next", "Show the answer"]) {
				settle()
				button(label).click()
			}
			settle()
			press(key, { code })
			await vi.waitFor(async () =>
				expect(await answersToday()).toMatchObject([{ grade }]),
			)
		},
	)

	it("takes Enter for « Got it », once it is let go", async () => {
		signIn()
		await open()
		button("Finnish").click()
		for (const label of ["Next", "Next", "Show the answer"]) {
			settle()
			button(label).click()
		}
		settle()
		expect(button("Got it").textContent).toBe("Got itEnter")
		expect(press("Enter", { repeat: true })).toBe(false)
		expect(page()).toContain("Got it")
		// The sound was replayed with the mouse, which leaves its button focused.
		$<HTMLElement>("button.ear")!.focus()
		expect(press("Enter")).toBe(false)
		await vi.waitFor(async () =>
			expect(await answersToday()).toMatchObject([
				{ type: "listen", grade: "good" },
			]),
		)
	})

	it("goes silent when it is hidden or left", async () => {
		signIn()
		const { player } = await open()
		button("Finnish").click()
		player.stop.mockClear()
		show("hidden")
		expect(player.stop).toHaveBeenCalledOnce()
		show("visible")
		player.stop.mockClear()
		dispatchEvent(new PopStateEvent("popstate"))
		expect(player.stop).toHaveBeenCalledOnce()
		await vi.waitFor(() => expect($(".home")).not.toBeNull())
	})

	it("goes on with Enter after a click took the focus away", async () => {
		signIn()
		await open()
		button("Finnish").click()
		settle()
		$(".ear")!.focus()
		press("Enter")
		expect(page()).toContain("talo")
		settle()
		;(document.activeElement as HTMLElement).blur()
		press("Enter")
		expect(page()).toContain("Show the answer")
	})

	it("goes back only once, however often it is left", async () => {
		signIn()
		await open()
		const back = vi.spyOn(history, "back").mockImplementation(() => {})
		button("Finnish").click()
		press("Escape")
		press("Escape")
		expect(back).toHaveBeenCalledOnce()
	})

	it("keeps the answer being typed when the connection drops", async () => {
		signIn()
		await passYesterday("listen")
		await open()
		button("Finnish").click()
		$<HTMLInputElement>(".field")!.value = "tuu"
		vi.spyOn(navigator, "onLine", "get").mockReturnValue(false)
		dispatchEvent(new Event("offline"))
		expect($(".says")!.textContent).toBe("Offline, answers saved")
		expect($<HTMLInputElement>(".field")!.value).toBe("tuu")
	})

	it("starts over with the new day's cards after a night in the background", async () => {
		signIn()
		await open()
		button("Finnish").click()
		vi.setSystemTime(Date.now() + 24 * 3_600_000)
		// One failed read must not take the lesson down.
		const unblock = blockStorage()
		document.dispatchEvent(new Event("visibilitychange"))
		await vi.waitFor(() =>
			expect($(".says")!.textContent).toBe("New day, new lesson"),
		)
		unblock()
	})

	it("closes with Escape, and with the browser's back", async () => {
		signIn()
		await open()
		// happy-dom has no history to go back through.
		const back = vi
			.spyOn(history, "back")
			.mockImplementation(
				() => void dispatchEvent(new PopStateEvent("popstate")),
			)
		const escape = () => press("Escape")
		for (const leave of [escape, () => history.back(), escape, escape]) {
			back.mockClear()
			button("Finnish").click()
			expect($(".lesson")).not.toBeNull()
			leave()
			expect(back).toHaveBeenCalledOnce()
			await vi.waitFor(() => expect($(".home")).not.toBeNull())
		}
	})
})

describe("a pack whose cards are fetched when it opens", () => {
	const lazy = (cards: Pack["cards"]): Pack => ({
		id: "geography",
		title: "Geography",
		load: async () => ({ ...deck, id: "geography", title: "Geography" }),
		cards,
	})

	it("opens once they are here, and can be asked again", async () => {
		signIn()
		const ready = finnishCards(deck)
		const cards = vi
			.fn<Pack["cards"]>()
			.mockImplementationOnce(() => Promise.reject(new Error("offline")))
			.mockReturnValueOnce(Promise.resolve(ready))
			.mockReturnValue(ready)
		await open({ others: [lazy(cards)] })
		button("Geography").click()
		await vi.waitFor(() => expect($("[role=alert]")).toBeTruthy())
		expect($(".lesson")).toBeNull()

		button("Try again").click()
		const again = await vi.waitFor(() => button("Geography"))
		again.click()
		await vi.waitFor(() => expect($(".lesson")).toBeTruthy())
	})

	it("leaves alone the lesson that was opened meanwhile", async () => {
		signIn()
		const { promise: late, resolve: arrive } = Promise.withResolvers<CardSet>()
		await open({ others: [lazy(() => late)] })
		button("Geography").click()
		button("Finnish").click()
		const lesson = $(".lesson")
		expect(lesson).toBeTruthy()
		arrive(finnishCards(deck))
		await reaction()
		expect($(".lesson")).toBe(lesson)
	})
})

describe("a blank of several words", () => {
	const SENTENCE = "Tuuli on kylmä."
	/** Each gap card asks for more than its word from the first review. */
	const grown = (
		judge: FinnishDeck["judge"],
		{ before = "", answer, after = "" }: Blank,
	): FinnishDeck => ({
		...deck,
		exercises: (noteId, type) => [
			...deck.exercises(noteId, type),
			...(type === "cloze"
				? [
						{
							noteId,
							type,
							variant: "s1.0-2",
							tier: 1,
							before,
							answer,
							after,
							en: `The ${noteId} is cold.`,
							own: "Tuuli",
						},
					]
				: []),
		],
		judge,
	})
	interface Blank {
		before?: string
		answer: string
		after?: string
	}
	async function write(
		typed: string,
		verdict: ReturnType<FinnishDeck["judge"]>,
		blank: Blank | string = SENTENCE,
	) {
		const asks = typeof blank === "string" ? { answer: blank } : blank
		signIn()
		await passYesterday("listen", "write")
		const judge = vi.fn<FinnishDeck["judge"]>(() => verdict)
		await open({ load: async () => grown(judge, asks) })
		button("Finnish").click()
		settle()
		const asked = page()
		const label = $(".field")!.getAttribute("aria-label")
		answer(typed)
		expect(judge).toHaveBeenCalledExactlyOnceWith(
			typed,
			expect.objectContaining({ answer: asks.answer }),
		)
		settle()
		return { asked, label }
	}
	const submit = () => $<HTMLFormElement>("form")!.requestSubmit()

	it("is the sentence to write, from its English, when nothing is left around it", async () => {
		const { asked, label } = await write("tuuli on kylmä", {
			verdict: "exact",
		})
		expect(asked).toContain("Write the sentence")
		expect(asked).toContain("The tuuli is cold.")
		expect(asked).not.toContain(SENTENCE)
		expect(label).toBe("The sentence in Finnish")
		expect(await answersToday()).toMatchObject([
			{ note: "tuuli", type: "cloze", variant: "s1.0-2", grade: "good" },
		])
	})

	it("shows a right sentence with its tick, whatever its punctuation", async () => {
		await write("tuuli, on kylmä", { verdict: "exact" })
		expect($(".tick")).not.toBeNull()
		expect($(".reply i")!.textContent).toBe(SENTENCE)
		expect($(".why")).toBeNull()
		expect(page()).toContain(SENTENCE)
		expect(page()).not.toContain("You wrote")
		expect(() => button("I was right")).toThrow()
	})

	it("passes with another right wording, and says why", async () => {
		await write("Se tuuli on kylmä", { verdict: "wording" })
		expect($(".why")!.textContent).toBe("Right too. The pronoun is optional.")
		expect($(".tick")).not.toBeNull()
		expect(live()).toContain("Right too. The pronoun is optional.")
		expect(await answersToday()).toMatchObject([
			{ grade: "good", answer: "Se tuuli on kylmä" },
		])
		submit()
		expect(page()).toContain("The talo is cold.")
	})

	it("passes when another word than the card's is off, and shows which", async () => {
		await write("Tuuli on kylma", {
			verdict: "word",
			slips: [{ typed: "kylma", answer: "kylmä", explanation: null }],
		})
		expect($(".why")!.textContent).toBe("The card’s word, Tuuli, is right.")
		expect($(".tick")).toBeNull()
		expect(page()).toContain(SENTENCE)
		expect(await answersToday()).toMatchObject([{ grade: "good" }])
		expect(() => button("I was right")).toThrow()
	})

	const marked = () =>
		Array.from($(".marked")!.querySelectorAll(".cut, .struck"), (mark) =>
			mark.textContent!.trim(),
		)

	it("marks neither a comma nor a pronoun the pack leaves to the writer", async () => {
		const sentence = "Joo, tuuli on kylmä."
		const verdict = {
			verdict: "word",
			slips: [{ typed: "kylma", answer: "kylmä", explanation: null }],
			pronouns: ["te"],
		} as const
		// Letter by letter, `te t` would be read as the surplus of `t|e t|uuli`.
		await write("Joo te tuuli on kylma", verdict, sentence)
		expect(marked()).toEqual(["aä"])
		expect($(".marked .ins")).toBeNull()
		expect($(".marked")!.textContent).toContain("Joo te tuuli on")
		expect($(".answer")!.textContent).toBe(`Answer ${sentence}`)
	})

	it("marks no comma either when the card's word was missed", async () => {
		const sentence = "Joo, tuuli on kylmä."
		const verdict = { verdict: "missed", explanation: null } as const
		await write("Joo tuulta on kylmä", verdict, sentence)
		expect(marked()).toEqual(["ti", "a"])
		expect($(".marked .ins")).toBeNull()
		expect($(".answer")!.textContent).toBe(`Answer ${sentence}`)
	})

	it("says what the other word was, when the pack is certain of it", async () => {
		await write("Tuuli ei kylmä", {
			verdict: "word",
			slips: [
				{
					typed: "ei",
					answer: "on",
					explanation: { kind: "word", fi: "ei", en: "no" },
				},
			],
		})
		expect($(".why")!.textContent).toBe("ei means no.")
	})

	it.each([
		["order", "Another order. Is it right?"],
		["sentence", "Another sentence. Is it right?"],
	] as const)("leaves another %s to the learner", async (why, line) => {
		await write("Kylmä on tuuli", { verdict: "open", why })
		expect($(".why")!.textContent).toBe(line)
		expect($("[role=group]")!.getAttribute("aria-label")).toBe(
			"Is your sentence right?",
		)
		// Enter must not answer for the learner: not as a key, not as a form.
		press("Enter")
		expect(page()).toContain(line)
		expect($("form")).toBeNull()
		settle()
		press("2")
		await vi.waitFor(async () =>
			// The store lists by id, which is random.
			expect(await answersToday()).toEqual(
				expect.arrayContaining([
					expect.objectContaining({ grade: "again", answer: "Kylmä on tuuli" }),
					expect.objectContaining({ kind: "correction", grade: "good" }),
				]),
			),
		)
		expect(page()).toContain("The talo is cold.")
	})

	it("comes back as a gap when the learner says it was missed", async () => {
		await write("Kylmä on tuuli", { verdict: "open", why: "order" })
		press("1")
		expect(page()).toContain("The talo is cold.")
		expect(await answersToday()).toMatchObject([{ grade: "again" }])
		settle()
		answer("Kylmä on talo")
		settle()
		press("2")
		await vi.waitFor(() => expect(page()).toContain("<b>tuuli</b>"))
		expect(page()).not.toContain("Write the sentence")
		// Nothing is left to land in the next test's storage.
		await vi.waitFor(async () => expect(await answersToday()).toHaveLength(3))
	})

	it("keeps the given words around it, asked and corrected", async () => {
		const { asked, label } = await write(
			"tuuli om",
			{
				verdict: "word",
				slips: [{ typed: "om", answer: "on", explanation: null }],
			},
			{ before: "Joo, ", answer: "tuuli on", after: " kylmä." },
		)
		expect(asked).toContain("Fill the")
		expect(asked).toContain("Joo,")
		expect(label).toBe("Your answer in Finnish")
		expect($(".answer")!.textContent).toBe("Answer Joo, tuuli on kylmä.")
		expect($(".answer b")!.textContent).toBe("tuuli on")
		expect(marked()).toEqual(["mn"])
		expect($(".reply")!.textContent).toContain("Joo, ")
		expect($(".why")!.textContent).toBe("The card’s word, Tuuli, is right.")
	})

	it("marks nothing in the given words typed again", async () => {
		await write(
			"joo tuuli om kylmä",
			{
				verdict: "word",
				slips: [{ typed: "om", answer: "on", explanation: null }],
			},
			{ before: "Joo, ", answer: "tuuli on", after: " kylmä." },
		)
		expect(marked()).toEqual(["mn"])
		expect($(".reply")!.textContent).toContain("Joo, tuuli o")
	})

	it("corrects a miss of the card's word like a gap, with the pack's line", async () => {
		await write("Tuulta on kylmä", {
			verdict: "missed",
			explanation: {
				kind: "form",
				fi: "tuulta",
				typedForm: "the partitive",
				answerForm: "the basic form",
			},
		})
		expect($(".why")!.textContent).toBe(
			"tuulta is the partitive. The answer is the basic form.",
		)
		expect(await answersToday()).toMatchObject([{ grade: "again" }])
		expect(button("I was right")).not.toBeNull()
	})
})

describe("home after a lesson", () => {
	/** happy-dom has no history to go back through. */
	const leave = async () => {
		press("Escape")
		dispatchEvent(new PopStateEvent("popstate"))
		await vi.waitFor(() => expect($(".home [data-focus]")).not.toBeNull())
	}
	const earlierFire = () => $(".brazier svg")!.dataset.from

	it("lights the fire once, with the day's first answer", async () => {
		signIn()
		await passYesterday("listen")
		await open()
		expect(earlierFire()).toBeUndefined()

		button("Finnish").click()
		await leave()
		expect(earlierFire()).toBeUndefined()

		button("Finnish").click()
		settle()
		answer("tuuli")
		await vi.waitFor(async () => expect(await answersToday()).toHaveLength(1))
		await leave()
		expect(earlierFire()).toBe("full")

		button("Finnish").click()
		settle()
		answer("talo")
		await vi.waitFor(async () => expect(await answersToday()).toHaveLength(2))
		await leave()
		expect(earlierFire()).toBeUndefined()
	})

	it("leaves the fire to the device that lit it", async () => {
		await open()
		button("Finnish").click()
		$<HTMLInputElement>("#password")!.value = "secret"
		$<HTMLFormElement>("dialog form")!.requestSubmit()
		await vi.waitFor(() => expect($(".lesson")).not.toBeNull())
		worker.insert(review(today(), { note: "talo", type: "listen" }))
		show("visible")
		await vi.waitFor(async () => expect(await readLog()).toHaveLength(1))
		await leave()
		expect($(".brazier svg")!.dataset.state).toBe("full")
		expect(earlierFire()).toBeUndefined()
	})

	it("does not light a new day's fire with the answer of the day before", async () => {
		signIn()
		await passYesterday("listen")
		await open()
		button("Finnish").click()
		settle()
		answer("tuuli")
		await vi.waitFor(async () => expect(await answersToday()).toHaveLength(1))
		vi.setSystemTime(Date.now() + 24 * 3_600_000)
		worker.insert(review(today(), { note: "talo", type: "listen" }))
		show("visible")
		await vi.waitFor(async () => expect(await answersToday()).toHaveLength(1))
		await leave()
		expect($(".brazier svg")!.dataset.state).toBe("full")
		expect(earlierFire()).toBeUndefined()
	})

	it("reads out what is wrong as home opens", async () => {
		signIn()
		await passYesterday("listen")
		await open()
		button("Finnish").click()
		blockStorage()
		settle()
		answer("tuuli")
		await vi.waitFor(() =>
			expect(page()).toContain("This answer wasn’t saved."),
		)
		await leave()
		expect(live()).toMatch(/^Some answers aren’t saved yet/)
		expect(earlierFire()).toBeUndefined()
	})

	it("keeps the fire and the focus while a sync ends", async () => {
		signIn()
		await passYesterday("listen")
		await open()
		button("Finnish").click()
		await leave()
		const fire = $(".brazier svg")
		vi.stubGlobal("fetch", async () => {
			throw new TypeError("offline")
		})
		await appendEntries([
			review(today(), { note: "tuuli", type: "write", grade: "good" }),
		])
		dispatchEvent(new Event("online"))
		await vi.waitFor(() =>
			expect($(".status")!.textContent).toMatch(
				/^Some answers haven’t synced yet/,
			),
		)
		expect($(".pack b")!.textContent).toBe("1")
		expect(document.activeElement).toBe($("[data-pack]"))
		expect($(".brazier svg")!.dataset.state).toBe("full")
		expect($(".brazier svg")).toBe(fire)
	})

	it("holds the fire still while nobody is looking", async () => {
		await open()
		show("hidden")
		expect(document.documentElement.classList).toContain("is-paused")
		show("visible")
		expect(document.documentElement.classList).not.toContain("is-paused")
	})

	it("loads the cards again when asked", async () => {
		signIn()
		const load = vi.fn(async () => deck)
		load.mockRejectedValueOnce(new Error("offline"))
		await open({ load })
		expect(page()).toContain("The cards didn’t load.")
		button("Try again").click()
		await vi.waitFor(() => expect($("button[data-pack]")).not.toBeNull())
	})
})

describe("sync", () => {
	it("keeps the count of refused answers until someone can read it", async () => {
		signIn()
		await open()
		show("hidden")
		localStorage.setItem("mind-sync-abandoned", "2")
		const before = worker.requests.length
		dispatchEvent(new Event("online"))
		await vi.waitFor(() =>
			expect(worker.requests.length).toBeGreaterThan(before),
		)
		await reaction()
		expect(localStorage.getItem("mind-sync-abandoned")).toBe("2")
		show("visible")
		await vi.waitFor(() =>
			expect(localStorage.getItem("mind-sync-abandoned")).toBeNull(),
		)
	})

	it("tries again when the connection returns, or the page does", async () => {
		signIn()
		await open()
		for (const wake of [
			() => dispatchEvent(new Event("online")),
			() => show("visible"),
		]) {
			const before = worker.requests.length
			wake()
			await vi.waitFor(() =>
				expect(worker.requests.length).toBeGreaterThan(before),
			)
		}
	})

	it.each([
		["the server is down", true, "Some answers haven’t synced yet."],
		["there is no connection", false, "You’re offline."],
	])("says why answers wait when %s", async (_, onLine, reason) => {
		vi.spyOn(navigator, "onLine", "get").mockReturnValue(onLine)
		signIn()
		await passYesterday("listen")
		worker.answer = () => new Response("", { status: 500 })
		await open()
		await vi.waitFor(() => expect(page()).toContain(reason))
	})
})
