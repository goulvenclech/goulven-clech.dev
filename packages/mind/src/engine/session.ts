import { localDay } from "$src/dates"
import type { CardType, Exercise } from "$src/deck/exercise"
import {
	LOG_SCHEMA_VERSION,
	type CorrectionEntry,
	type Grade,
	type ReviewEntry,
} from "$src/log/schema"
import { compareAnswer, type Comparison } from "./answer"
import { cardKey } from "./progress"
import { buildQueue, type QueueInput } from "./queue"
import { chooseExercise, type VariantHistory } from "./variants"

/** Cards shown before a new or failed one comes back, when there are enough. */
const RETURN_AFTER = 4

const MAX_ANSWER_LENGTH = 200
const MAX_DURATION_MS = 3_600_000

interface Step {
	kind: "learn" | "test"
	exercise: Exercise
	exercises: readonly Exercise[]
	history: VariantHistory
}

export interface Feedback {
	passed: boolean
	/** What was typed against the canonical spelling. */
	comparison: Comparison
	/** Whether "I was right" applies: something was typed, and refused. */
	canOverrule: boolean
	review: ReviewEntry
}

/** What the screen shows now. */
export type Phase =
	/** A new card with its answer; `continueSession` moves on. */
	| { kind: "learn"; exercise: Exercise }
	/** Awaiting `gradeAnswer` (listen) or `submitAnswer` (write, cloze). */
	| { kind: "test"; exercise: Exercise }
	/** After a typed answer; `overruleAnswer` or `continueSession`. */
	| { kind: "feedback"; exercise: Exercise; feedback: Feedback }
	| { kind: "done" }

export interface Session {
	readonly deck: string
	readonly type: CardType
	/** Cards in this session, and how many are behind the learner. */
	readonly total: number
	readonly passed: number
	readonly phase: Phase
	/** Internal: the current step, then what follows. */
	readonly steps: readonly Step[]
}

/** Identity and time of a log entry. */
export interface Stamp {
	id: string
	at: string
	day: string
}

/** One per logged action. The only impure function of the engine. */
export function createStamp(now = new Date()): Stamp {
	return {
		id: crypto.randomUUID(),
		at: now.toISOString(),
		day: localDay(now),
	}
}

/** Resumes an interrupted lesson too: the log alone says what is left. */
export function startSession(input: QueueInput): Session {
	const { deck, type } = input
	const steps = buildQueue(input).map(({ note, track }): Step => {
		const exercises = deck.exercises(note.id, type)
		const history = {
			key: cardKey(deck.id, note.id, type),
			passes: track?.passes ?? 0,
			variants: track?.variants ?? [],
		}
		return {
			kind: track ? "test" : "learn",
			exercise: chooseExercise(exercises, history),
			exercises,
			history,
		}
	})
	return moveTo({ deck: deck.id, type, total: steps.length, passed: 0 }, steps)
}

/** Leaves a card being learnt, or the feedback on a typed answer. */
export function continueSession(session: Session): Session {
	const [step, ...rest] = session.steps
	const { phase } = session
	if (phase.kind === "learn")
		return moveTo(session, comeBack(rest, { ...step, kind: "test" }))
	if (phase.kind === "feedback")
		return leaveCard(session, phase.feedback.passed)
	throw new Error(`nothing to continue from: ${phase.kind}`)
}

/** Self-graded cards: logs the grade and moves to the next card. */
export function gradeAnswer(
	session: Session,
	{ grade, ms, stamp }: { grade: Grade; ms?: number; stamp: Stamp },
): { session: Session; entry: ReviewEntry } {
	const exercise = testedExercise(session)
	if (exercise.type !== "listen")
		throw new Error(`${exercise.type} cards are typed, not self-graded`)
	return {
		session: leaveCard(session, grade === "good"),
		entry: reviewOf(session, exercise, { grade, ms, stamp }),
	}
}

/** Typed cards: compares, logs the outcome and shows the feedback. */
export function submitAnswer(
	session: Session,
	{ typed, ms, stamp }: { typed: string; ms?: number; stamp: Stamp },
): { session: Session; entry: ReviewEntry } {
	const exercise = testedExercise(session)
	if (exercise.type === "listen")
		throw new Error("listen cards are self-graded, not typed")
	const comparison = compareAnswer(typed, exercise.answer)
	const passed = comparison.correct
	const entry = reviewOf(session, exercise, {
		grade: passed ? "good" : "again",
		answer: typed.slice(0, MAX_ANSWER_LENGTH),
		ms,
		stamp,
	})
	const feedback: Feedback = {
		passed,
		comparison,
		canOverrule: !passed && typed.trim() !== "",
		review: entry,
	}
	return {
		session: { ...session, phase: { kind: "feedback", exercise, feedback } },
		entry,
	}
}

/** "I was right": the refused answer counts as passed and will not return. */
export function overruleAnswer(
	session: Session,
	stamp: Stamp,
): { session: Session; entry: CorrectionEntry } {
	const { phase } = session
	if (phase.kind !== "feedback" || !phase.feedback.canOverrule)
		throw new Error("no refused answer to overrule")
	return {
		session: {
			...session,
			phase: {
				...phase,
				feedback: { ...phase.feedback, passed: true, canOverrule: false },
			},
		},
		entry: {
			kind: "correction",
			schemaVersion: LOG_SCHEMA_VERSION,
			...stamp,
			corrects: phase.feedback.review.id,
			grade: "good",
		},
	}
}

function testedExercise({ phase }: Session): Exercise {
	if (phase.kind !== "test") throw new Error(`no card to grade: ${phase.kind}`)
	return phase.exercise
}

function reviewOf(
	{ deck }: Session,
	{ noteId, type, variant }: Exercise,
	{
		grade,
		answer,
		ms,
		stamp,
	}: { grade: Grade; answer?: string; ms?: number; stamp: Stamp },
): ReviewEntry {
	return {
		kind: "review",
		schemaVersion: LOG_SCHEMA_VERSION,
		...stamp,
		deck,
		note: noteId,
		type,
		variant,
		grade,
		...(answer !== undefined && { answer }),
		// A phone left on the table is not a slow answer, but it must still log.
		...(ms !== undefined && {
			ms: Math.min(Math.max(0, Math.round(ms)), MAX_DURATION_MS),
		}),
	}
}

function leaveCard(session: Session, passed: boolean): Session {
	const [step, ...rest] = session.steps
	if (passed) return moveTo({ ...session, passed: session.passed + 1 }, rest)
	const history = {
		...step.history,
		variants: [...step.history.variants, step.exercise.variant],
	}
	const exercise = chooseExercise(step.exercises, history)
	return moveTo(session, comeBack(rest, { ...step, exercise, history }))
}

const comeBack = (steps: readonly Step[], step: Step): Step[] => [
	...steps.slice(0, RETURN_AFTER),
	step,
	...steps.slice(RETURN_AFTER),
]

function moveTo(
	session: Pick<Session, "deck" | "type" | "total" | "passed">,
	steps: readonly Step[],
): Session {
	const [current] = steps
	return {
		...session,
		steps,
		phase: current
			? { kind: current.kind, exercise: current.exercise }
			: { kind: "done" },
	}
}
