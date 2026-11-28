import { describe, expect, it } from "vitest"
import { renderStatsMd, type StatsView } from "$src/pages/stats.md"

const SITE = "https://example.com"

const emptyTrend = { points: [], average: null }

function view(overrides: Partial<StatsView>): StatsView {
	return {
		site: SITE,
		attendance: { done: 12, planned: 14, ratio: 12 / 14 },
		strength: { weeks: [], done: 0, tracked: 0, since: null },
		sleep: emptyTrend,
		steps: emptyTrend,
		trends: [],
		tonnage: {
			points: [
				{ week: "2026-W33", value: 1240 },
				{ week: "2026-W34", value: 0 },
			],
			average: 620,
		},
		...overrides,
	}
}

describe("renderStatsMd", () => {
	it("mirrors the page's sections, in order", () => {
		expect(
			renderStatsMd(view({}))
				.split("\n")
				.filter((line) => line.startsWith("## ")),
		).toEqual([
			"## Adherence",
			"## Wellness",
			"## Estimated 1RM (Epley)",
			"## Weekly tonnage",
		])
	})

	it("renders adherence as a percentage over scheduled sessions", () => {
		expect(renderStatsMd(view({}))).toContain(
			"86% — 12 of the last 14 scheduled sessions.",
		)
	})

	it("names the missed strength days, and when tracking began", () => {
		const strength = {
			weeks: [
				[
					{ date: "2026-08-03", mark: "untracked" as const },
					{ date: "2026-08-07", mark: "missed" as const },
				],
				[
					{ date: "2026-08-10", mark: "done" as const },
					{ date: "2026-08-14", mark: "upcoming" as const },
				],
			],
			done: 1,
			tracked: 2,
			since: "2026-08-07",
		}
		expect(renderStatsMd(view({ strength }))).toContain(
			"Strength: 1 of 2 scheduled strength sessions since 2026-08-07. Missed: 2026-08-07.",
		)
	})

	it("counts over the whole window once tracking predates it", () => {
		const strength = {
			weeks: [[{ date: "2026-08-10", mark: "done" as const }]],
			done: 1,
			tracked: 1,
			since: null,
		}
		expect(renderStatsMd(view({ strength }))).toContain(
			"Strength: 1 of the last 1 scheduled strength sessions. Missed: none.",
		)
	})

	it("renders a wellness average with its daily series", () => {
		const sleep = {
			points: [
				{ date: "2026-08-15", value: 7.5 },
				{ date: "2026-08-16", value: null },
				{ date: "2026-08-17", value: 6.8 },
			],
			average: (7.5 + 6.8) / 2,
		}
		expect(renderStatsMd(view({ sleep }))).toContain(
			"- Sleep: 7 h 09 average over 2 logged days. Daily (2026-08-15 → 2026-08-17): 7 h 30 · — · 6 h 48",
		)
	})

	it("names the unit on the average, not on every daily point", () => {
		const steps = {
			points: [
				{ date: "2026-08-16", value: 9000 },
				{ date: "2026-08-17", value: 8432 },
			],
			average: (9000 + 8432) / 2,
		}
		expect(renderStatsMd(view({ steps }))).toContain(
			"- Steps: 8716 steps average over 2 logged days. Daily (2026-08-16 → 2026-08-17): 9000 · 8432",
		)
	})

	it("falls back to the empty wellness and 1RM states", () => {
		const document = renderStatsMd(view({}))
		expect(document).toContain("- Sleep: No sleep logged yet.")
		expect(document).toContain("- Steps: No steps logged yet.")
		expect(document).not.toContain("Weight")
		expect(document).toContain("No sets logged yet.")
	})

	it("renders a 1RM trend with halved-kg rounding and weekly series", () => {
		const trends = [
			{
				ref: "back-squat",
				exercise: {
					name: "Back squat",
					main: true,
					direction: "ascending" as const,
				},
				points: [
					{ week: "2026-W33", value: 77.3 },
					{ week: "2026-W34", value: null },
				],
			},
		]
		expect(renderStatsMd(view({ trends }))).toContain(
			"- Back squat: latest 77.5 kg. Weekly best (2026-W33 → 2026-W34): 77.5 · —",
		)
	})

	it("renders the weekly tonnage as the page heads it, then the series", () => {
		expect(renderStatsMd(view({}))).toContain(
			"620 kg average per tracked week, this week 0 kg. Total kg per week (2026-W33 → 2026-W34, — before the log began): 1240 · 0",
		)
	})

	it("marks the weeks before the log began with a dash", () => {
		const tonnage = {
			points: [
				{ week: "2026-W33", value: null },
				{ week: "2026-W34", value: 1240 },
			],
			average: 1240,
		}
		expect(renderStatsMd(view({ tonnage }))).toContain(
			"(2026-W33 → 2026-W34, — before the log began): — · 1240",
		)
	})

	it("says no sets are logged when no week was counted", () => {
		const tonnage = {
			points: [{ week: "2026-W34", value: null }],
			average: null,
		}
		const document = renderStatsMd(view({ tonnage }))
		expect(document).toContain("## Weekly tonnage\n\nNo sets logged yet.")
		expect(document).not.toContain("Total kg per week")
	})
})
