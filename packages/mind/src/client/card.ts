import type { Exercise, Judge } from "$src/deck/exercise"
import type { Session } from "$src/engine"
import type { Player, Sound } from "./audio"
import { el } from "./dom"
import { icons } from "./icons"
import type { Lesson } from "./lesson"
import { button, FOCUS_ATTRIBUTE, KEEPER_FOCUS } from "./sheet"
import { strings } from "./strings"
import { ANSWER_LINE } from "./typesetting"

/** What the cards of every pack are made of. */

const text = strings.lesson

/** How a pack asks its questions. The shell around them is `lessonView`. */
export interface CardSet {
	judge: Judge
	/** Beside the card's type while it is asked. */
	icon(exercise: Exercise): SVGElement
	name(exercise: Exercise): HTMLElement
	face(screen: LessonScreen, exercise: Exercise): Face
	/** Fetches early what the lesson will show, so that it goes on offline. */
	preload(session: Session, player: Player): void
}

export type LessonNotice = "offline" | "newDay" | null

export interface LessonScreen {
	lesson: Lesson
	sound: Sound
	notice: LessonNotice
	/** The last answers did not reach storage. */
	unsaved: boolean
	/** A phone: its keyboard stays up between two typed cards. */
	touch: boolean
	onLeave: () => void
	onReplay: () => void
	onRetrySave: () => void
}

/** The four zones between a card's type and the bottom of the sheet. */
export interface Face {
	given: HTMLElement
	reply?: Node | null
	more?: Node | null
	actions: Node[]
	onSubmit?: () => void
	/** Said to screen readers when the face appears. */
	announce?: Node[]
}

export type Child = Node | string | null

/** Beside an answer that is right. */
export const tick = (): HTMLElement =>
	el("span", { class: "tick" }, icons.tick())

export const nextButton = (
	options: { submit: true } | { onPress: () => void },
) =>
	button("main", {
		label: text.next,
		hint: "Enter",
		focus: true,
		key: "enter",
		...options,
	})

export function checkButton(field: Field): {
	submit: HTMLElement
	update: () => void
} {
	const label = el("span")
	// An empty answer is allowed, and says so: it logs a miss.
	const update = () => {
		label.textContent = field.value.trim() ? text.check : text.unknown
		fitField(field)
	}
	field.addEventListener("input", update)
	update()
	return {
		submit: el(
			"button",
			{ type: "submit", class: "btn is-main", "data-key": "enter" },
			label,
			el("kbd", { "aria-hidden": "true" }, "Enter"),
		),
		update,
	}
}

export type Field = HTMLInputElement | HTMLTextAreaElement

/** The browser must not correct an answer, nor suggest one. */
const plainTyping = (lang: string) => ({
	lang,
	autocapitalize: "off",
	autocorrect: "off",
	autocomplete: "off",
	spellcheck: "false",
})

/** Room for any sentence of a pack, which may be typed whole in a gap. */
const SENTENCE_ROOM = 60

/** A long answer gets a field that grows. */
export function answerField(
	answer: string,
	{
		lang,
		label,
		describedBy,
		inSentence = false,
	}: {
		lang: string
		label: string
		describedBy: string | null
		inSentence?: boolean
	},
): Field {
	const attributes = {
		...plainTyping(lang),
		class: "field",
		enterkeyhint: "done",
		maxlength: String(Math.max(SENTENCE_ROOM, answer.length + 20)),
		"aria-label": label,
		"aria-describedby": describedBy,
		[FOCUS_ATTRIBUTE]: "field",
	}
	if (inSentence || answer.length <= ANSWER_LINE)
		return el("input", { type: "text", ...attributes })
	const field = el("textarea", { rows: "1", ...attributes })
	field.addEventListener("keydown", (event) => {
		if (event.key !== "Enter" || event.isComposing) return
		event.preventDefault()
		if (!event.repeat) field.form?.requestSubmit()
	})
	return field
}

/** Browsers without `field-sizing` need the size of the text spelled out. */
export function fitField(field: Field): void {
	if (globalThis.CSS?.supports?.("field-sizing", "content")) return
	if (field instanceof HTMLTextAreaElement) {
		field.style.height = "auto"
		if (field.scrollHeight) field.style.height = `${field.scrollHeight}px`
	} else field.style.setProperty("--typed", `${field.value.length + 1}ch`)
}

/** The answer, with the letters that were wrong or missing. */
export const underlined = (
	parts: readonly { text: string; corrected: boolean }[],
): Child[] =>
	parts.map(({ text, corrected }) => (corrected ? el("u", {}, text) : text))

/**
 * Phones only open their keyboard on a tap. Something must hold the focus
 * while a correction is read, or it would close and reopen at every card.
 */
export function keyboardKeeper(
	lang: string,
	label: string,
	enterKeyHint: "next" | null,
): HTMLInputElement {
	const keeper = el("input", {
		// As in the answer's own field, or the keyboard would change its rows.
		...plainTyping(lang),
		class: "keeper",
		"aria-label": label,
		enterkeyhint: enterKeyHint,
		// Not a field to type in: its keys stay the card's shortcuts.
		[FOCUS_ATTRIBUTE]: KEEPER_FOCUS,
	})
	keeper.addEventListener("beforeinput", (event) => {
		if (event.inputType !== "insertLineBreak") event.preventDefault()
	})
	return keeper
}
