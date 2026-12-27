import type { CardSet, Face, LessonScreen } from "./card"
import { el } from "./dom"
import { button, closeButton } from "./sheet"
import { strings } from "./strings"

const text = strings.lesson

export function lessonView(
	screen: LessonScreen,
	cards: CardSet,
): {
	element: HTMLElement
	announce: Node[]
} {
	const { lesson, unsaved, onLeave } = screen
	const { session } = lesson
	const { phase, total, passed } = session
	// The last answer of a lesson can fail to save too, with no card behind it.
	const exercise = phase.kind === "done" ? null : phase.exercise
	const face =
		unsaved || !exercise ? unsavedFace(screen) : cards.face(screen, exercise)

	const says = saying(screen)

	const zones = [
		el(
			"p",
			{ class: "kind" },
			exercise && cards.icon(exercise),
			exercise &&
				(phase.kind === "learn"
					? el("span", {}, text.fresh)
					: cards.name(exercise)),
			el("span", { class: "says" }, says),
		),
		face.given,
		face.reply ?? el("div"),
		face.more ?? el("div"),
		el("div", { class: "acts" }, ...face.actions),
	]
	const body = face.onSubmit ? [formOf(zones, face.onSubmit)] : zones
	const left = total - passed
	return {
		element: el(
			"div",
			{ class: "lesson" },
			el(
				"div",
				{ class: "sheet" },
				el(
					"div",
					{ class: "bar" },
					closeButton(text.leave, onLeave),
					el(
						"div",
						{ class: "line", role: "img", "aria-label": text.progress(left) },
						...Array.from({ length: total }, (_, index) =>
							el("i", { class: index < passed && "on" }),
						),
					),
					el("span", { "aria-hidden": "true" }, String(left)),
				),
				...body,
			),
		),
		announce: [...(says ? [el("p", {}, says)] : []), ...(face.announce ?? [])],
	}
}

/** The one line beside the card's type; the sentence takes over when unsaved. */
export function saying(screen: LessonScreen): string {
	const { notice, sound, lesson, unsaved } = screen
	if (unsaved) return ""
	if (notice) return text[notice]
	const { phase } = lesson.session
	const bigButton =
		phase.kind === "test" &&
		phase.exercise.type === "listen" &&
		lesson.side !== "answer"
	return sound === "failed" && !bigButton ? text.silent : ""
}

function formOf(zones: Node[], onSubmit: () => void): HTMLFormElement {
	const form = el("form", { novalidate: true }, ...zones)
	form.addEventListener("submit", (event) => {
		event.preventDefault()
		onSubmit()
	})
	return form
}

function unsavedFace({ onRetrySave }: LessonScreen): Face {
	return {
		given: el("p", { class: "given" }, text.unsaved),
		more: el(
			"div",
			{ class: "more" },
			el("p", { class: "note" }, text.unsavedHelp),
		),
		actions: [
			button("main", {
				label: strings.retry,
				hint: "Enter",
				focus: true,
				key: "enter",
				onPress: onRetrySave,
			}),
		],
		announce: [el("p", {}, `${text.unsaved} ${text.unsavedHelp}`)],
	}
}
