import type {
	ClozeExercise,
	Exercise,
	ListenExercise,
	WriteExercise,
} from "$src/deck/exercise"
import type { Feedback } from "$src/engine"
import type { Sound } from "./audio"
import { el, spoken } from "./dom"
import { caretMark, icons, strikeMark } from "./icons"
import type { Lesson } from "./lesson"
import { correctionOf, type Mark } from "./marks"
import {
	button,
	closeButton,
	FOCUS_ATTRIBUTE,
	soundButton,
	withAsides,
} from "./sheet"
import { strings } from "./strings"
import { ANSWER_LINE, SENTENCE_LINE, sizeClass } from "./typesetting"

const text = strings.lesson
const PROMPT_ID = "prompt"
const SENTENCE_ID = "sentence"
/** Past it, one line through the word reads better than a drawn stroke. */
const MAX_DRAWN_STRIKE = 6
const MAX_WHOLE_STRIKE = 9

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
interface Face {
	given: Node
	reply?: Node | null
	more?: Node | null
	actions: Node[]
	onSubmit?: () => void
	/** Said to screen readers when the face appears. */
	announce?: Node[]
}

export function lessonView(screen: LessonScreen): {
	element: HTMLElement
	announce: Node[]
} {
	const { lesson, unsaved, onLeave } = screen
	const { session } = lesson
	const { phase, total, passed } = session
	// The last answer of a lesson can fail to save too, with no card behind it.
	const exercise = phase.kind === "done" ? null : phase.exercise
	const face =
		unsaved || !exercise ? unsavedFace(screen) : faceOf(screen, exercise)

	const says = saying(screen)

	const zones = [
		el(
			"p",
			{ class: "kind" },
			exercise && icons[exercise.type](),
			exercise &&
				(phase.kind === "learn"
					? el("span", {}, text.fresh)
					: typeName(exercise)),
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

/** Set the way the card works: heard, written by hand, left blank. */
function typeName({ type }: Exercise): HTMLElement {
	const name = text.types[type]
	if (type === "write") return el("em", {}, name)
	if (type === "listen") return el("span", {}, name)
	const [start, blank] = name.split(/ (?=\S+$)/)
	return el("span", {}, `${start} `, el("u", {}, blank))
}

/** The one line beside the card's type; the sentence takes over when unsaved. */
export function saying(screen: LessonScreen): string {
	const { notice, sound, lesson, unsaved } = screen
	if (unsaved) return ""
	if (notice) return text[notice]
	const { phase } = lesson.session
	const bigButton = phase.kind === "test" && lesson.side !== "answer"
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

function faceOf(screen: LessonScreen, exercise: Exercise): Face {
	const { lesson } = screen
	const { phase } = lesson.session
	if (exercise.type === "listen") {
		if (phase.kind === "learn" || lesson.side === "answer")
			return meaningFace(screen, exercise)
		return soundFace(screen, exercise)
	}
	return phase.kind === "feedback"
		? feedbackFace(screen, exercise, phase.feedback)
		: questionFace(screen, exercise)
}

const nextButton = (options: { submit: true } | { onPress: () => void }) =>
	button("main", {
		label: text.next,
		hint: "Enter",
		focus: true,
		key: "enter",
		...options,
	})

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

/** Listening, before the answer: the sound is the card. */
function soundFace(
	{ lesson, sound, onReplay }: LessonScreen,
	{ fi }: ListenExercise,
): Face {
	const reveal = button("main", {
		label: text.reveal,
		hint: "Enter",
		focus: true,
		key: "enter",
		onPress: lesson.reveal,
	})
	if (lesson.side === "text")
		return {
			given: el(
				"div",
				{ class: "stage" },
				el("strong", { lang: "fi", class: sizeClass(fi, ANSWER_LINE) }, fi),
			),
			actions: [reveal],
			announce: [el("p", { lang: "fi" }, fi)],
		}
	const failed = sound === "failed"
	return {
		given: el(
			"div",
			{ class: "stage" },
			soundButton("hear", sound, onReplay),
			failed
				? el("small", {}, text.silentHelp)
				: el(
						"small",
						{ "aria-hidden": "true" },
						text.replay,
						el("kbd", {}, "Space"),
					),
		),
		actions: failed
			? [
					button("main", {
						label: text.read,
						hint: "Enter",
						focus: true,
						key: "enter",
						onPress: lesson.readText,
					}),
				]
			: [reveal],
		announce: failed ? [el("p", {}, text.silentHelp)] : [],
	}
}

/** A new note, or the answer to a listen card. */
function meaningFace(
	{ lesson, sound, onReplay }: LessonScreen,
	{ fi, en, example }: ListenExercise,
): Face {
	const isNew = lesson.session.phase.kind === "learn"
	return {
		given: el(
			"div",
			{ class: `given has-audio ${sizeClass(fi)}` },
			soundButton("ear", sound, onReplay),
			el("span", { lang: "fi" }, fi),
		),
		reply: el(
			"div",
			{ class: `reply ${sizeClass(en, ANSWER_LINE)}` },
			el("p", {}, ...withAsides(en)),
		),
		more: example
			? el(
					"div",
					{ class: "more" },
					el(
						"p",
						{ class: "example" },
						el("span", { lang: "fi" }, example.fi),
						el("span", { class: "translation" }, example.en),
					),
				)
			: null,
		actions: isNew
			? [nextButton({ onPress: lesson.next })]
			: [
					el(
						"div",
						{
							class: "acts",
							role: "group",
							"aria-label": text.grade,
							tabindex: "-1",
							[FOCUS_ATTRIBUTE]: "group",
						},
						button("quiet", {
							label: text.missed,
							icon: icons.cross(),
							key: "1",
							hint: "1",
							onPress: () => lesson.grade("again"),
						}),
						button("quiet", {
							label: text.gotIt,
							icon: icons.tick(),
							key: "2",
							hint: "2",
							onPress: () => lesson.grade("good"),
						}),
					),
				],
		announce: [
			el("p", {}, isNew && `${text.fresh}. `, el("span", { lang: "fi" }, fi)),
			el("p", {}, en),
		],
	}
}

type TypedExercise = WriteExercise | ClozeExercise
type Child = Node | string

const promptOf = ({ en, cue = "" }: TypedExercise) =>
	el(
		"p",
		{ class: `given ${sizeClass(en + cue)}`, id: PROMPT_ID },
		...withAsides(en),
		cue && el("span", { class: "cue" }, ` ${cue}`),
	)

/** The sentence around a cloze answer; nothing around a written one. */
const inSentence = (exercise: TypedExercise, ...answer: Child[]): Child[] =>
	exercise.type === "cloze"
		? [exercise.before, ...answer, exercise.after]
		: answer

const hintText = ({ hint }: ClozeExercise) => (hint ? ` (${hint})` : "")

/** One size for the question and its correction, so the line stays put. */
function answerSize(exercise: TypedExercise, typed = ""): string {
	const longest =
		typed.length > exercise.answer.length ? typed : exercise.answer
	if (exercise.type === "write") return sizeClass(longest, ANSWER_LINE)
	const size = sizeClass(
		exercise.before + longest + exercise.after + hintText(exercise),
		SENTENCE_LINE,
	)
	return `is-line ${size === "is-long" ? "" : size}`
}

const FINNISH_LETTERS = ["ä", "ö", "å"]

function questionFace({ lesson }: LessonScreen, exercise: TypedExercise): Face {
	const cloze = exercise.type === "cloze"
	const field = answerField(exercise)
	const label = el("span")
	// An empty answer is allowed, and says so: it logs a miss.
	const update = () => {
		label.textContent = field.value.trim() ? text.check : text.unknown
		fitField(field)
	}
	field.addEventListener("input", update)
	const submit = el(
		"button",
		{ type: "submit", class: "btn is-main", "data-key": "enter" },
		label,
		el("kbd", { "aria-hidden": "true" }, "Enter"),
	)
	update()

	const type = (letter: string) => {
		const { selectionStart, selectionEnd, value } = field
		field.setRangeText(
			letter,
			selectionStart ?? value.length,
			selectionEnd ?? value.length,
			"end",
		)
		update()
		field.focus()
	}
	return {
		given: promptOf(exercise),
		reply: el(
			"div",
			{ class: `reply ${answerSize(exercise)} ${cloze ? "" : "is-field"}` },
			cloze
				? el(
						"p",
						{ lang: "fi" },
						...inSentence(exercise, field, ...hintOf(exercise)),
					)
				: field,
			cloze && sentenceWithGap(exercise),
		),
		more: el(
			"div",
			{ class: "more keys" },
			...FINNISH_LETTERS.map((letter) => {
				const key = el(
					"button",
					{ type: "button", tabindex: "-1", lang: "fi" },
					letter,
				)
				key.addEventListener("click", () => type(letter))
				return key
			}),
		),
		actions: [submit],
		onSubmit: () => lesson.check(field.value),
	}
}

const hintOf = ({ hint }: ClozeExercise): Child[] =>
	hint ? [" ", el("span", { class: "aside" }, `(${hint})`)] : []

/** The field's description; the sentence on screen holds the field itself. */
const sentenceWithGap = (exercise: ClozeExercise) =>
	el(
		"span",
		{ id: SENTENCE_ID, lang: "fi", hidden: true },
		exercise.before + text.gap + hintText(exercise) + exercise.after,
	)

type Field = HTMLInputElement | HTMLTextAreaElement

/** The browser must not correct an answer, nor suggest one. */
const PLAIN_TYPING = {
	lang: "fi",
	autocapitalize: "off",
	autocorrect: "off",
	autocomplete: "off",
	spellcheck: "false",
}

/** A long answer gets a field that grows. */
function answerField(exercise: TypedExercise): Field {
	const { type, answer } = exercise
	const attributes = {
		...PLAIN_TYPING,
		class: "field",
		enterkeyhint: "done",
		maxlength: String(Math.max(40, answer.length + 20)),
		"aria-label": text.field,
		"aria-describedby":
			type === "cloze" ? `${PROMPT_ID} ${SENTENCE_ID}` : PROMPT_ID,
		[FOCUS_ATTRIBUTE]: "field",
	}
	if (type === "cloze" || answer.length <= ANSWER_LINE)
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
function fitField(field: Field): void {
	if (globalThis.CSS?.supports?.("field-sizing", "content")) return
	if (field instanceof HTMLTextAreaElement) {
		field.style.height = "auto"
		if (field.scrollHeight) field.style.height = `${field.scrollHeight}px`
	} else field.style.setProperty("--typed", `${field.value.length + 1}ch`)
}

function feedbackFace(
	{ lesson, sound, touch, onReplay }: LessonScreen,
	exercise: TypedExercise,
	{ passed, comparison, canOverrule }: Feedback,
): Face {
	const { typed } = lesson
	const { answer } = exercise
	const size = answerSize(exercise, canOverrule ? typed : "")
	const replay = exercise.audio ? soundButton("ear", sound, onReplay) : null
	const shared = {
		given: promptOf(exercise),
		onSubmit: lesson.next,
	}
	const keeper = touch ? [keyboardKeeper()] : []

	if (!canOverrule) {
		const shown = el(passed ? "span" : "b", {}, answer)
		return {
			...shared,
			reply: el(
				"div",
				{ class: `reply ${size}` },
				el(
					"p",
					{ lang: "fi" },
					...inSentence(exercise, shown),
					passed && el("span", { class: "tick" }, icons.tick()),
				),
			),
			more: el("div", { class: "more" }, el("span"), replay),
			actions: [...keeper, nextButton({ submit: true })],
			announce: [
				el("p", {}, `${passed ? text.right : text.answer}.`),
				el(
					"p",
					{ lang: "fi" },
					...inSentence(exercise, el("span", {}, answer)),
				),
			],
		}
	}

	const correction = correctionOf(typed, comparison)
	return {
		...shared,
		reply: el(
			"div",
			{ class: `reply ${size}` },
			el(
				"p",
				{ lang: "fi" },
				spoken(`${text.wrote} `, "en"),
				spoken(typed),
				el(
					"span",
					{ "aria-hidden": "true" },
					...inSentence(
						exercise,
						el("span", { class: "marked" }, ...markedWords(correction.wrote)),
					),
				),
			),
		),
		more: el(
			"div",
			{ class: "more" },
			el(
				"p",
				{ class: `answer ${size}`, lang: "fi" },
				spoken(`${text.answer} `, "en"),
				...inSentence(
					exercise,
					el(
						"b",
						{},
						...correction.answer.map(({ text, corrected }) =>
							corrected ? el("u", {}, text) : text,
						),
					),
				),
			),
			replay,
		),
		actions: [
			...keeper,
			button("quiet", {
				label: text.wasRight,
				key: "r",
				hint: "R",
				onPress: lesson.overrule,
			}),
			nextButton({ submit: true }),
		],
		announce: [
			el("p", {}, `${text.wrote} `, el("span", { lang: "fi" }, `${typed}.`)),
			el("p", {}, `${text.answer} `, el("span", { lang: "fi" }, answer)),
		],
	}
}

/** Words never break in the middle of their marks. */
function markedWords(marks: readonly Mark[]): Node[] {
	let word = el("span", { class: "word" })
	const nodes: Node[] = [word]
	const alone = marks.length === 1
	for (const mark of marks) {
		if (mark.kind === "same") {
			mark.text.split(" ").forEach((piece, index) => {
				if (index > 0) {
					word = el("span", { class: "word" })
					nodes.push(document.createTextNode(" "), word)
				}
				word.append(piece)
			})
		} else if (mark.kind === "insert")
			word.append(
				el(
					"i",
					{ class: "ins" },
					mark.above !== "" && el("b", {}, mark.above),
					caretMark(),
				),
			)
		else if (mark.text.length > (alone ? MAX_WHOLE_STRIKE : MAX_DRAWN_STRIKE))
			// Outside the word: a long strike has to wrap like the text it covers.
			nodes.push(
				el("span", { class: "struck" }, mark.text),
				(word = el("span", { class: "word" })),
			)
		else
			word.append(
				el(
					"i",
					{ class: "cut" },
					mark.text,
					strikeMark(),
					mark.above !== "" && el("b", {}, mark.above),
				),
			)
	}
	return nodes
}

/**
 * Phones only open their keyboard on a tap. Something must hold the focus
 * while a correction is read, or it would close and reopen at every card.
 */
function keyboardKeeper(): HTMLInputElement {
	const keeper = el("input", {
		// As in the answer's own field, or the keyboard would change its rows.
		...PLAIN_TYPING,
		class: "keeper",
		"aria-label": text.next,
		enterkeyhint: "next",
		[FOCUS_ATTRIBUTE]: "field",
	})
	keeper.addEventListener("beforeinput", (event) => {
		if (event.inputType !== "insertLineBreak") event.preventDefault()
	})
	return keeper
}
