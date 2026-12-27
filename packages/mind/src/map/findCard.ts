import { nextButton, type Face, type LessonScreen } from "$src/client/card"
import { el } from "$src/client/dom"
import { strings as app } from "$src/client/strings"
import type { FindExercise, Judgement } from "$src/deck/exercise"
import type { Feedback } from "$src/engine"
import type { AtlasMap, Mark, Reach } from "./mapView"
import { strings } from "./strings"

const text = app.lesson

/** The place to find, in the words of its pack. */
export interface Quest {
	/** Above the map. */
	given: HTMLElement
	draw(): AtlasMap
	/** All that can be picked, and those that the answer is one of. */
	targets: readonly string[]
	among: readonly string[]
	announce: Node[]
}

/** What its answer shows, on the same map. */
export interface Found {
	given: HTMLElement
	marks: readonly Mark[]
	/** A country tinted around the marks. */
	home?: string
	more?: HTMLElement
	announce: Node[]
}

export const judgeTap = (
	picked: string,
	{ answer }: FindExercise,
): Judgement =>
	picked === answer
		? { verdict: "exact" }
		: { verdict: "mistaken", other: picked || null }

/** Read out: how the tap went, with the wrong place in the words of a sentence. */
export const outcomeOf = ({ passed }: Feedback, picked?: string): string => {
	if (passed) return `${text.right}.`
	return picked
		? `${strings.youPicked(picked)} ${strings.shown}`
		: strings.shown
}

/** The cards of a lesson that hold a map: an answer keeps its question's. */
export function mapCards() {
	let open: { phase: unknown; map: AtlasMap; picked: string } | null = null

	function openOn({ lesson }: LessonScreen, draw: () => AtlasMap) {
		const { phase } = lesson.session
		if (!open || (open.phase !== phase && phase.kind !== "feedback"))
			open = { phase, map: draw(), picked: "" }
		return open
	}
	const asReply = ({ element }: AtlasMap) => {
		element.classList.add("is-reply")
		return element
	}

	const shown = (
		{ lesson }: LessonScreen,
		map: AtlasMap,
		reach: Reach,
		{ given, marks, home, more, announce }: Found,
	): Face => {
		map.show(marks, reach, home)
		return {
			given,
			reply: asReply(map),
			more,
			actions: [nextButton({ onPress: lesson.next })],
			announce,
		}
	}

	return {
		mapOf: (screen: LessonScreen, draw: () => AtlasMap): AtlasMap =>
			openOn(screen, draw).map,

		question(screen: LessonScreen, quest: Quest): Face {
			const { lesson } = screen
			const asked = openOn(screen, quest.draw)
			const label = el("span")
			const update = () => {
				label.textContent = asked.picked ? text.check : text.unknown
			}
			asked.map.ask(quest.targets, quest.among, (id) => {
				asked.picked = id ?? ""
				update()
			})
			update()
			const check = el(
				"button",
				{ type: "button", class: "btn is-main", "data-key": "enter" },
				label,
				el("kbd", { "aria-hidden": "true" }, "Enter"),
			)
			check.addEventListener("click", () => lesson.check(asked.picked))
			return {
				given: quest.given,
				reply: asReply(asked.map),
				actions: [check],
				announce: quest.announce,
			}
		},

		answer(screen: LessonScreen, { passed }: Feedback, found: Found): Face {
			return shown(screen, open!.map, passed ? "here" : "close", found)
		},

		/** Shown with its answer before it is asked for. */
		presentation(
			screen: LessonScreen,
			{ draw, ...found }: Found & Pick<Quest, "draw">,
		): Face {
			return shown(screen, openOn(screen, draw).map, "close", found)
		},
	}
}
