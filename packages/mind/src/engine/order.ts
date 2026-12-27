import { CARD_TYPES, type CardType } from "$src/deck/exercise"
import { hash } from "./hash"
import { isPresented, type QueuedCard } from "./queue"

/** Other cards shown before a presented or failed one comes back. */
export const CARDS_BETWEEN = 3

export interface PlannedStep {
	/** `learn` presents a card with its answer, `test` asks for it. */
	kind: "learn" | "test"
	card: QueuedCard
}

interface Lane {
	total: number
	/** What is left, in the order it must be shown. */
	steps: PlannedStep[]
}

/**
 * Orders a lesson for variety: types are spread over its whole length, and one
 * type rarely comes three times in a row. A note's first card is presented, then
 * tested at least `CARDS_BETWEEN` cards later, when there are enough cards to put
 * between.
 */
export function arrangeLesson(
	cards: readonly QueuedCard[],
	today: string,
): PlannedStep[] {
	if (cards.some(({ type }) => !PLACE_TYPES.includes(type)))
		return arrange(cards, today)
	const isTapped = ({ type }: QueuedCard) => type === "find"
	return [
		// Tapped on a map: first, so that a phone opens its keyboard once.
		...inGroups(cards.filter(isTapped), today),
		...inGroups(
			cards.filter((card) => !isTapped(card)),
			today,
		),
	]
}

const PLACE_TYPES: readonly CardType[] = ["find", "name", "capital", "flag"]

/**
 * Among words, a place to tap or a photo that is new is one more note first met
 * by ear. Lanes are spread over the lesson, so a few of them in one of their own
 * would each be asked long after they were shown.
 */
const laneOf = (card: QueuedCard): CardType =>
	card.type === "find" || (card.type === "write" && isPresented(card))
		? "listen"
		: card.type

/**
 * A place is presented once for each of its types, so their presentations add
 * up: they come in groups of four, of any type, each followed by its tests and
 * a share of the known cards.
 */
function inGroups(cards: readonly QueuedCard[], today: string): PlannedStep[] {
	const size = CARDS_BETWEEN + 1
	const left = mixed(cards.filter(isPresented), today)
	let plan: PlannedStep[] = []
	let waiting = mixed(
		cards.filter((card) => !isPresented(card)),
		today,
	).map(test)
	while (left.length > 0) {
		const group = left.splice(0, size)
		// Fewer than four are too close to their own tests: others go between.
		const between = waiting.splice(0, size - group.length)
		const shown = [...plan, ...group.map(learn)]
		const next = weave(
			[...between, ...group.map(test), ...waiting],
			today,
			shown,
		)
		const groupsLeft = Math.ceil(left.length / size)
		const share = Math.floor((waiting.length * groupsLeft) / (groupsLeft + 1))
		const kept = groupsLeft > 0 ? Math.max(share, size - left.length) : 0
		plan = next.slice(0, next.length - kept)
		waiting = next.slice(plan.length)
	}
	return [...plan, ...waiting]
}

const learn = (card: QueuedCard): PlannedStep => ({ kind: "learn", card })
const test = (card: QueuedCard): PlannedStep => ({ kind: "test", card })

const mixed = (cards: readonly QueuedCard[], today: string): QueuedCard[] =>
	weave(cards.map(test), today).map(({ card }) => card)

function arrange(cards: readonly QueuedCard[], today: string): PlannedStep[] {
	return weave(
		CARD_TYPES.flatMap((type) =>
			laneSteps(cards.filter((card) => laneOf(card) === type)),
		),
		today,
	)
}

