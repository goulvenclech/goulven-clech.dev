import { describe, expect, it } from "vitest"
import { arrangeLesson, returnIndex } from "$src/engine/order"
import { replayLog } from "$src/engine/progress"
import type { QueuedCard } from "$src/engine/queue"
import type { CardType } from "$src/deck/exercise"
import { deckOf } from "./helpers/deck"
import { review } from "./helpers/log"

const notes = deckOf(60).notes
const { tracks } = replayLog([review("2026-01-01")])
const [track] = tracks.values()

interface Mix {
	fresh?: number
	listen?: number
	write?: number
	cloze?: number
}

/** `fresh` counts notes heard for the first time. */
function lesson({ fresh = 0, listen = 0, write = 0, cloze = 0 }: Mix) {
	const cards = (type: CardType, count: number, isNew = false) =>
		Array.from({ length: count }, () => ({ type, isNew }))
	return [
		...cards("listen", listen),
		...cards("write", write),
		...cards("cloze", cloze),
		...cards("listen", fresh, true),
	].map(({ type, isNew }, index): QueuedCard => ({
		note: notes[index],
		type,
		track: isNew ? null : track,
	}))
}

const arrange = (mix: Mix, today = "2026-01-05") =>
	arrangeLesson(lesson(mix), today)

/** One letter per step; `N` presents a new note. */
const outline = (mix: Mix, today?: string): string =>
	arrange(mix, today)
		.map(({ kind, card }) => (kind === "learn" ? "N" : card.type[0]))
		.join("")

function longestRun(types: readonly string[]): number {
	let longest = 0
	let run = 0
	types.forEach((type, index) => {
		run = type === types[index - 1] ? run + 1 : 1
		longest = Math.max(longest, run)
	})
	return longest
}

/** Cards between each presentation and its test. */
function gaps(mix: Mix): number[] {
	const plan = arrange(mix)
	return plan.flatMap(({ kind, card }, index) =>
		kind === "learn"
			? [
					plan.findIndex((step) => step.kind === "test" && step.card === card) -
						index -
						1,
				]
			: [],
	)
}

const range = (to: number): number[] =>
	Array.from({ length: to + 1 }, (_, index) => index)
const MIXES: Mix[] = range(10).flatMap((fresh) =>
	range(4).flatMap((listen) =>
		range(8).flatMap((write) =>
			range(8).map((cloze) => ({ fresh, listen, write, cloze })),
		),
	),
)

describe("arrangeLesson", () => {
	it("mixes the types over the whole lesson", () => {
		expect(outline({ fresh: 3, listen: 7, write: 10, cloze: 10 })).toBe(
			"NNwNcwcwclwcllwclwclwcllwclwclwcl",
		)
	})

	it("presents a first day in groups", () => {
		expect(outline({ fresh: 10 })).toBe("NNNNNlllllNNNNNlllll")
	})

	it("keeps every card, tested once", () => {
		for (const mix of MIXES) {
			const tested = arrange(mix)
				.filter(({ kind }) => kind === "test")
				.map(({ card }) => card.note.id)
			expect(tested.toSorted()).toEqual(
				lesson(mix)
					.map(({ note }) => note.id)
					.toSorted(),
			)
		}
	})

	it("tests a new note three cards after its presentation, or later", () => {
		for (const mix of MIXES) {
			const { fresh = 0, listen = 0, write = 0, cloze = 0 } = mix
			if (fresh + listen + write + cloze <= 3) continue
			expect(Math.min(3, ...gaps(mix)), JSON.stringify(mix)).toBe(3)
		}
	})

	it("shows three of a type in a row only when it has to", () => {
		for (const mix of MIXES) {
			const { fresh = 0, listen = 0, write = 0, cloze = 0 } = mix
			const counts = [2 * fresh + listen, write, cloze].sort((a, b) => b - a)
			const [most, ...others] = counts
			const separators = others[0] + others[1]
			// Three cards of one type are all there is to fill the gap.
			const isForced = fresh === 1 && listen === 0 && counts[2] === 0
			if (most > 2 * (separators + 1) || isForced) continue
			const types = arrange(mix).map(({ card }) => card.type)
			expect(longestRun(types), JSON.stringify(mix)).toBeLessThanOrEqual(2)
		}
	})

	it("depends on the cards and the day alone", () => {
		const mix = { listen: 6, write: 6, cloze: 6 }
		expect(outline(mix)).toBe(outline(mix))
		const starts = range(20).map(
			(day) => outline(mix, `2026-02-${String(day + 1).padStart(2, "0")}`)[0],
		)
		expect(new Set(starts).size).toBe(3)
	})
})

describe("returnIndex", () => {
	const upcoming = (outline: string) =>
		[...outline].map((letter): CardType =>
			letter === "l" ? "listen" : letter === "w" ? "write" : "cloze",
		)

	it("lets three cards go by", () => {
		expect(returnIndex(upcoming("lwclwc"), "listen")).toBe(3)
	})

	it("goes last when fewer are left", () => {
		expect(returnIndex(upcoming("lw"), "cloze")).toBe(2)
		expect(returnIndex([], "cloze")).toBe(0)
	})

	it("waits a little longer rather than make a run of three", () => {
		expect(returnIndex(upcoming("wclwwcl"), "write")).toBe(6)
		expect(returnIndex(upcoming("wwwww"), "write")).toBe(3)
	})
})
