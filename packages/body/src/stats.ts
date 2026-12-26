import { addDays, isoWeekOf, lastIsoWeeks, weekdayOf } from "./dates"
import { estimateOneRepMax, exercisePerformances } from "./engine"
import type {
	Catalogue,
	Exercise,
	LogEntry,
	WeeklyPlan,
	WellnessEntry,
} from "./schemas"

export const TREND_WEEKS = 28
export const ADHERENCE_DAYS = 28
export const WELLNESS_DAYS = 28

// Halves are the finest plate increment worth displaying.
export const roundKg = (value: number): number => Math.round(value * 2) / 2

export interface WeeklyPoint {
	week: string
	value: number | null
}

export interface OneRepMaxTrend {
	ref: string
	exercise: Exercise
	points: WeeklyPoint[]
}

/**
 * Best estimated 1RM per ISO week over the trailing window, one trend per
 * main lift performed at least once in the window.
 */
export function oneRepMaxTrends(
	log: readonly LogEntry[],
	catalogue: Catalogue,
	today: string,
	weeks = TREND_WEEKS,
): OneRepMaxTrend[] {
	const weekKeys = lastIsoWeeks(today, weeks)

	return Object.entries(catalogue).flatMap(([ref, exercise]) => {
		if (!exercise.main) return []
		const bests = new Map<string, number>()
		for (const performance of exercisePerformances(log, ref)) {
			const week = isoWeekOf(performance.date)
			if (!weekKeys.includes(week)) continue
			const estimate = estimateOneRepMax(performance.sets)
			if (estimate === null) continue
			bests.set(week, Math.max(bests.get(week) ?? 0, estimate))
		}
		if (bests.size === 0) return []
		return [
			{
				ref,
				exercise,
				points: weekKeys.map((week) => ({
					week,
					value: bests.get(week) ?? null,
				})),
			},
		]
	})
}

/**
 * Total kg moved (load × reps) per ISO week. Descending exercises (a
 * counterweight is not load moved) and metre/second sets are excluded. A
 * quiet week counts zero; a week before the log's start is null.
 */
export function weeklyTonnage(
	log: readonly LogEntry[],
	catalogue: Catalogue,
	today: string,
	weeks = TREND_WEEKS,
): WeeklyTrend {
	return tonnageTrend(
		dailyTonnage(log, catalogue),
		trackingStart(log),
		today,
		weeks,
	)
}

function dailyTonnage(
	log: readonly LogEntry[],
	catalogue: Catalogue,
): Map<string, number> {
	const totals = new Map<string, number>()
	for (const entry of log) {
		if (entry.kind !== "strength") continue
		if ((entry.unit ?? "reps") !== "reps") continue
		if (catalogue[entry.ref]?.direction !== "ascending") continue
		totals.set(
			entry.date,
			(totals.get(entry.date) ?? 0) + entry.kg * entry.reps,
		)
	}
	return totals
}

/** `weeklyTonnage`, from the kg already added up per day. */
export function tonnageTrend(
	daily: ReadonlyMap<string, number>,
	start: string | null,
	today: string,
	weeks = TREND_WEEKS,
): WeeklyTrend {
	const weekKeys = lastIsoWeeks(today, weeks)
	// Zero-padded keys sort chronologically.
	const firstWeek = start === null ? null : isoWeekOf(start)
	const totals = new Map<string, number>()
	for (const [date, kg] of daily) {
		const week = isoWeekOf(date)
		totals.set(week, (totals.get(week) ?? 0) + kg)
	}

	const points = weekKeys.map((week) => ({
		week,
		value:
			firstWeek === null || week < firstWeek ? null : (totals.get(week) ?? 0),
	}))
	return { points, average: averageOf(points) }
}

export interface DailyPoint {
	date: string
	value: number | null
}

export interface DailyTrend {
	points: DailyPoint[]
	/** Mean over logged days only; null when none. */
	average: number | null
}

export interface WeeklyTrend {
	points: WeeklyPoint[]
	/** Mean over counted weeks only; null when none. */
	average: number | null
}

function averageOf(points: readonly { value: number | null }[]): number | null {
	const present = points.flatMap((point) =>
		point.value === null ? [] : [point.value],
	)
	return present.length === 0
		? null
		: present.reduce((sum, value) => sum + value, 0) / present.length
}

/**
 * The window ends yesterday: sleep and steps describe the previous day, so
 * today can never have a value yet.
 */
