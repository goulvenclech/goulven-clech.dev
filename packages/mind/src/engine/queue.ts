import {
	CARD_TYPES,
	type CardType,
	type Deck,
	type DeckNote,
} from "$src/deck/exercise"
import { cardKey, type Progress, type Track } from "./progress"

/** Per pack and day, all card types together. */
export const DAILY_CARDS = 30
export const DAILY_NEW_CARDS = 10

export interface QueuedCard {
	note: DeckNote
	type: CardType
	/** `null` for a card that was never reviewed. */
	track: Track | null
}

type TrackedCard = QueuedCard & { track: Track }

export interface QueueInput {
	deck: Deck
	progress: Progress
	/** The device's day, from `localDay`. */
	today: string
}

/** Most advanced first, so that started notes move on before others begin. */
const NEW_CARD_CYCLE = CARD_TYPES.toReversed()

/**
 * The cards left in today's lesson, one per note at most: a card must not give
 * away the answer to another. Due cards come first (most overdue first), then
 * cards failed today and not passed since, then new ones. The limits count
 * cards, not attempts, and include those already seen today, so a lesson that
 * is reopened holds exactly what it had left.
 */
export function buildQueue({
	deck,
	progress,
	today,
}: QueueInput): QueuedCard[] {
	const due: TrackedCard[] = []
	const failed: TrackedCard[] = []
	const started = emptyPiles()
	const candidates = emptyPiles()
	let seen = 0

	const byRank = [...deck.notes].sort((a, b) => a.rank - b.rank)
	for (const note of byRank) {
		const cards = CARD_TYPES.map((type): QueuedCard => {
			const key = cardKey(deck.id, note.id, type)
			return { note, type, track: progress.tracks.get(key) ?? null }
		})
		const tracked = cards.filter(isTracked)

		const seenToday = tracked.filter(({ track }) => track.lastDay === today)
		if (seenToday.length > 0) {
			seen += seenToday.length
			for (const card of seenToday)
				if (card.track.firstDay === today) started[card.type].push(card)
			const retry = seenToday.find(({ track }) => track.lastGrade === "again")
			if (retry) failed.push(retry)
			continue
		}

		const [mostOverdue] = tracked
			.filter(({ track }) => track.dueDay <= today)
			.sort(byDueDay)
		if (mostOverdue) {
			due.push(mostOverdue)
			continue
		}

		const next = nextNewCard(cards, today)
		if (next) candidates[next.type].push(next)
	}

	const room = Math.max(0, DAILY_CARDS - seen)
	const dueToday = due.sort(byDueDay).slice(0, room)
	const startedCount = Object.values(started).flat().length
	const newRoom = Math.max(
		0,
		Math.min(DAILY_NEW_CARDS - startedCount, room - dueToday.length),
	)
	const fresh = dealNewCards(started, candidates, startedCount + newRoom)
	return [...dueToday, ...failed, ...fresh.slice(0, newRoom)]
}

type Piles = Record<CardType, QueuedCard[]>

const emptyPiles = (): Piles => ({ listen: [], write: [], cloze: [] })

const isTracked = (card: QueuedCard): card is TrackedCard => card.track !== null

const byDueDay = (a: TrackedCard, b: TrackedCard): number =>
	a.track.dueDay < b.track.dueDay ? -1 : a.track.dueDay > b.track.dueDay ? 1 : 0

/**
 * A note is learnt in the order of `CARD_TYPES`, understanding before
 * producing: each type opens once the one before was passed on an earlier day.
 */
function nextNewCard(
	cards: readonly QueuedCard[],
	today: string,
): QueuedCard | null {
	const index = cards.findIndex(({ track }) => track === null)
	if (index === -1) return null
	if (index === 0) return cards[0]
	const passedOn = cards[index - 1].track?.firstPassDay
	return passedOn && passedOn < today ? cards[index] : null
}

/**
 * Deals the day's new cards one type after the other, skipping a type that ran
 * out. Cards already started today are dealt again first, then left out: the
 * rest of an interrupted lesson keeps the same mix.
 */
function dealNewCards(
	started: Piles,
	candidates: Piles,
	budget: number,
): QueuedCard[] {
	const piles = NEW_CARD_CYCLE.map((type) => [
		...started[type],
		...candidates[type],
	])
	const dealt: QueuedCard[] = []
	for (let round = 0; dealt.length < budget; round++) {
		const cards = piles.flatMap((pile) => pile.slice(round, round + 1))
		if (cards.length === 0) break
		dealt.push(...cards)
	}
	return dealt.slice(0, budget).filter(({ track }) => track === null)
}
