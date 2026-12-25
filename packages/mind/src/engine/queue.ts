import {
	CARD_TYPES,
	type CardType,
	type Deck,
	type DeckNote,
} from "$src/deck/exercise"
import {
	expectedSeconds,
	LESSON_SECONDS,
	paceOf,
	type PricedCard,
} from "./pace"
import {
	atDayStart,
	cardKey,
	type Progress,
	type Track,
	type TrackState,
} from "./progress"
import { chooseExercise, isSentenceVariant } from "./variants"

/** Per pack and day. Fewer when the day's reviews leave no time for them. */
export const DAILY_NEW_CARDS = 20

export interface QueuedCard {
	note: DeckNote
	type: CardType
	/** `null` for a card that was never reviewed. */
	track: Track | null
}

export interface QueueInput {
	deck: Deck
	progress: Progress
	/** The device's day, from `localDay`. */
	today: string
}

/** A card as the day found it. */
interface PlannedCard extends QueuedCard {
	/** `null` for a card that was new that morning. */
	found: TrackState | null
}

type DueCard = PlannedCard & { found: TrackState }

/** Most advanced first, so that started notes move on before others begin. */
const NEW_CARD_CYCLE = CARD_TYPES.toReversed()

/**
 * The cards left in today's lesson, one per note at most: a card must not give
 * away the answer to another. The day's cards are chosen from what the log
 * held before today, so an answer never adds or removes one, and a lesson that
 * is reopened holds exactly what it had left, unless the device's day went
 * back in between. Due cards come first (most overdue first), then cards
 * failed today and not passed since, then new ones.
 */
export function buildQueue({
	deck,
	progress,
	today,
}: QueueInput): QueuedCard[] {
	const due: DueCard[] = []
	const failed: QueuedCard[] = []
	const candidates = emptyPiles()
	const seen = new Set<string>()

	const byRank = [...deck.notes].sort((a, b) => a.rank - b.rank)
	for (const note of byRank) {
		const cards = CARD_TYPES.map((type): PlannedCard => {
			const key = cardKey(deck.id, note.id, type)
			const track = progress.tracks.get(key) ?? null
			return { note, type, track, found: atDayStart(track, today) }
		})

		const seenToday = cards.filter(({ track }) => track?.lastDay === today)
		if (seenToday.length > 0) seen.add(note.id)
		const retry = seenToday.find(({ track }) => track?.lastGrade === "again")
		if (retry) failed.push(retry)

		const [mostOverdue] = cards.filter(isDue(today)).sort(byDueDay)
		if (mostOverdue) due.push(mostOverdue)
		else {
			const next = nextNewCard(cards, today)
			if (next) candidates[next.type].push(next)
		}
	}

	const pace = paceOf(progress, deck, today)
	const seconds = (card: PlannedCard): number =>
		pace * expectedSeconds(pricedOf(card, deck))
	const reviews = fill(due.sort(byDueDay), LESSON_SECONDS, seconds)
	const fresh = fill(
		dealNewCards(candidates, DAILY_NEW_CARDS),
		LESSON_SECONDS - reviews.seconds,
		seconds,
	)

	const left = (cards: readonly PlannedCard[]): QueuedCard[] =>
		cards.filter(({ note }) => !seen.has(note.id))
	return [...left(reviews.cards), ...failed, ...left(fresh.cards)]
}

/** The first cards that fit in `room` seconds: the rest wait for another day. */
function fill<Card>(
	cards: readonly Card[],
	room: number,
	seconds: (card: Card) => number,
): { cards: Card[]; seconds: number } {
	let spent = 0
	const end = cards.findIndex((card) => {
		const cost = seconds(card)
		if (spent + cost > room) return true
		spent += cost
		return false
	})
	return {
		cards: end === -1 ? [...cards] : cards.slice(0, end),
		seconds: spent,
	}
}

const isDue =
	(today: string) =>
	(card: PlannedCard): card is DueCard =>
		card.found !== null && card.found.dueDay <= today

const byDueDay = (a: DueCard, b: DueCard): number =>
	a.found.dueDay < b.found.dueDay ? -1 : a.found.dueDay > b.found.dueDay ? 1 : 0

/** A card is priced as what it will ask: its word, or a sentence. */
function pricedOf({ note, type, found }: PlannedCard, deck: Deck): PricedCard {
	if (!found) return { type, isNew: true, isSentence: false }
	if (type === "write") return { type, isNew: false, isSentence: false }
	const exercises = deck.exercises(note.id, type)
	const { variant } = chooseExercise(exercises, {
		key: cardKey(deck.id, note.id, type),
		passes: found.passes,
		variants: found.variants,
	})
	return {
		type,
		isNew: false,
		isSentence: isSentenceVariant(exercises, variant),
	}
}

type Piles = Record<CardType, PlannedCard[]>

const emptyPiles = (): Piles => ({ listen: [], write: [], cloze: [] })

/**
 * A note is learnt in the order of `CARD_TYPES`, understanding before
 * producing: each type opens once the one before was passed on an earlier day.
 */
function nextNewCard(
	cards: readonly PlannedCard[],
	today: string,
): PlannedCard | null {
	const index = cards.findIndex(({ found }) => found === null)
	if (index === -1) return null
	if (index === 0) return cards[0]
	const passedOn = cards[index - 1].found?.firstPassDay
	return passedOn && passedOn < today ? cards[index] : null
}

/** Deals new cards one type after the other, skipping a type that ran out. */
function dealNewCards(candidates: Piles, count: number): PlannedCard[] {
	const piles = NEW_CARD_CYCLE.map((type) => candidates[type])
	const dealt: PlannedCard[] = []
	for (let round = 0; dealt.length < count; round++) {
		const cards = piles.flatMap((pile) => pile.slice(round, round + 1))
		if (cards.length === 0) break
		dealt.push(...cards)
	}
	return dealt.slice(0, count)
}
