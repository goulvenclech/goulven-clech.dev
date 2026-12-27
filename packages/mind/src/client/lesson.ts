import {
	continueSession,
	createStamp,
	gradeAnswer,
	overruleAnswer,
	submitAnswer,
	type Session,
} from "$src/engine"
import type { Exercise, Judge } from "$src/deck/exercise"
import type { Grade, LogEntry } from "$src/log/schema"

/** Within a double tap, the second was meant for what the first replaced. */
export const SETTLE_MS = 300

/** What a listen card shows before it is graded; the engine has no word on it. */
export type Side = "sound" | "text" | "answer"

export interface Lesson {
	readonly session: Session
	readonly side: Side
	/** A typed card's answer, or what was heard on a listen card. */
	readonly typed: string
	/** "Read it instead": the Finnish in place of its sound. */
	readText(): void
	/** `heard` is what was typed first; it may be empty and never grades. */
	reveal(heard?: string): void
	check(typed: string): void
	grade(grade: Grade): void
	/** Shows the card again after something covered it, as if it were new. */
	resume(): void
	/** "I was right" also moves on. */
	overrule(): void
	next(): void
}

/**
 * The session as the screen drives it. An action that does not fit the card
 * shown is dropped, where the engine would throw.
 */
export function createLesson({
	session,
	judge,
	record,
	onChange,
	now = () => performance.now(),
	stamp = createStamp,
}: {
	session: Session
	judge: Judge
	record: (entry: LogEntry) => void
	onChange: () => void
	now?: () => number
	stamp?: typeof createStamp
}): Lesson {
	let side: Side = "sound"
	let typed = ""
	let cardShownAt = now()
	let changedAt = cardShownAt

	const show = (next: Session) => {
		session = next
		changedAt = now()
		onChange()
	}
	const showCard = (next: Session) => {
		side = "sound"
		typed = ""
		cardShownAt = now()
		show(next)
	}
	const settled = () => now() - changedAt >= SETTLE_MS
	const tested = (): Exercise | null =>
		settled() && session.phase.kind === "test" ? session.phase.exercise : null
	const answerTime = () => now() - cardShownAt

	const turn = (to: Side) => {
		if (tested()?.type !== "listen" || side === "answer") return
		side = to
		show(session)
	}

	return {
		get session() {
			return session
		},
		get side() {
			return side
		},
		get typed() {
			return typed
		},
		resume: () => show(session),
		readText: () => turn("text"),
		reveal(heard = "") {
			if (tested()?.type !== "listen" || side === "answer") return
			typed = heard.trim()
			turn("answer")
		},
		check(answer) {
			const exercise = tested()
			if (!exercise || exercise.type === "listen") return
			typed = answer.trim()
			const answered = submitAnswer(session, {
				typed,
				ms: answerTime(),
				stamp: stamp(),
				judge,
			})
			record(answered.entry)
			show(answered.session)
		},
		grade(grade) {
			if (tested()?.type !== "listen" || side !== "answer") return
			const graded = gradeAnswer(session, {
				grade,
				heard: typed,
				ms: answerTime(),
				stamp: stamp(),
			})
			record(graded.entry)
			showCard(graded.session)
		},
		overrule() {
			const { phase } = session
			if (!settled() || phase.kind !== "feedback") return
			if (!phase.feedback.canOverrule) return
			const overruled = overruleAnswer(session, stamp())
			record(overruled.entry)
			showCard(continueSession(overruled.session))
		},
		next() {
			const { kind } = session.phase
			if (!settled() || (kind !== "learn" && kind !== "feedback")) return
			showCard(continueSession(session))
		},
	}
}

/** Cards that say their question: it gives no answer away. */
const isAloud = ({ type }: Exercise) => type === "listen" || type === "find"

/** The clip a card may play now; none while its answer is still a question. */
export function clipOf({ phase }: Session): string | undefined {
	switch (phase.kind) {
		case "learn":
		case "feedback":
			return phase.exercise.audio
		case "test":
			return isAloud(phase.exercise) ? phase.exercise.audio : undefined
		case "done":
			return undefined
	}
}

/** Cards that open with their sound. */
export const startsWithSound = ({ phase }: Session): boolean =>
	(phase.kind === "learn" || phase.kind === "test") && isAloud(phase.exercise)

/**
 * Every clip the lesson can need, in the order it will. A card that is missed
 * comes back as another of its exercises, which must play offline too: a
 * listen card as its word alone, any other as each of its sentences in turn.
 */
export const clipsOf = ({ steps }: Session): string[] => [
	...new Set(
		steps
			.flatMap(({ exercise, exercises }) =>
				exercise.type === "listen"
					? [exercise, exercises[0]]
					: [exercise, ...exercises],
			)
			.map(({ audio }) => audio)
			.filter((audio) => audio !== undefined),
	),
]
