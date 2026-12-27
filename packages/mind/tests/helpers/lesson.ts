import type { CardSet, LessonScreen } from "$src/client/card"
import { createLesson, SETTLE_MS, type Lesson } from "$src/client/lesson"
import { lessonView } from "$src/client/lessonView"
import type { Deck } from "$src/deck/exercise"
import { replayLog, startSession } from "$src/engine"
import type { LogEntry } from "$src/log/schema"
import { uuid } from "./log"

const today = "2026-01-01"

/** The first lesson on a deck, drawn on the page. Its answers go to `log`. */
export function openLesson(
	deck: Deck,
	cards: CardSet,
	log: LogEntry[],
	screen: Partial<LessonScreen> = {},
): Lesson {
	let clock = 0
	const render = () => {
		const shown = { lesson, sound: "idle", notice: null, ...screen }
		const { element } = lessonView(shown as LessonScreen, cards)
		document.body.replaceChildren(element)
	}
	const lesson = createLesson({
		session: startSession({ deck, progress: replayLog([]), today }),
		judge: cards.judge,
		record: (entry) => log.push(entry),
		onChange: () => render(),
		now: () => (clock += SETTLE_MS),
		stamp: () => ({
			id: uuid(log.length + 1),
			at: `${today}T08:00:00.000Z`,
			day: today,
		}),
	})
	render()
	return lesson
}

export const text = (selector: string) =>
	document.querySelector(selector)?.textContent ?? null
