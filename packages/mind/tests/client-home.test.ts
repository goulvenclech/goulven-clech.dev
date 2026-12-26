import { describe, expect, it } from "vitest"
import { homeModel, homeNotice, type DeckSlot } from "$src/client/home"
import type { Pack } from "$src/client/packs"
import { finnishCards } from "$src/client/finnishCards"
import { replayLog } from "$src/engine"
import { deckOf } from "./helpers/deck"
import { review } from "./helpers/log"

const TODAY = "2026-03-10"
const pack = (id: string): Pack => ({
	id,
	title: id,
	load: async () => deckOf(1, {}, id),
	cards: finnishCards,
})
const modelOf = (slot: DeckSlot, log: Parameters<typeof replayLog>[0] = []) =>
	homeModel({
		packs: [pack("fi")],
		slots: new Map([["fi", slot]]),
		progress: replayLog(log),
		today: TODAY,
	})

describe("homeModel", () => {
	it("counts what is left, and says nothing of a lesson that never was", () => {
		expect(modelOf(deckOf(3))).toEqual({
			fire: "out",
			packs: [
				{
					id: "fi",
					title: "fi",
					state: "ready",
					cardsLeft: 3,
					daysSinceLesson: null,
				},
			],
		})
	})

	it("tells a finished pack from one with nothing due", () => {
		const done = modelOf(deckOf(1), [review(TODAY, { note: "note-1" })])
		expect(done.packs[0].state).toBe("done")
		expect(done).toMatchObject({ fire: "full" })

		const passedAll = (["listen", "write", "cloze"] as const).map((type) =>
			review("2026-03-09", { note: "note-1", type }),
		)
		const idle = modelOf(deckOf(1), passedAll)
		expect(idle.packs[0]).toMatchObject({ state: "idle", daysSinceLesson: 1 })
	})

	it("keeps the fire lit while the cards load, or fail to", () => {
		const log = [review("2026-03-08")]
		expect(modelOf("loading", log)).toMatchObject({
			fire: "weakened",
			packs: [{ state: "loading" }],
		})
		expect(modelOf("failed", log).packs[0].state).toBe("failed")
	})

	it("keeps packs in order when one fails", () => {
		const model = homeModel({
			packs: [pack("fi"), pack("es")],
			slots: new Map<string, DeckSlot>([
				["fi", "failed"],
				["es", deckOf(2, {}, "es")],
			]),
			progress: replayLog([]),
			today: TODAY,
		})
		expect(model.packs.map(({ id, state }) => [id, state])).toEqual([
			["fi", "failed"],
			["es", "ready"],
		])
	})
})

describe("homeNotice", () => {
	const quiet = {
		hasToken: true,
		hasAnswers: true,
		unsaved: false,
		abandoned: 0,
		sync: { offline: false, pending: 0 },
	}

	it("stays quiet when all is well, before a sync and on a first visit", () => {
		expect(homeNotice(quiet)).toBeNull()
		expect(homeNotice({ ...quiet, sync: null })).toBeNull()
		expect(
			homeNotice({ ...quiet, hasToken: false, hasAnswers: false }),
		).toBeNull()
	})

	it("says nothing of a dead connection with nothing to send", () => {
		expect(
			homeNotice({ ...quiet, sync: { offline: true, pending: 0 } }),
		).toBeNull()
	})

	it("shows one notice, the one that can lose the most first", () => {
		const all = {
			hasToken: false,
			hasAnswers: true,
			unsaved: false,
			abandoned: 2,
			sync: { offline: true, pending: 3 },
		}
		expect(homeNotice({ ...all, unsaved: true })).toEqual({ kind: "unsaved" })
		expect(homeNotice(all)).toEqual({ kind: "locked" })
		expect(homeNotice({ ...all, hasToken: true })).toEqual({
			kind: "abandoned",
			count: 2,
		})
		expect(homeNotice({ ...all, hasToken: true, abandoned: 0 })).toEqual({
			kind: "offline",
		})
		expect(
			homeNotice({ ...quiet, sync: { offline: false, pending: 1 } }),
		).toEqual({ kind: "pending" })
	})
})
