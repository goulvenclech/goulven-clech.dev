import type { FinnishDeck, PlaceKind } from "$src/deck/compiled"
import type { FinnishFindExercise } from "$src/deck/exercise"
import { mapCards, outcomeOf } from "$src/map/findCard"
import { loadMap } from "$src/map/mapData"
import { createMap, type Drawn, type Mark } from "$src/map/mapView"
import { strings as mapText } from "$src/map/strings"
import { tick, type Face, type LessonScreen } from "./card"
import { el } from "./dom"
import { exampleLine, soundButton } from "./sheet"
import { strings } from "./strings"

const text = strings.lesson
const LANG = "fi"

const DRAWN: Record<PlaceKind, Drawn> = {
	town: "point",
	lake: "area",
	river: "line",
}

/** Where a place is, asked aloud and answered by a tap. */
export function finnishFindCard({ places }: FinnishDeck) {
	const maps = mapCards()
	const markOf = (id: string, as: Mark["as"]): Mark => ({
		id,
		as,
		name: places.get(id)?.name,
	})

	return (screen: LessonScreen, exercise: FinnishFindExercise): Face => {
		const { sound, onReplay, lesson } = screen
		const { phase } = lesson.session
		const { fi, answer, example, map } = exercise
		const { name, kind } = places.get(answer)!
		const feedback = phase.kind === "feedback" ? phase.feedback : null
		const draw = () =>
			createMap(DRAWN[kind], mapText.findLabel(name), () => loadMap(map))
		// Two lines at this size are as tall as the button: the map stays put.
		const given = el(
			"div",
			{ class: "given has-audio is-wrap" },
			soundButton("ear", sound, onReplay),
			el("span", { lang: LANG }, fi, feedback?.passed ? tick() : null),
		)
		if (phase.kind === "test") {
			const targets = [...places.keys()].filter(
				(id) => places.get(id)!.kind === kind,
			)
			return maps.question(screen, {
				given,
				draw,
				targets,
				among: targets,
				announce: [el("p", { lang: LANG }, fi)],
			})
		}

		const other = feedback?.passed ? undefined : places.get(lesson.typed)?.name
		const found = {
			given,
			marks: [
				...(other ? [markOf(lesson.typed, "wrong")] : []),
				markOf(answer, "right"),
			],
			more: el("div", { class: "more" }, exampleLine(example)),
			announce: [
				el(
					"p",
					{},
					feedback ? outcomeOf(feedback, other) : `${text.fresh}. ${name}.`,
				),
				el("p", { lang: LANG }, example.fi),
				el("p", {}, example.en),
			],
		}
		return feedback
			? maps.answer(screen, feedback, found)
			: maps.presentation(screen, { ...found, draw })
	}
}
