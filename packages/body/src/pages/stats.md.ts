import type { APIContext } from "astro"
import { localDateOf } from "../dates"
import { formatHours } from "../duration"
import { EXERCISES, WEEKLY_PLAN } from "../program"
import { readStatsLog, type StatsLog } from "../server/log"
import {
	adherence,
	dailyWellnessTrend,
	oneRepMaxTrends,
	roundKg,
	strengthAttendance,
	tonnageTrend,
	trackingStart,
	type Adherence,
	type DailyTrend,
	type OneRepMaxTrend,
	type StrengthAttendance,
	type WeeklyTrend,
} from "../stats"

export const prerender = false

export interface StatsView {
	site: string
	attendance: Adherence
	strength: StrengthAttendance
	sleep: DailyTrend
	steps: DailyTrend
	trends: OneRepMaxTrend[]
	tonnage: WeeklyTrend
}

const series = (
	values: readonly (number | null)[],
	format: (value: number) => string,
): string =>
	values.map((value) => (value === null ? "—" : format(value))).join(" · ")

const rounded = (value: number) => String(Math.round(value))

function wellnessLine(
	label: string,
	trend: DailyTrend,
	format: (value: number) => string,
	empty: string,
	averageUnit = "",
): string {
	if (trend.average === null) return `- ${label}: ${empty}`
	const logged = trend.points.filter((point) => point.value !== null).length
	const first = trend.points[0].date
	const last = trend.points[trend.points.length - 1].date
	return `- ${label}: ${format(trend.average)}${averageUnit} average over ${logged} logged ${logged === 1 ? "day" : "days"}. Daily (${first} → ${last}): ${series(
		trend.points.map((point) => point.value),
		format,
	)}`
}

function strengthLine({ weeks, done, tracked, since }: StrengthAttendance) {
	if (tracked === 0) return "Strength: No strength sessions tracked yet."
	const missed = weeks
		.flat()
		.filter((slot) => slot.mark === "missed")
		.map((slot) => slot.date)
	const span = since === null ? `the last ${tracked}` : String(tracked)
	const from = since === null ? "" : ` since ${since}`
	return `Strength: ${done} of ${span} scheduled strength sessions${from}. Missed: ${missed.length === 0 ? "none" : missed.join(", ")}.`
}

function trendLine(trend: OneRepMaxTrend): string {
	const latest = [...trend.points]
		.reverse()
		.find((point) => point.value !== null)?.value
	const first = trend.points[0].week
	const last = trend.points[trend.points.length - 1].week
	return `- ${trend.exercise.name}: latest ${latest == null ? "—" : `${roundKg(latest)} kg`}. Weekly best (${first} → ${last}): ${series(
		trend.points.map((point) => point.value),
		(value) => String(roundKg(value)),
	)}`
}

function tonnageLine({ points, average }: WeeklyTrend): string {
	if (average === null) return "No sets logged yet."
	const first = points[0].week
	const last = points[points.length - 1]
	return `${rounded(average)} kg average per tracked week, this week ${rounded(last.value ?? 0)} kg. Total kg per week (${first} → ${last.week}, — before the log began): ${series(
		points.map((point) => point.value),
		rounded,
	)}`
}

export function renderStatsMd(view: StatsView): string {
	const { site, attendance, strength, sleep, steps, trends, tonnage } = view

	return [
		"# Body — stats",
		"",
		`Markdown twin of ${site}/stats/, for crawlers, LLMs, and no-JS readers. Site entry and today's session: ${site}/index.md. Full log by day: ${site}/log.md. Site map: ${site}/llms.txt.`,
		"",
		"## Adherence",
		"",
		`${Math.round(attendance.ratio * 100)}% — ${attendance.done} of the last ${attendance.planned} scheduled sessions.`,
		"",
		strengthLine(strength),
		"",
		"## Wellness",
		"",
		wellnessLine("Sleep", sleep, formatHours, "No sleep logged yet."),
		wellnessLine("Steps", steps, rounded, "No steps logged yet.", " steps"),
		"",
		"## Estimated 1RM (Epley)",
		"",
		trends.length === 0
			? "No sets logged yet."
			: trends.map(trendLine).join("\n"),
		"",
		"## Weekly tonnage",
		"",
		tonnageLine(tonnage),
		"",
	].join("\n")
}

export function buildStatsView(
	site: string,
	today: string,
	{ entries, tonnage }: StatsLog,
): StatsView {
	return {
		site,
		attendance: adherence(entries, WEEKLY_PLAN, today),
		strength: strengthAttendance(entries, WEEKLY_PLAN, today),
		sleep: dailyWellnessTrend(entries, "sleepHours", today),
		steps: dailyWellnessTrend(entries, "steps", today),
		trends: oneRepMaxTrends(entries, EXERCISES, today),
		tonnage: tonnageTrend(tonnage, trackingStart(entries), today),
	}
}

export async function GET(context: APIContext): Promise<Response> {
	try {
		const site = context.site!.origin
		const today = localDateOf(new Date())
		const document = renderStatsMd(
			buildStatsView(site, today, await readStatsLog(today, EXERCISES)),
		)

		return new Response(document, {
			status: 200,
			headers: {
				"Content-Type": "text/markdown; charset=utf-8",
				"Cache-Control": "public, max-age=300, stale-while-revalidate=1800",
				Link: `<${site}/stats/>; rel="canonical"`,
				"X-Robots-Tag": "noindex",
			},
		})
	} catch (err) {
		console.error("GET /stats.md failed:", err)
		return new Response("Unable to load stats", {
			status: 500,
			headers: { "Content-Type": "text/plain; charset=utf-8" },
		})
	}
}
