// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest"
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

function homeOf(
	packs: PackModel[],
	{
		fire = "full",
		notice = null,
	}: { fire?: FlameState; notice?: HomeNotice } = {},
) {
	const home = createHome(actions as HomeActions)
	document.body.append(home.element)
	const update = (next: PackModel[], shown: HomeNotice = notice) =>
		home.update({
			model: { fire, packs: next },
			notice: shown,
		})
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

	it.each([
		["full", ["full"]],
		["weakened", ["weakened"]],
		["embers", ["embers"]],
		["out", []],
	] as const)("draws only what belongs to %s", (fire, parts) => {
		homeOf([pack()], { fire })
		const drawn = [...document.querySelectorAll(".brazier [data-on]")]
		expect(drawn.map((part) => part.getAttribute("data-on"))).toEqual(parts)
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
