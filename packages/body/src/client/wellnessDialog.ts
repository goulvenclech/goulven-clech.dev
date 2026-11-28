import { retractionOf } from "../corrections"
import { formatDayShort } from "../dates"
import { splitHours } from "../duration"
import type { WellnessEntry } from "../schemas"
import { el, type Modal } from "./dom"
import { submitDialog } from "./submitDialog"
import {
	sleepHoursInput,
	sleepMinutesInput,
	stepsInput,
	wellnessEntryFrom,
	type Metrics,
} from "./wellnessInputs"

// Several days' forms share the log page, so each labels its own fields.
let formCount = 0

/** One value per metric; ties break on id, as the stats do. */
function metricsOf(logged: readonly WellnessEntry[]): Metrics {
	const metrics: Metrics = {}
	for (const entry of [...logged].sort((a, b) => a.id.localeCompare(b.id))) {
		if (entry.sleepHours !== undefined) metrics.sleepHours = entry.sleepHours
		if (entry.steps !== undefined) metrics.steps = entry.steps
	}
	return metrics
}

export function wellnessEditDialog(
	date: string,
	logged: readonly WellnessEntry[],
	onSettled: (note?: string) => void,
): Modal {
	const current = metricsOf(logged)
	const [sleptHours, sleptMinutes] =
		current.sleepHours === undefined
			? [undefined, undefined]
			: splitHours(current.sleepHours)
	const suffix = ++formCount
	const sleepId = `wellness-sleep-${suffix}`
	const stepsId = `wellness-steps-${suffix}`
	const hours = sleepHoursInput(sleepId, sleptHours)
	const minutes = sleepMinutesInput(sleptMinutes)
	const steps = stepsInput(stepsId, current.steps)

	return submitDialog({
		title: `Wellness · ${formatDayShort(date)}`,
		submitLabel: logged.length > 0 ? "Save wellness" : "Log wellness",
		fields: [
			el("div", {}, [
				el("label", { for: sleepId }, ["Sleep (h / min)"]),
				el("div", { class: "flex gap-2" }, [hours, minutes]),
			]),
			el("div", { class: "mt-6" }, [
				el("label", { for: stepsId }, ["Steps"]),
				steps,
			]),
		],
		wellness: null,
		invalidMessage: "Could not save — check the sleep hours and steps.",
		onSettled,
		build: (_, live) => {
			const entry = wellnessEntryFrom({ hours, minutes, steps }, date)
			if (!entry) return { error: "Nothing to log — fill sleep or steps." }
			if (
				entry.sleepHours === current.sleepHours &&
				entry.steps === current.steps
			)
				return { entries: [] }
			const standing = live.filter(
				(candidate): candidate is WellnessEntry =>
					candidate.kind === "wellness" && candidate.date === date,
			)
			return { entries: [...standing.map(retractionOf), entry] }
		},
	})
}