export function dailyWellnessTrend(
	log: readonly LogEntry[],
	metric: "sleepHours" | "steps",
	today: string,
	days = WELLNESS_DAYS,
): DailyTrend {
	const values = new Map<string, number>()
	// Sorted by id so devices holding the same synced duplicates agree.
	const wellness = log
		.filter((entry): entry is WellnessEntry => entry.kind === "wellness")
		.sort((a, b) => a.id.localeCompare(b.id))
	for (const entry of wellness) {
		const value = entry[metric]
		if (value !== undefined) values.set(entry.date, value)
	}

	const end = addDays(today, -1)
	const points: DailyPoint[] = []
	for (let i = days - 1; i >= 0; i--) {
		const date = addDays(end, -i)
		points.push({ date, value: values.get(date) ?? null })
	}

	return { points, average: averageOf(points) }
}

export interface Adherence {
	done: number
	planned: number
	/** Done over planned; may exceed 1 after a plan change or bonus sessions. */
	ratio: number
}

/**
 * Days attended over the scheduled (non-rest) days in the window. Today joins
 * the denominator only once it is settled — attended, or declared skipped —
 * so an unfinished morning doesn't read as a miss. `planned` intentionally
 * tracks the current plan: after a plan change the ratio drifts, then
 * self-heals.
 */
export function adherence(
	log: readonly LogEntry[],
	plan: WeeklyPlan,
	today: string,
	days = ADHERENCE_DAYS,
): Adherence {
	const from = addDays(today, -(days - 1))

	const attended = new Set(
		log
			// Wellness says nothing about training, and a skipped session is
			// the record of not attending.
			.filter(
				(entry) => entry.kind === "strength" || entry.kind === "conditioning",
			)
			.map((entry) => entry.date)
			.filter((date) => date >= from && date <= today),
	)

	const skippedToday = log.some(
		(entry) => entry.kind === "skipped" && entry.date === today,
	)

	let planned = 0
	for (let i = 0; i < days - 1; i++)
		if (plan[weekdayOf(addDays(from, i))].kind !== "rest") planned++
	if (
		plan[weekdayOf(today)].kind !== "rest" &&
		(attended.has(today) || skippedToday)
	)
		planned++

	const done = attended.size
	return { done, planned, ratio: planned === 0 ? 0 : done / planned }
}

export const STRENGTH_WEEKS = 26

/** "untracked" predates the log; "upcoming" is not settled yet. */
export type SessionMark = "done" | "missed" | "untracked" | "upcoming"

export interface StrengthSlot {
	date: string
	mark: SessionMark
}

export interface StrengthAttendance {
	/** Oldest week first; each holds its strength days in plan order. */
	weeks: StrengthSlot[][]
	done: number
	tracked: number
	/** The first tracked day when the log starts inside the window, else null. */
	since: string | null
}

/** Wellness proves nothing: sleep and steps are logged on any day. */
export const isAttendanceRecord = (entry: LogEntry): boolean =>
	entry.kind === "strength" ||
	entry.kind === "conditioning" ||
	entry.kind === "skipped"

/** Days before the log's first record were never there to be missed. */
export function trackingStart(log: readonly LogEntry[]): string | null {
	return log
		.filter(isAttendanceRecord)
		.reduce<string | null>(
			(earliest, entry) =>
				earliest === null || entry.date < earliest ? entry.date : earliest,
			null,
		)
}

/**
 * Only a strength session fills a slot: conditioning on that day still misses
 * it. Today stays upcoming until attended or declared skipped. Slots follow
 * the current plan, so moving a strength day re-scores the whole window.
 */
export function strengthAttendance(
	log: readonly LogEntry[],
	plan: WeeklyPlan,
	today: string,
	weeks = STRENGTH_WEEKS,
): StrengthAttendance {
	const strengthDays = plan.flatMap((day, weekday) =>
		day.kind === "strength" ? [weekday] : [],
	)
	const attended = new Set(
		log.filter((entry) => entry.kind === "strength").map((entry) => entry.date),
	)
	const skipped = new Set(
		log.filter((entry) => entry.kind === "skipped").map((entry) => entry.date),
	)
	const start = trackingStart(log)

	const markOf = (date: string): SessionMark => {
		if (start === null || date < start) return "untracked"
		if (attended.has(date)) return "done"
		if (date < today || (date === today && skipped.has(date))) return "missed"
		return "upcoming"
	}

	const monday = addDays(today, -weekdayOf(today))
	const grid = Array.from({ length: weeks }, (_, index) => {
		const weekStart = addDays(monday, -7 * (weeks - 1 - index))
		return strengthDays.map((weekday) => {
			const date = addDays(weekStart, weekday)
			return { date, mark: markOf(date) }
		})
	})

	const slots = grid.flat()
	const done = slots.filter((slot) => slot.mark === "done").length
	const tracked = done + slots.filter((slot) => slot.mark === "missed").length
	const startsInside = slots.some((slot) => slot.mark === "untracked")
	const firstTracked = slots.find(
		(slot) => slot.mark === "done" || slot.mark === "missed",
	)
	return {
		weeks: grid,
		done,
		tracked,
		since: startsInside ? (firstTracked?.date ?? null) : null,
	}
}
