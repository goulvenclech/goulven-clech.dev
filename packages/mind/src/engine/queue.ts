import type { CardType, Deck, DeckNote } from "$src/deck/exercise"
import { cardKey, type Progress, type Track } from "./progress"

export const DAILY_CARDS = 30
export const DAILY_NEW_CARDS = 10

export interface QueuedCard {
	note: DeckNote
	/** `null` for a card that was never reviewed. */
	track: Track | null
}

export interface QueueInput {
	deck: Deck
	progress: Progress
	type: CardType
	/** The device's day, from `localDay`. */
	today: string
}

/**
 * What is left of today's lesson: due cards (most overdue first), cards failed
 * today and not passed since (an interrupted lesson), then new notes by rank.
 * The limits count cards, not attempts, and include those already seen today.
 */
export function buildQueue({
	deck,
	progress,
	type,
	today,
}: QueueInput): QueuedCard[] {
	const due: { note: DeckNote; track: Track }[] = []
	const failedToday: QueuedCard[] = []
	const unseen: QueuedCard[] = []
	let seenToday = 0
	let startedToday = 0

	const byRank = [...deck.notes].sort((a, b) => a.rank - b.rank)
	for (const note of byRank) {
		const track = progress.tracks.get(cardKey(deck.id, note.id, type)) ?? null
		if (!track) {
			unseen.push({ note, track })
			continue
		}
		if (track.firstDay === today) startedToday++
		if (track.lastDay === today) {
			seenToday++
			if (track.lastGrade === "again") failedToday.push({ note, track })
		} else if (track.dueDay <= today) due.push({ note, track })
	}

	const room = Math.max(0, DAILY_CARDS - seenToday)
	const dueToday = due
		.sort((a, b) =>
			a.track.dueDay < b.track.dueDay
				? -1
				: a.track.dueDay > b.track.dueDay
					? 1
					: 0,
		)
		.slice(0, room)
	const newRoom = Math.max(
		0,
		Math.min(DAILY_NEW_CARDS - startedToday, room - dueToday.length),
	)
	return [...dueToday, ...failedToday, ...unseen.slice(0, newRoom)]
}
