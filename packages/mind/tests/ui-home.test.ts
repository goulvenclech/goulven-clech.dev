// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import type { HomeNotice, PackModel } from "$src/client/home"
import { createHome, type HomeActions } from "$src/client/homeView"
import type { FlameState } from "$src/engine"

const pack = (changes: Partial<PackModel> = {}): PackModel => ({
	id: "fi",
	title: "Finnish",
	state: "ready",
	cardsLeft: 24,
	daysSinceLesson: 1,
	...changes,
})
const spanish = pack({ id: "es", title: "Spanish", cardsLeft: 30 })

let actions: { [Name in keyof HomeActions]: ReturnType<typeof vi.fn> }
beforeEach(() => {
	document.body.innerHTML = ""
	actions = { onOpen: vi.fn(), onReload: vi.fn(), onPassword: vi.fn() }
})
afterEach(() => vi.unstubAllGlobals())

function homeOf(
	packs: PackModel[],
	{
		fire = "full",
		notice = null,
	}: { fire?: FlameState; notice?: HomeNotice } = {},
) {
	const home = createHome(actions as HomeActions)
	document.body.append(home.element)
	const update = (
		next: PackModel[],
		shown: HomeNotice = notice,
		nextFire: FlameState = fire,
	) => home.update({ model: { fire: nextFire, packs: next }, notice: shown })
	update(packs)
	return { ...home, update }
}
const $ = <E extends HTMLElement>(selector: string) =>
	document.querySelector<E>(selector)

describe("the packs", () => {
	it("are one button each, whose name says it all", () => {
		homeOf([pack(), spanish])
		const names = [...document.querySelectorAll("button")].map((element) =>
			element.getAttribute("aria-label"),
		)
		expect(names).toEqual([
			"Finnish, 24 cards left today, last lesson yesterday",
			"Spanish, 30 cards left today, last lesson yesterday",
		])
		document.querySelectorAll("button")[1].click()
		expect(actions.onOpen).toHaveBeenCalledExactlyOnceWith("es")
	})

	it("are as thick as what is left, up to a full lesson", () => {
		const edgesAt = (cardsLeft: number): number => {
			homeOf([pack({ cardsLeft })])
			const drawn = $(".edges")!.style.boxShadow.match(/--edge\)/g) ?? []
			document.body.innerHTML = ""
			return drawn.length
		}
		const [last, ordinary, full, long] = [1, 70, 100, 144].map(edgesAt)
		expect(last).toBe(1)
		expect(ordinary).toBeGreaterThan(last)
		expect(full).toBeGreaterThan(ordinary)
		expect(long).toBe(full)
	})

	it("say nothing of a lesson that never was", () => {
		homeOf([pack({ cardsLeft: 1, daysSinceLesson: null })])
		expect($("button")!.getAttribute("aria-label")).toBe(
			"Finnish, 1 card left today",
		)
		expect($(".pack")!.textContent).toBe("Finnish1")
	})

	it("offer nothing to press once there is nothing to start", () => {
		homeOf([
			pack({ state: "done", cardsLeft: 0, daysSinceLesson: 0 }),
			pack({ id: "es", state: "idle", cardsLeft: 0, daysSinceLesson: 2 }),
			pack({ id: "sv", state: "loading", cardsLeft: 0 }),
		])
		expect($("button")).toBeNull()
		const [done, idle] = document.querySelectorAll(".pack")
		expect(done.textContent).toContain("Last lesson TodayDone for today")
		expect(done.querySelector("svg")).not.toBeNull()
		expect(idle.textContent).toContain("Last lesson 2 days agoNo cards today")
		expect(idle.querySelector("svg")).toBeNull()
	})

	it("give Enter to the first one with cards left", () => {
		homeOf([pack({ state: "done", cardsLeft: 0 }), spanish])
		expect($("[data-key=enter]")!.dataset.pack).toBe("es")
	})

	it("can be loaded again after a failure", () => {
		homeOf([pack({ state: "failed" })])
		expect($("[role=alert]")!.textContent).toBe("The cards didn’t load.")
		$("button")!.click()
		expect(actions.onReload).toHaveBeenCalledExactlyOnceWith("fi")
	})

	it("keep the focus when their numbers change", () => {
		const home = homeOf([pack(), spanish])
		home.focusPack("es")
		home.update([pack({ cardsLeft: 3 }), { ...spanish, cardsLeft: 4 }])
		expect(document.activeElement!.textContent).toContain("Spanish")
		expect(document.activeElement!.isConnected).toBe(true)
	})
})

describe("the fire", () => {
	it.each([
		["full", "The fire is burning"],
		["weakened", "The fire is low"],
		["embers", "Only embers are left"],
		["out", "The fire is out"],
	] as const)("says that it is %s", (fire, name) => {
		homeOf([pack()], { fire })
		expect($("[role=img]")!.getAttribute("aria-label")).toBe(name)
		expect($(".brazier svg")!.getAttribute("data-state")).toBe(fire)
	})

	const drawn = () => ({
		flame: $(".bz-fire")!.getAttribute("d") !== "",
		smoke: $(".bz-smoke")!.getAttribute("d") !== "",
	})

	it.each([
		["full", { flame: true, smoke: false }],
		["weakened", { flame: true, smoke: false }],
		["embers", { flame: false, smoke: true }],
		["out", { flame: false, smoke: false }],
	] as const)("shows its flames or its smoke when %s", (fire, parts) => {
		homeOf([pack()], { fire })
		expect(drawn()).toEqual(parts)
	})

	it("still burns for a moment when home, left open, finds it in embers", () => {
		const home = homeOf([pack()], { fire: "weakened" })
		home.update([pack()], null, "embers")
		expect($("[role=img]")!.getAttribute("aria-label")).toBe(
			"Only embers are left",
		)
		expect(drawn()).toEqual({ flame: true, smoke: false })
	})

	it("changes at once for those who asked for less motion", () => {
		vi.stubGlobal("matchMedia", (query: string) => ({
			matches: query === "(prefers-reduced-motion: reduce)",
		}))
		const home = homeOf([pack()], { fire: "weakened" })
		home.update([pack()], null, "embers")
		expect(drawn()).toEqual({ flame: false, smoke: true })
	})
})

describe("the notice", () => {
	it("is not there on an ordinary day", () => {
		homeOf([pack()])
		expect($(".status")!.textContent).toBe("")
	})

	it("counts the answers that will not sync", () => {
		homeOf([pack()], { notice: { kind: "abandoned", count: 3 } })
		expect($(".status")!.textContent).toBe(
			"3 answers couldn’t sync. They stay on this device only.",
		)
	})

	it("offers the password when sync is off", () => {
		homeOf([pack()], { notice: { kind: "locked" } })
		$(".status button")!.click()
		expect(actions.onPassword).toHaveBeenCalledOnce()
	})

	it("hands the focus to a pack when its button goes", () => {
		const home = homeOf([pack()], { notice: { kind: "locked" } })
		$(".status button")!.focus()
		home.update([pack()], null)
		expect(document.activeElement).toBe($(".pack"))
	})
})
