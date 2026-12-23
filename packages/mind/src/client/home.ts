import type { Deck } from "$src/deck/exercise"
import { homeSummary, type FlameState, type Progress } from "$src/engine"
import type { Pack } from "./packs"

/** A pack's cards: on their way, failed, or here. */
export type DeckSlot = Deck | "loading" | "failed"

export interface PackModel {
	id: string
	title: string
	/** `idle`: nothing to do today, and nothing was done either. */
	state: "loading" | "failed" | "ready" | "done" | "idle"
	cardsLeft: number
	daysSinceLesson: number | null
}

export type HomeNotice =
	| { kind: "unsaved" }
	| { kind: "locked" }
	| { kind: "abandoned"; count: number }
	| { kind: "offline" }
	| { kind: "pending" }
	| null

export interface HomeModel {
	fire: FlameState
	packs: PackModel[]
}

/** Whether a review was logged today, in any pack, on any device. */
export const isLitOn = (day: string, { reviews }: Progress): boolean =>
	reviews.some((review) => review.day === day)

export function homeModel({
	packs,
	slots,
	progress,
	today,
}: {
	packs: readonly Pack[]
	slots: ReadonlyMap<string, DeckSlot>
	progress: Progress
	today: string
}): HomeModel {
	const decks = [...slots.values()].filter((slot) => typeof slot !== "string")
	const { flame, lessons } = homeSummary({ decks, progress, today })
	return {
		fire: flame.state,
		packs: packs.map(({ id, title }): PackModel => {
			const lesson = lessons.find(({ deck }) => deck === id)
			if (!lesson) {
				const state = slots.get(id) === "failed" ? "failed" : "loading"
				return { id, title, state, cardsLeft: 0, daysSinceLesson: null }
			}
			const { cardsLeft, done, daysSinceLesson } = lesson
			const state = !done ? "ready" : daysSinceLesson === 0 ? "done" : "idle"
			return { id, title, state, cardsLeft, daysSinceLesson }
		}),
	}
}

/** One at a time: the first that needs the learner, or explains the most. */
export function homeNotice({
	hasToken,
	hasAnswers,
	unsaved,
	abandoned,
	sync,
}: {
	hasToken: boolean
	/** Without any, a missing password is only a first visit. */
	hasAnswers: boolean
	/** Answers that only this page still holds. */
	unsaved: boolean
	abandoned: number
	/** The last sync, `null` until one ends. */
	sync: { offline: boolean; pending: number } | null
}): HomeNotice {
	if (unsaved) return { kind: "unsaved" }
	if (!hasToken && hasAnswers) return { kind: "locked" }
	if (abandoned > 0) return { kind: "abandoned", count: abandoned }
	if (!sync || sync.pending === 0) return null
	return { kind: sync.offline ? "offline" : "pending" }
}
