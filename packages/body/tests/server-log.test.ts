import { describe, expect, it } from "vitest"
import { liveEntries, retractionOf } from "$src/corrections"
import { addDays } from "$src/dates"
import { groupByDay } from "$src/dayLog"
import { EXERCISES, SESSIONS, WEEKLY_PLAN, planFor } from "$src/program"
import { buildIndexView, renderBodyIndex } from "$src/pages/index.md"
import { renderLogMd } from "$src/pages/log.md"
import { buildStatsView, renderStatsMd } from "$src/pages/stats.md"
import {
	LOG_SCHEMA_VERSION,
	logEntrySchema,
	type Catalogue,
	type LogEntry,
} from "$src/schemas"
import { readDay, readLogPage, readStatsLog } from "$src/server/log"
import {
	adherence,
	dailyWellnessTrend,
	oneRepMaxTrends,
	strengthAttendance,
	tonnageTrend,
	trackingStart,
	weeklyTonnage,
} from "$src/stats"
import { memoryWorker, storeEntries } from "./memoryWorker"

const SITE = "https://example.com"
const TODAY = "2026-12-25"

const entryId = (n: number) =>
	`00000000-0000-4000-8000-${String(n).padStart(12, "0")}`
const base = (n: number, date: string) => ({
	schemaVersion: LOG_SCHEMA_VERSION as 1,
	id: entryId(n),
	date,
})

const night = (n: number, date: string): LogEntry => ({
	kind: "wellness",
	...base(n, date),
	sleepHours: 7.5,
	steps: 4200,
})

const set = (n: number, date: string): LogEntry => ({
	kind: "strength",
	...base(n, date),
	session: "strength-a",
	ref: "back-squat",
	set: 1,
	kg: 60,
	reps: 5,
	unit: "reps",
})

/**
 * What the app logs in `days` days, with corrections, skipped sessions, sets
 * without an effort or from before units, a lift that left the programme, one
 * whose unit changed, and a first day that a device sent last.
 */
function madeUpLog(days: number): LogEntry[] {
	const log: LogEntry[] = []
	const next = (date: string) => base(log.length + 1, date)
	for (let age = days; age >= 0; age--) {
		const date = addDays(TODAY, -age)
		const day = planFor(date)
		const first = log.length
		if (day.kind === "conditioning")
			log.push({
				kind: "conditioning",
				...next(date),
				category: day.title,
				workout: "Row",
				level: (age % 5) + 1,
				sets: 3,
			})
		if (day.kind === "strength" && age % 11 === 2)
			log.push({ kind: "skipped", ...next(date), planned: "Strength" })
		else if (day.kind === "strength") {
			const lifts = SESSIONS[day.session].exercises
				.map(({ ref, unit }) => ({
					ref,
					unit: ref === "plank" && age < 30 ? "reps" : unit,
				}))
				// Now and then, a session without its main lifts.
				.filter(({ ref }) => age % 13 !== 5 || !EXERCISES[ref].main)
			if (age > 60) lifts.push({ ref: "overhead-press", unit: "reps" })
			for (const { ref, unit } of lifts)
				for (const position of [1, 2, 3])
					log.push({
						kind: "strength",
						...next(date),
						session: day.session,
						ref,
						set: position,
						// Long enough on one load to stall.
						kg: 40 + 2.5 * ((age >> 5) % 7),
						reps: 6 + ((age >> 5) % 3),
						...(unit === "reps" && age % 4 === 0 ? {} : { unit }),
						...(age % 3 === 0 ? {} : { rir: (age + position) % 4 }),
					} as LogEntry)
		}
		if (age % 6 !== 0) log.push(night(log.length + 1, date))
		if (age % 9 === 0 && log.length > first) {
			const mistake = log[first]
			log.push({ ...retractionOf(mistake), id: entryId(log.length + 1) })
			log.push({ ...mistake, id: entryId(log.length + 1) })
		}
	}
	const firstDay = addDays(TODAY, -days - 6)
	log.push({ kind: "skipped", ...next(firstDay), planned: "Strength" })
	return log
}

async function storedLog(entries: readonly { id: string }[]) {
	const worker = memoryWorker()
	await storeEntries(worker, entries)
	return worker.backend
}

