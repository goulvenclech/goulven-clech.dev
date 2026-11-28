// @vitest-environment happy-dom
import "fake-indexeddb/auto"
import { IDBFactory } from "fake-indexeddb"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { renderStats } from "$src/client/stats"
import { appendEntries } from "$src/logStore"
import type { StrengthEntry, WellnessEntry } from "$src/schemas"

const wellness = (
	date: string,
	metrics: { sleepHours?: number; steps?: number },
): WellnessEntry => ({
	kind: "wellness",
	schemaVersion: 1,
	id: crypto.randomUUID(),
	date,
	...metrics,
})

const strength = (date: string, kg: number): StrengthEntry => ({
	kind: "strength",
	schemaVersion: 1,
	id: crypto.randomUUID(),
	date,
	session: "strength-a",
	ref: "back-squat",
	set: 1,
	kg,
	reps: 5,
	rir: 2,
	unit: "reps",
})

const chart = (root: HTMLElement, label: string) =>
	root.querySelector(`svg[aria-label^="${label}"]`)

const chartPath = (
	root: HTMLElement,
	label: string,
): string | null | undefined =>
	chart(root, label)?.querySelector("path")?.getAttribute("d")

const panelOf = (root: HTMLElement, label: string) =>
	chart(root, label)?.closest("section")

beforeEach(() => {
	globalThis.indexedDB = new IDBFactory()
	vi.stubGlobal("fetch", () => Promise.reject(new Error("offline")))
})

afterEach(() => {
	vi.unstubAllGlobals()
	vi.useRealTimers()
})

it("groups sleep and steps under one wellness heading, before the 1RM", async () => {
	const root = document.createElement("div")
	document.body.replaceChildren(root)
	await renderStats(root)

	expect([...root.querySelectorAll("h2")].map((h) => h.textContent)).toEqual([
		"Adherence",
		"Wellness",
		"Estimated 1RM (Epley)",
		"Weekly tonnage",
	])
	expect(root.querySelector("section.panel p:last-child")?.textContent).toMatch(
		/^\d+ of the last \d+ scheduled sessions$/,
	)

	const wellness = [...root.querySelectorAll("h2")].find(
		(heading) => heading.textContent === "Wellness",
	)!.nextElementSibling!
	expect(wellness.textContent).toContain("No sleep logged yet.")
	expect(wellness.textContent).toContain("No steps logged yet.")
})

it("frames wellness on 5–9 h and 5000–9000 steps, captioned per metric", async () => {
	vi.useFakeTimers({ toFake: ["Date"] })
	vi.setSystemTime(new Date("2026-08-19T10:00:00Z"))
	await appendEntries([
		wellness("2026-08-17", { sleepHours: 6, steps: 6000 }),
		wellness("2026-08-18", { sleepHours: 7, steps: 7000 }),
	])

	const root = document.createElement("div")
	document.body.replaceChildren(root)
	await renderStats(root, false)

	expect(chartPath(root, "Sleep")).toBe("M271.8 45.0 L282.0 32.0")
	expect(chartPath(root, "Steps")).toBe("M271.8 45.0 L282.0 32.0")

	expect(panelOf(root, "Sleep")?.textContent).toContain(
		"average sleep per night",
	)
	expect(panelOf(root, "Steps")?.textContent).toContain("average steps per day")
	expect(panelOf(root, "Sleep")?.querySelector("p.numeric")?.textContent).toBe(
		"6 h 30",
	)
	expect(panelOf(root, "Steps")?.querySelector("p.numeric")?.textContent).toBe(
		"6500",
	)
})

it("leaves the 1RM trend on its own scale, over 28 weeks", async () => {
	vi.useFakeTimers({ toFake: ["Date"] })
	vi.setSystemTime(new Date("2026-08-19T10:00:00Z"))
	await appendEntries([strength("2026-08-12", 75), strength("2026-08-19", 80)])

	const root = document.createElement("div")
	document.body.replaceChildren(root)
	await renderStats(root, false)

	expect(chartPath(root, "Estimated one-rep max")).toBe(
		"M271.8 58.0 L282.0 6.0",
	)
	expect(chart(root, "Estimated one-rep max")?.getAttribute("aria-label")).toBe(
		"Estimated one-rep max for Back squat, best per week over 28 weeks",
	)
})

it("draws a strength cell per scheduled day, captioned from the log's start", async () => {
	vi.useFakeTimers({ toFake: ["Date"] })
	vi.setSystemTime(new Date("2026-08-19T10:00:00Z"))
	// Mondays attended, the Friday between them missed.
	await appendEntries([strength("2026-08-10", 80), strength("2026-08-17", 82)])

	const root = document.createElement("div")
	document.body.replaceChildren(root)
	await renderStats(root, false)

	const grid = root.querySelector('[aria-label^="Scheduled strength sessions"]')
	expect(grid?.getAttribute("aria-label")).toBe(
		"Scheduled strength sessions over the last 26 weeks: 2 done, 1 missed",
	)
	expect(grid?.children).toHaveLength(52)
	expect(grid?.closest("section")?.textContent).toContain(
		"2 of 3 strength sessions since Mon 10 Aug",
	)
})

it("bridges a missed week with a dotted line under the trend", async () => {
	vi.useFakeTimers({ toFake: ["Date"] })
	vi.setSystemTime(new Date("2026-08-19T10:00:00Z"))
	await appendEntries([strength("2026-08-03", 80), strength("2026-08-17", 85)])

	const root = document.createElement("div")
	document.body.replaceChildren(root)
	await renderStats(root, false)

	const bridge = chart(
		root,
		"Estimated one-rep max for Back squat",
	)?.querySelector("path[stroke-dasharray]")
	expect(bridge?.getAttribute("d")).toMatch(/^M[\d.]+ [\d.]+ L282\.0 [\d.]+$/)
})

it("columns the weekly tonnage, headed by the average of the counted weeks", async () => {
	vi.useFakeTimers({ toFake: ["Date"] })
	vi.setSystemTime(new Date("2026-08-19T10:00:00Z"))
	// 2026-W32 at 80 × 5, a quiet W33, then W34 at 82 × 5.
	await appendEntries([strength("2026-08-03", 80), strength("2026-08-17", 82)])

	const root = document.createElement("div")
	document.body.replaceChildren(root)
	await renderStats(root, false)

	const panel = panelOf(root, "Weekly tonnage in kg")
	expect(chart(root, "Weekly tonnage in kg")?.getAttribute("aria-label")).toBe(
		"Weekly tonnage in kg over 28 weeks",
	)
	expect(panel?.querySelector("p.numeric")?.textContent).toBe("270 kg")
	expect(panel?.textContent).toContain(
		"average per tracked week · this week 410 kg",
	)
	const bars = [...(panel?.querySelectorAll("rect") ?? [])]
	expect(bars.map((bar) => bar.querySelector("title")?.textContent)).toEqual([
		"2026-W32: 400 kg",
		"2026-W33: 0 kg",
		"2026-W34: 410 kg",
	])
	expect(bars.at(-1)?.getAttribute("class")).toBe("fill-primary")
	expect(panel?.querySelector("path[stroke-dasharray]")).not.toBeNull()
})

it("says no sets are logged when the tonnage has no counted week", async () => {
	const root = document.createElement("div")
	document.body.replaceChildren(root)
	await renderStats(root, false)

	const tonnage = [...root.querySelectorAll("h2")].find(
		(heading) => heading.textContent === "Weekly tonnage",
	)!.nextElementSibling
	expect(tonnage?.textContent).toBe("No sets logged yet.")
})
