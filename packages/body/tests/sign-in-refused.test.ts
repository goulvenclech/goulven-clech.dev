// @vitest-environment happy-dom
import "fake-indexeddb/auto"
import { IDBFactory } from "fake-indexeddb"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { renderLog } from "$src/client/log"
import { renderToday } from "$src/client/today"
import { appendEntries, pendingCount } from "$src/logStore"
import type { LogEntry } from "$src/schemas"
import { memoryStorage } from "./memoryStorage"
import { memoryWorker, storeEntries } from "./memoryWorker"
import { settle } from "./settle"

/** Saturday: the weekly plan schedules Cardio. */
const SATURDAY = "2026-08-22"

const workout = (id: number, name: string): LogEntry => ({
	kind: "conditioning",
	schemaVersion: 1,
	id: `00000000-0000-4000-8000-${String(id).padStart(12, "0")}`,
	date: SATURDAY,
	category: "Cardio",
	workout: name,
	level: 3,
	sets: 5,
})

const screens = [
	["Today", renderToday],
	["Log", renderLog],
] as const

let worker: ReturnType<typeof memoryWorker>

beforeEach(() => {
	globalThis.indexedDB = new IDBFactory()
	vi.stubGlobal("localStorage", memoryStorage())
	localStorage.setItem("body-sync-token", "stale-token")
	worker = memoryWorker()
	vi.stubGlobal("fetch", worker.fetch)
	// Fake only Date so IndexedDB's real timers still run.
	vi.useFakeTimers({ toFake: ["Date"] })
	vi.setSystemTime(new Date(`${SATURDAY}T10:00:00Z`))
})

afterEach(() => {
	vi.useRealTimers()
	vi.unstubAllGlobals()
})

async function open(
	screen: (root: HTMLElement) => Promise<void>,
): Promise<HTMLElement> {
	const root = document.createElement("div")
	// Connected: a detached form never submits.
	document.body.replaceChildren(root)
	await screen(root)
	await settle(worker.requests)
	return root
}

const alertsIn = (root: ParentNode) =>
	[...root.querySelectorAll("[role=alert]")]
		.map((node) => node.textContent)
		.join(" ")

const buttonLabelled = (root: ParentNode, label: string) =>
	[...root.querySelectorAll("button")].find(
		(button) => button.textContent === label && !button.closest("dialog"),
	)

const openDialog = (root: ParentNode) =>
	[...root.querySelectorAll("dialog")].find((dialog) => dialog.open)!

const submit = (dialog: HTMLDialogElement) =>
	dialog.querySelector<HTMLButtonElement>("button[type=submit]")!.click()

describe.each(screens)("the %s screen", (_, screen) => {
	it("says so while entries wait, again on the next visit, and sends them after a sign-in", async () => {
		await appendEntries([workout(1, "intervals")])
		await open(screen)
		const root = await open(screen)
		expect(alertsIn(root)).toContain("Some entries haven't synced.")

		buttonLabelled(root, "Enable sync")!.click()
		const dialog = openDialog(root)
		dialog.querySelector<HTMLInputElement>("input[type=password]")!.value =
			worker.backend.password
		submit(dialog)
		await settle(worker.requests)

		expect(await pendingCount()).toBe(0)
		expect(alertsIn(root)).not.toContain("haven't synced")
		expect(buttonLabelled(root, "Enable sync")).toBeUndefined()
	})

	it("stays quiet in a visitor's browser", async () => {
		localStorage.removeItem("body-sync-token")
		await storeEntries(worker, [workout(1, "intervals")])
		const root = await open(screen)
		expect(alertsIn(root).trim()).toBe("")
	})
})

it("says so right after a workout is logged", async () => {
	const root = await open(renderToday)
	expect(alertsIn(root)).not.toContain("haven't synced")

	buttonLabelled(root, "Log workout")!.click()
	const dialog = openDialog(root)
	dialog.querySelector<HTMLInputElement>(".workout")!.value = "intervals"
	dialog.querySelector<HTMLInputElement>(".level")!.value = "3"
	dialog.querySelector<HTMLInputElement>(".sets")!.value = "4"
	submit(dialog)
	await settle(worker.requests)

	expect(root.textContent).toContain("Done")
	expect(alertsIn(root)).toContain("Some entries haven't synced.")
	expect(await pendingCount()).toBe(1)
})

it("says so right after a correction", async () => {
	await storeEntries(worker, [workout(1, "intervals")])
	const root = await open(renderLog)

	buttonLabelled(root, "Edit workout")!.click()
	const dialog = openDialog(root)
	dialog.querySelector<HTMLInputElement>(".sets")!.value = "4"
	submit(dialog)
	await settle(worker.requests)

	expect(alertsIn(root)).toContain("Some entries haven't synced.")
})

it("labels the password field of the notice and of the log button alike", async () => {
	await appendEntries([workout(1, "intervals")])
	await open(renderToday)
	const root = await open(renderToday)

	const fields = [
		...root.querySelectorAll<HTMLInputElement>("input[type=password]"),
	]
	expect(fields).toHaveLength(2)
	for (const field of fields)
		expect(field.labels?.[0]?.closest("dialog")).toBe(field.closest("dialog"))
})

it("still shows what the pull merged during that same sync", async () => {
	await appendEntries([workout(1, "intervals")])
	await storeEntries(worker, [workout(2, "other device sprints")])
	const root = await open(renderLog)

	expect(root.textContent).toContain("other device sprints")
	expect(alertsIn(root)).toContain("Some entries haven't synced.")
})