describe("the Markdown pages, from the entries that the database picks", () => {
	// Enough to outlast every window, then a log that starts inside them all.
	it.each([500, 20])("match the whole log, %i days long", async (length) => {
		const log = madeUpLog(length)
		const backend = await storedLog(log)
		const live = liveEntries(log.map((entry) => logEntrySchema.parse(entry)))
		const days = groupByDay(live)

		for (const [limit, offset] of [
			[14, 0],
			[90, 14],
			[5, days.length - 3],
			[14, days.length],
		]) {
			const page = { site: SITE, limit, offset, showHelp: true }
			const { entries, ...totals } = await readLogPage(limit, offset, backend)
			expect(
				renderLogMd({ ...page, days: groupByDay(entries), ...totals }),
			).toBe(
				renderLogMd({
					...page,
					days: days.slice(offset, offset + limit),
					totalDays: days.length,
					totalEntries: live.length,
					unreadable: 0,
				}),
			)
		}

		// A whole week of plans, then three weeks off.
		for (const ahead of [-6, -5, -4, -3, -2, -1, 0, 21, 24]) {
			const date = addDays(TODAY, ahead)
			const day = planFor(date)
			const refs =
				day.kind === "strength"
					? SESSIONS[day.session].exercises.map(({ ref }) => ref)
					: []
			expect(
				renderBodyIndex(
					buildIndexView(SITE, date, day, await readDay(date, refs, backend)),
				),
			).toBe(renderBodyIndex(buildIndexView(SITE, date, day, live)))

			expect(
				renderStatsMd(
					buildStatsView(
						SITE,
						date,
						await readStatsLog(date, EXERCISES, backend),
					),
				),
			).toBe(
				renderStatsMd({
					site: SITE,
					attendance: adherence(live, WEEKLY_PLAN, date),
					strength: strengthAttendance(live, WEEKLY_PLAN, date),
					sleep: dailyWellnessTrend(live, "sleepHours", date),
					steps: dailyWellnessTrend(live, "steps", date),
					trends: oneRepMaxTrends(live, EXERCISES, date),
					tonnage: weeklyTonnage(live, EXERCISES, date),
				}),
			)

			const assisted: Catalogue = {
				...EXERCISES,
				"back-squat": {
					name: "Assisted squat",
					main: false,
					direction: "descending",
				},
			}
			const { tonnage } = await readStatsLog(date, assisted, backend)
			expect(tonnageTrend(tonnage, trackingStart(live), date)).toEqual(
				weeklyTonnage(live, assisted, date),
			)
		}
	})

	it("read no more entries as the log grows", async () => {
		const refs = SESSIONS["strength-a"].exercises.map(({ ref }) => ref)
		const read = async (days: number) => {
			const backend = await storedLog(madeUpLog(days))
			return [
				(await readLogPage(14, 0, backend)).entries.length,
				(await readDay(TODAY, refs, backend)).length,
				(await readStatsLog(TODAY, EXERCISES, backend)).entries.length,
			]
		}
		expect(await read(900)).toEqual(await read(300))
	})
})

describe("readLogPage", () => {
	const readBack = async (entries: readonly { id: string }[]) =>
		readLogPage(14, 0, await storedLog(entries))

	it("starts empty, on a database that holds nothing yet", async () => {
		expect(await readLogPage(14, 0, memoryWorker().backend)).toEqual({
			entries: [],
			totalDays: 0,
			totalEntries: 0,
			unreadable: 0,
		})
	})

	it.each([
		["of an unknown kind", { id: entryId(9), kind: "teleportation" }],
		["without a kind", { id: entryId(9) }],
		["with a new field", { ...night(9, "2026-08-17"), mood: 4 }],
		["of a later version", { ...night(9, "2026-08-17"), schemaVersion: 2 }],
		["on a day that does not exist", night(9, "2026-02-30")],
	])("counts an entry %s, and keeps the others", async (_, unknown) => {
		const entries = [night(3, "2026-08-17"), set(1, "2026-08-17")]
		expect(await readBack([entries[0], unknown, entries[1]])).toEqual({
			entries,
			totalDays: 1,
			totalEntries: 2,
			unreadable: 1,
		})
	})

	it("reads every field that the app logs", async () => {
		const entries: LogEntry[] = [
			{ ...set(1, "2026-08-17"), rir: 2 } as LogEntry,
			night(2, "2026-08-17"),
			{
				kind: "conditioning",
				...base(3, "2026-08-17"),
				category: "Cardio",
				workout: "Row",
				level: 3,
				sets: 5,
			},
			{
				kind: "skipped",
				...base(4, "2026-08-18"),
				planned: "Cardio",
				reason: "ill",
			},
		]
		expect(await readBack(entries)).toMatchObject({ entries, unreadable: 0 })
	})

	it("leaves out a withdrawn entry", async () => {
		const mistake = set(1, "2026-08-17")
		const kept = night(3, "2026-08-18")
		expect(await readBack([mistake, retractionOf(mistake), kept])).toEqual({
			entries: [kept],
			totalDays: 1,
			totalEntries: 1,
			unreadable: 0,
		})
	})
})
