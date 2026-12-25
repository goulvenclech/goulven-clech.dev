import {
	isWholeSentence,
	type ClozeExercise,
	type Exercise,
	type Explanation,
	type Judgement,
	type ListenExercise,
	type SentenceExercise,
	type WriteExercise,
} from "$src/deck/exercise"
import type { Feedback } from "$src/engine"
import { compareAnswer, type Comparison } from "$src/engine/answer"
import { fold } from "$src/spelling"
import type { Sound } from "./audio"
import { el, spoken } from "./dom"
import { caretMark, icons, strikeMark } from "./icons"
import type { Lesson } from "./lesson"
import {
	compareSparing,
	correctionOf,
	type Correction,
	type Mark,
} from "./marks"
import {
	button,
	closeButton,
	FOCUS_ATTRIBUTE,
	KEEPER_FOCUS,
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
	/** What a correction may add, when it is certain: `Deck.explain`. */
	explain: (typed: string, exercise: Exercise) => Explanation | null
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
function typeName(exercise: Exercise): HTMLElement {
	if (isWholeSentence(exercise)) return el("em", {}, text.writeSentence)
	const { type } = exercise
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
	if (phase.kind !== "feedback")
		return isWholeSentence(exercise)
			? sentenceFace(screen, exercise)
			: questionFace(screen, exercise)
	const { judgement } = phase.feedback
	return judgement && isWholeSentence(exercise)
		? sentenceFeedbackFace(screen, exercise, phase.feedback, judgement)
		: feedbackFace(screen, exercise, phase.feedback)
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
function soundFace(screen: LessonScreen, exercise: ListenExercise): Face {
	const { lesson, sound, onReplay } = screen
	if (lesson.side === "text" || sound === "failed")
		return silentFace(screen, exercise)

	// What was heard is typed first. Nothing typed is an answer too.
	const field = answerField(exercise.fi, {
		label: text.heard,
		describedBy: null,
		inSentence: false,
	})
	const key = el("kbd", {}, "Space")
	const update = () => {
		key.hidden = field.value !== ""
		fitField(field)
	}
	field.addEventListener("input", update)
	// Until something is typed, Space still plays the sound: no answer starts
	// with one. Typed as an element: the two kinds of field share no key event.
	const typing: HTMLElement = field
	typing.addEventListener("keydown", (event) => {
		if (event.key !== " " || field.value !== "") return
		event.preventDefault()
		if (!event.repeat) onReplay()
	})
	update()
	return {
		given: el(
			"div",
			{ class: "given has-audio" },
			soundButton("ear", sound, () => {
				onReplay()
				field.focus()
			}),
			el("small", { "aria-hidden": "true" }, text.replay, key),
		),
		reply: el(
			"div",
			{ class: `reply ${sizeClass(exercise.fi, ANSWER_LINE)} is-field` },
			field,
		),
		more: letterKeys(field, update),
		actions: [
			el(
				"button",
				{ type: "submit", class: "btn is-main", "data-key": "enter" },
				el("span", {}, text.reveal),
				el("kbd", { "aria-hidden": "true" }, "Enter"),
			),
		],
		onSubmit: () => lesson.reveal(field.value),
	}
}

/** The Finnish read instead of heard, or a sound that failed. */
function silentFace(
	{ lesson, sound, onReplay }: LessonScreen,
	{ fi }: ListenExercise,
): Face {
	const reveal = button("main", {
		label: text.reveal,
		hint: "Enter",
		focus: true,
		key: "enter",
		onPress: () => lesson.reveal(""),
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
	return {
		given: el(
			"div",
			{ class: "stage" },
			soundButton("hear", sound, onReplay),
			el("small", {}, text.silentHelp),
		),
		actions: [
			button("main", {
				label: text.read,
				hint: "Enter",
				focus: true,
				key: "enter",
				onPress: lesson.readText,
			}),
		],
		announce: [el("p", {}, text.silentHelp)],
	}
}

/** Nobody hears a comma: what was heard is compared without them. */
const INNER_MARKS = /[,:]/g

function compareHeard(typed: string, fi: string): Comparison {
	return compareAnswer(
		typed.replace(INNER_MARKS, ""),
		fi.replace(INNER_MARKS, ""),
	)
}

/** A new note, or the answer to a listen card. */
function meaningFace(screen: LessonScreen, exercise: ListenExercise): Face {
	const { lesson, sound, touch, onReplay, explain } = screen
	const { fi, en, example, word } = exercise
	const isNew = lesson.session.phase.kind === "learn"
	// What was typed shows against the answer, and never grades the card.
	const heard =
		isNew || lesson.typed === "" ? null : compareHeard(lesson.typed, fi)
	const correction =
		heard && !heard.correct ? correctionOf(lesson.typed, heard) : null
	const explanation = correction ? explain(lesson.typed, exercise) : null
	const about = word ?? example
	const gradeQuestion = word ? text.gradeSentence : text.grade
	return {
		given: el(
			"div",
			{ class: `given has-audio ${sizeClass(fi)}` },
			soundButton("ear", sound, onReplay),
			el(
				"span",
				{ lang: "fi" },
				// `search`, not `test`: a global pattern remembers where it stopped.
				...(correction && fi.search(INNER_MARKS) === -1
					? underlined(correction.answer)
					: [fi]),
				heard?.correct ? el("span", { class: "tick" }, icons.tick()) : null,
			),
		),
		reply: el(
			"div",
			{ class: `reply ${sizeClass(en, ANSWER_LINE)}` },
			el("p", {}, ...withAsides(en)),
		),
		more: correction
			? el(
					"div",
					{ class: "more" },
					el(
						"div",
						{ class: "told" },
						el(
							"p",
							{ class: `wrote ${sizeClass(lesson.typed)}`, lang: "fi" },
							spoken(`${text.wrote} `, "en"),
							spoken(lesson.typed),
							el(
								"span",
								{ class: "marked", "aria-hidden": "true" },
								...markedWords(correction.wrote),
							),
						),
						explanation && whyOf(explanation),
					),
				)
			: about
				? el(
						"div",
						{ class: "more" },
						el(
							"p",
							{ class: "example" },
							el("span", { lang: "fi" }, about.fi),
							el("span", { class: "translation" }, about.en),
						),
					)
				: null,
		actions: isNew
			? [nextButton({ onPress: lesson.next })]
			: selfGrade(gradeQuestion, touch, {
					missed: () => lesson.grade("again"),
					gotIt: () => lesson.grade("good"),
				}),
		announce: [
			el(
				"p",
				{},
				isNew && `${text.fresh}. `,
				// The tick, for who cannot see it.
				heard?.correct ? `${text.right}. ` : null,
				el("span", { lang: "fi" }, fi),
			),
			el("p", {}, en),
			...(correction
				? [
						el(
							"p",
							{},
							`${text.wrote} `,
							el("span", { lang: "fi" }, `${lesson.typed}.`),
						),
					]
				: []),
			...(explanation ? [whyOf(explanation)] : []),
		],
	}
}

/** The answer, with the letters that were wrong or missing. */
const underlined = (
	parts: readonly { text: string; corrected: boolean }[],
): Child[] =>
	parts.map(({ text, corrected }) => (corrected ? el("u", {}, text) : text))

/** An expression's own full stop would end the line twice. */
const bare = (words: string): string => words.replace(/[.!?]+$/, "")

/** The one line a correction may add. */
const whyOf = (explanation: Explanation): HTMLElement =>
	el(
		"p",
		{ class: "note why" },
		el("span", { lang: "fi" }, bare(explanation.fi)),
		explanation.kind === "word"
			? text.means(bare(explanation.en))
			: text.otherForm(explanation.typedForm, explanation.answerForm),
	)

type TypedExercise = WriteExercise | ClozeExercise
type Child = Node | string | null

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
	const field = answerField(exercise.answer, {
		label: text.field,
		describedBy: cloze ? `${PROMPT_ID} ${SENTENCE_ID}` : PROMPT_ID,
		inSentence: cloze,
	})
	const { submit, update } = checkButton(field)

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
		more: letterKeys(field, update),
		actions: [submit],
		onSubmit: () => lesson.check(field.value),
	}
}

function checkButton(field: Field): {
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

/** The letters a keyboard may lack, typed where the cursor is. */
function letterKeys(field: Field, onType: () => void): HTMLElement {
	const type = (letter: string) => {
		const { selectionStart, selectionEnd, value } = field
		field.setRangeText(
			letter,
			selectionStart ?? value.length,
			selectionEnd ?? value.length,
			"end",
		)
		onType()
		field.focus()
	}
	return el(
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
	)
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
function answerField(
	answer: string,
	{
		label,
		describedBy,
		inSentence,
	}: { label: string; describedBy: string | null; inSentence: boolean },
): Field {
	const attributes = {
		...PLAIN_TYPING,
		class: "field",
		enterkeyhint: "done",
		maxlength: String(Math.max(40, answer.length + 20)),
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
function fitField(field: Field): void {
	if (globalThis.CSS?.supports?.("field-sizing", "content")) return
	if (field instanceof HTMLTextAreaElement) {
		field.style.height = "auto"
		if (field.scrollHeight) field.style.height = `${field.scrollHeight}px`
	} else field.style.setProperty("--typed", `${field.value.length + 1}ch`)
}

function sentenceFace(
	{ lesson }: LessonScreen,
	exercise: SentenceExercise,
): Face {
	const field = answerField(exercise.answer, {
		label: text.sentenceField,
		describedBy: PROMPT_ID,
		inSentence: false,
	})
	const { submit, update } = checkButton(field)
	const keys = letterKeys(field, update)
	const { given } = exercise.whole
	return {
		given: promptOf(exercise),
		reply: el(
			"div",
			{ class: `reply ${sizeClass(exercise.answer, ANSWER_LINE)} is-field` },
			field,
		),
		more: given
			? el(
					"div",
					{ class: "more with-words" },
					el(
						"p",
						{ class: "note" },
						spoken(`${text.givenWords} `),
						...given.flatMap((word, at) => [
							at > 0 ? " · " : "",
							el("span", { lang: "fi" }, word),
						]),
					),
					keys,
				)
			: keys,
		actions: [submit],
		onSubmit: () => lesson.check(field.value),
	}
}

/**
 * A sentence that is not the card's own, word for word, yet is no miss of
 * the card's word. Exact or missed, it gets the correction of any typed card.
 */
function sentenceFeedbackFace(
	screen: LessonScreen,
	exercise: SentenceExercise,
	feedback: Feedback,
	judgement: Judgement,
): Face {
	if (judgement.verdict === "exact")
		return feedbackFace(screen, exercise, feedback)

	const { lesson, sound, touch, onReplay } = screen
	const { typed } = lesson
	const { answer } = exercise
	const pronouns = ("pronouns" in judgement && judgement.pronouns) || []
	const isOptional = (part: string) => {
		const word = part.replace(INNER_MARKS, "").trim()
		return word === "" ? part.trim() !== "" : pronouns.includes(fold(word))
	}
	const marked = () =>
		correctionOf(typed, compareSparing(typed, answer, isOptional), isOptional)
	if (judgement.verdict === "missed")
		return feedbackFace(screen, exercise, feedback, {
			explanation: judgement.explanation,
			correction: marked(),
		})

	const size = sizeClass(
		typed.length > answer.length ? typed : answer,
		ANSWER_LINE,
	)
	const isOpen = judgement.verdict === "open"
	const correction = judgement.verdict === "word" ? marked() : null
	const explained =
		judgement.verdict === "word"
			? judgement.slips.find(({ explanation }) => explanation)?.explanation
			: null
	const line = (): HTMLElement =>
		explained
			? whyOf(explained)
			: el(
					"p",
					{ class: "note why" },
					judgement.verdict === "word"
						? text.wordRight(exercise.whole.word)
						: judgement.verdict === "open"
							? text.otherSentence[judgement.why]
							: text.otherWording,
				)
	return {
		given: promptOf(exercise),
		reply: el(
			"div",
			{ class: `reply ${size}` },
			el(
				"p",
				{ lang: "fi" },
				spoken(`${text.wrote} `, "en"),
				...(correction
					? [
							spoken(typed),
							el(
								"span",
								{ class: "marked", "aria-hidden": "true" },
								...markedWords(correction.wrote),
							),
						]
					: [el("span", { class: "marked" }, typed)]),
				// The tick says the sentence is right, which only this verdict knows.
				judgement.verdict === "wording" &&
					el("span", { class: "tick" }, icons.tick()),
			),
		),
		more: el(
			"div",
			{ class: "more is-told is-sentence" },
			el(
				"div",
				{ class: "told" },
				el(
					"p",
					{ class: `answer ${size}`, lang: "fi" },
					spoken(`${text.answer} `, "en"),
					...(correction ? underlined(correction.answer) : [answer]),
				),
				line(),
			),
			exercise.audio ? soundButton("ear", sound, onReplay) : null,
		),
		actions: isOpen
			? selfGrade(text.gradeWording, touch, {
					missed: lesson.next,
					gotIt: lesson.overrule,
				})
			: [
					...(touch ? [keyboardKeeper(text.next, "next")] : []),
					nextButton({ submit: true }),
				],
		// Enter must not answer « Is it right? » for the learner.
		onSubmit: isOpen ? undefined : lesson.next,
		announce: [
			el("p", {}, `${text.wrote} `, el("span", { lang: "fi" }, `${typed}.`)),
			el("p", {}, `${text.answer} `, el("span", { lang: "fi" }, answer)),
			line(),
		],
	}
}

function feedbackFace(
	{ lesson, sound, touch, onReplay, explain }: LessonScreen,
	exercise: TypedExercise,
	{ passed, comparison, canOverrule }: Feedback,
	/** Given for a whole sentence, which the pack has read already. */
	read?: { explanation: Explanation | null; correction: Correction },
): Face {
	const { typed } = lesson
	const { answer } = exercise
	const size = answerSize(exercise, canOverrule ? typed : "")
	const replay = exercise.audio ? soundButton("ear", sound, onReplay) : null
	const shared = {
		given: promptOf(exercise),
		onSubmit: lesson.next,
	}
	const keeper = touch ? [keyboardKeeper(text.next, "next")] : []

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

	const correction = read?.correction ?? correctionOf(typed, comparison)
	const explanation = read ? read.explanation : explain(typed, exercise)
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
			{
				class: isWholeSentence(exercise)
					? "more is-told is-sentence"
					: "more is-told",
			},
			el(
				"div",
				{ class: "told" },
				el(
					"p",
					{ class: `answer ${size}`, lang: "fi" },
					spoken(`${text.answer} `, "en"),
					...inSentence(
						exercise,
						el("b", {}, ...underlined(correction.answer)),
					),
				),
				explanation && whyOf(explanation),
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
			...(explanation ? [whyOf(explanation)] : []),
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

function selfGrade(
	question: string,
	touch: boolean,
	on: { missed: () => void; gotIt: () => void },
): HTMLElement[] {
	return [
		// Every card is typed, so the keyboard stays up here too.
		...(touch ? [keyboardKeeper(question, null)] : []),
		el(
			"div",
			{
				class: "acts",
				role: "group",
				"aria-label": question,
				tabindex: "-1",
				[FOCUS_ATTRIBUTE]: "group",
			},
			button("quiet", {
				label: text.missed,
				icon: icons.cross(),
				key: "1",
				hint: "1",
				onPress: on.missed,
			}),
			button("quiet", {
				label: text.gotIt,
				icon: icons.tick(),
				key: "2",
				hint: "2",
				onPress: on.gotIt,
			}),
		),
	]
}

/**
 * Phones only open their keyboard on a tap. Something must hold the focus
 * while a correction is read, or it would close and reopen at every card.
 */
function keyboardKeeper(
	label: string,
	enterKeyHint: "next" | null,
): HTMLInputElement {
	const keeper = el("input", {
		// As in the answer's own field, or the keyboard would change its rows.
		...PLAIN_TYPING,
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
