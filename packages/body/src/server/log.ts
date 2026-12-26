import { queryLog, type SyncBackend } from "@goulven-clech/sync-api"
import { ZodPipe } from "zod"
import { addDays } from "../dates"
import { STALL_SESSIONS } from "../engine"
import {
	LOG_SCHEMA_VERSION,
	logEntrySchema,
	type Catalogue,
	type Exercise,
	type LogEntry,
} from "../schemas"
import {
	ADHERENCE_DAYS,
	STRENGTH_WEEKS,
	TREND_WEEKS,
	WELLNESS_DAYS,
} from "../stats"
import { backend } from "./backend"

/**
 * A Worker has 10 ms of CPU per request, and parsing the whole log takes more.
 * So the database picks the entries a page shows, and what a page costs does
 * not grow with the log.
 */

const quoted = (values: readonly string[]) =>
	values.map((value) => `'${value}'`).join(", ")

/** Every field of every kind, as `('strength', 'kg')`. */
const KNOWN_FIELDS = logEntrySchema.options
	.map((option) => (option instanceof ZodPipe ? option.in : option).shape)
	.flatMap((shape) =>
		Object.keys(shape).map((field) => `(${quoted([shape.kind.value, field])})`),
	)
	.join(", ")

/**
 * `readable` leaves out what a newer version of the app logged. The devices
 * check the values themselves before they push. `live` is `liveEntries`.
 */
const logViews = (table: string) => `
	WITH log AS (
		SELECT rowid AS position, id, entry,
			COALESCE(entry->>'kind', '') AS kind,
			entry->>'date' AS date,
			entry->>'ref' AS ref,
			COALESCE(entry->>'unit', 'reps') AS unit
		FROM ${table}
	),
	readable AS MATERIALIZED (
		SELECT * FROM log
		WHERE entry->>'schemaVersion' = ${LOG_SCHEMA_VERSION}
			AND date(date) = date
			AND NOT EXISTS (
				SELECT 1 FROM json_each(log.entry)
				WHERE (log.kind, key) NOT IN (VALUES ${KNOWN_FIELDS})
			)
	),
	live AS MATERIALIZED (
		SELECT * FROM readable
		WHERE kind <> 'retraction'
			AND id NOT IN (
				SELECT entry->>'retracts' FROM readable
				WHERE kind = 'retraction' AND entry->>'retracts' IS NOT NULL
			)
			AND (
				kind <> 'wellness'
				OR entry->>'sleepHours' IS NOT NULL
				OR entry->>'steps' IS NOT NULL
			)
	)`

const entriesOf = ({ rows }: { rows: Record<string, unknown>[] }): LogEntry[] =>
	rows.map((row) => JSON.parse(String(row.entry)) as LogEntry)

export interface LogPage {
	entries: LogEntry[]
	totalDays: number
	totalEntries: number
	/** Entries in a newer format than this version reads. */
	unreadable: number
}

/** The entries of `limit` days, after the `offset` most recent ones. */
export async function readLogPage(
	limit: number,
	offset: number,
	from: SyncBackend = backend,
): Promise<LogPage> {
	const views = logViews(from.table)
	const [page, totals] = await queryLog(from, [
		{
			sql: `${views}
				SELECT entry FROM live
				WHERE date IN (
					SELECT DISTINCT date FROM live ORDER BY date DESC LIMIT ? OFFSET ?
				)
				ORDER BY position`,
			args: [limit, offset],
		},
		`${views}
			SELECT
				(SELECT COUNT(DISTINCT date) FROM live) AS days,
				(SELECT COUNT(*) FROM live) AS entries,
				(SELECT COUNT(*) FROM log) - (SELECT COUNT(*) FROM readable) AS unreadable`,
	])
	const [{ days, entries, unreadable }] = totals.rows
	return {
		entries: entriesOf(page),
		totalDays: Number(days),
		totalEntries: Number(entries),
		unreadable: Number(unreadable),
	}
}

/**
 * The entries of `date`, and the last sessions of each lift in `refs`: a target
 * looks no further back than `STALL_SESSIONS`.
 */
export async function readDay(
	date: string,
	refs: readonly string[],
	from: SyncBackend = backend,
): Promise<LogEntry[]> {
	const [day] = await queryLog(from, [
		{
			sql: `${logViews(from.table)},
				history AS (
					SELECT position,
						DENSE_RANK() OVER (PARTITION BY ref, unit ORDER BY date DESC) AS age
					FROM live
					WHERE kind = 'strength' AND date < ?1
						AND ref IN (SELECT value FROM json_each(?2))
				)
				SELECT entry FROM live
				WHERE date = ?1
					OR position IN (SELECT position FROM history WHERE age <= ${STALL_SESSIONS})
				ORDER BY position`,
			args: [date, JSON.stringify(refs)],
		},
	])
	return entriesOf(day)
}

/** How many days back the figures of `stats.ts` look, by day and by week. */
const DAILY_WINDOW = Math.max(ADHERENCE_DAYS, WELLNESS_DAYS)
const WEEKLY_WINDOW = 7 * Math.max(STRENGTH_WEEKS, TREND_WEEKS)

export interface StatsLog {
	/** Enough of the log for every figure but the tonnage. */
	entries: LogEntry[]
	/** The kg moved per day. */
	tonnage: Map<string, number>
}

/**
 * Attendance needs one set per day and the day the log began, a 1RM every set
 * of a main lift.
 */
export async function readStatsLog(
	today: string,
	catalogue: Catalogue,
	from: SyncBackend = backend,
): Promise<StatsLog> {
	const refsWhere = (matches: (exercise: Exercise) => boolean) =>
		JSON.stringify(
			Object.keys(catalogue).filter((ref) => matches(catalogue[ref])),
		)
	const views = logViews(from.table)
	const [entries, tonnage] = await queryLog(from, [
		{
			sql: `${views}
				SELECT entry FROM live
				WHERE (kind <> 'strength' AND date >= ?1)
					OR (kind = 'strength' AND date >= ?2 AND ref IN (SELECT value FROM json_each(?3)))
					OR position IN (SELECT MIN(position) FROM live WHERE kind = 'strength' AND date >= ?2 GROUP BY date)
					OR position = (SELECT position FROM live WHERE kind IN ('strength', 'conditioning', 'skipped') ORDER BY date LIMIT 1)
				ORDER BY position`,
			args: [
				addDays(today, -DAILY_WINDOW),
				addDays(today, -WEEKLY_WINDOW),
				refsWhere(({ main }) => main),
			],
		},
		{
			sql: `${views}
				SELECT date, SUM(entry->>'kg' * entry->>'reps') AS kg FROM live
				WHERE kind = 'strength' AND unit = 'reps' AND date >= ?1
					AND ref IN (SELECT value FROM json_each(?2))
				GROUP BY date`,
			args: [
				addDays(today, -WEEKLY_WINDOW),
				refsWhere(({ direction }) => direction === "ascending"),
			],
		},
	])
	return {
		entries: entriesOf(entries),
		tonnage: new Map(
			tonnage.rows.map(({ date, kg }) => [String(date), Number(kg)]),
		),
	}
}