/** Adds the steps to a plan, the types mixed and each type in its own order. */
function weave(
	steps: readonly PlannedStep[],
	today: string,
	before: readonly PlannedStep[] = [],
): PlannedStep[] {
	// Ties go to the first lane: this order settles them, differently each day.
	const tieRank = (type: CardType) => hash(`${today}:${type}`)
	const lanes = CARD_TYPES.toSorted((a, b) => tieRank(b) - tieRank(a)).map(
		(type): Lane => {
			const own = steps.filter(({ card }) => laneOf(card) === type)
			return { total: own.length, steps: own }
		},
	)
	const plan = [...before]
	for (;;) {
		const open = lanes.filter((lane) => lane.steps.length > 0)
		if (open.length === 0) return plan
		const ready = open.filter((lane) => !comesTooSoon(plan, lane.steps[0]))
		const lane = pickLane(ready.length > 0 ? ready : open, open, plan)
		plan.push(...lane.steps.splice(0, 1))
	}
}

/**
 * Where a card comes back among the steps left: after `CARDS_BETWEEN` others,
 * then at the first place that makes no run of three.
 */
export function returnIndex(
	upcoming: readonly CardType[],
	type: CardType,
): number {
	const earliest = Math.min(CARDS_BETWEEN, upcoming.length)
	for (let index = earliest; index <= upcoming.length; index++) {
		const before = countWhile(upcoming.slice(0, index).reverse(), type)
		const after = countWhile(upcoming.slice(index), type)
		if (before + 1 + after <= 2) return index
	}
	return earliest
}

/**
 * New notes are presented in groups large enough to separate each presentation
 * from its test, and small enough to be remembered. A group that is too small
 * borrows cards already known to fill the gap.
 */
function laneSteps(cards: readonly QueuedCard[]): PlannedStep[] {
	const presented = cards.filter(isPresented)
	const known = cards.filter((card) => !isPresented(card))
	const enough = CARDS_BETWEEN + 1
	const borrowed =
		presented.length > 0 ? Math.max(0, enough - presented.length) : 0

	const groupCount = Math.max(1, Math.floor(presented.length / enough))
	const bound = (group: number) =>
		Math.floor((group * presented.length) / groupCount)
	const steps: PlannedStep[] = []
	const add = (kind: PlannedStep["kind"], added: readonly QueuedCard[]) =>
		steps.push(...added.map((card) => ({ kind, card })))
	for (let group = 0; group < groupCount; group++) {
		const members = presented.slice(bound(group), bound(group + 1))
		add("learn", members)
		add("test", known.slice(0, borrowed))
		add("test", members)
	}
	add("test", known.slice(borrowed))
	return steps
}

function comesTooSoon(
	plan: readonly PlannedStep[],
	next: PlannedStep,
): boolean {
	return (
		next.kind === "test" &&
		plan.slice(-CARDS_BETWEEN).some(({ card }) => card === next.card)
	)
}

function pickLane(
	choices: readonly Lane[],
	open: readonly Lane[],
	plan: readonly PlannedStep[],
): Lane {
	const previous = plan.map(({ card }) => card.type).reverse()
	const isVaried = ({ steps }: Lane) =>
		countWhile(previous, steps[0].card.type) < 2
	const stepsLeft = open.reduce((sum, { steps }) => sum + steps.length, 0)

	const varied = choices.filter(isVaried)
	const pool = varied.length > 0 ? varied : choices
	const presenting = choices.find(({ steps }) => steps[0].kind === "learn")
	if (presenting) {
		const presentations = presenting.steps.filter(
			({ kind }) => kind === "learn",
		).length
		// In a very short lesson, the gap before the test beats variety.
		if (stepsLeft - presentations - 2 < CARDS_BETWEEN) return presenting
	}

	// A type this frequent needs all the others as separators from now on.
	const crowding = pool.find(
		({ steps }) => steps.length > 2 * (stepsLeft - steps.length),
	)
	if (crowding) return crowding

	// Early presentations leave the most cards before their test.
	if (presenting && pool.includes(presenting)) return presenting

	const urgency = ({ steps, total }: Lane) => steps.length / total
	return pool.reduce((best, lane) =>
		urgency(lane) > urgency(best) ? lane : best,
	)
}

function countWhile(types: readonly CardType[], type: CardType): number {
	const end = types.findIndex((other) => other !== type)
	return end === -1 ? types.length : end
}
