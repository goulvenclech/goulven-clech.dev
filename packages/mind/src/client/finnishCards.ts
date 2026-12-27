import type { FinnishDeck } from "$src/deck/compiled"
import {
	isGrown,
	isWholeSentence,
	type ClozeExercise,
	type Exercise,
	type Explanation,
	type FinnishExercise,
	type ListenExercise,
	type WriteExercise,
} from "$src/deck/exercise"
import { withoutGiven } from "$src/deck/sentence"
import type { Feedback } from "$src/engine"
import { compareAnswer, type Comparison } from "$src/engine/answer"
import { judgeTap } from "$src/map/findCard"
import { icons as mapIcons } from "$src/map/icons"
import { preloadMap } from "$src/map/mapData"
import { strings as mapText } from "$src/map/strings"
import { fold } from "$src/spelling"
import {
	answerField,
	checkButton,
	fitField,
	keyboardKeeper,
	nextButton,
	tick,
	underlined,
	type CardSet,
	type Child,
	type Face,
	type Field,
	type LessonScreen,
} from "./card"
import { el, spoken } from "./dom"
import { caretMark, icons, strikeMark } from "./icons"
import { finnishFindCard } from "./finnishFindCard"
import { clipsOf } from "./lesson"
import {
	compareSparing,
	correctionOf,
	type Correction,
	type Mark,
} from "./marks"
import { pictured, picturesOf } from "./picture"
import {
	button,
	exampleLine,
	FOCUS_ATTRIBUTE,
	soundButton,
	withAsides,
} from "./sheet"
import { strings } from "./strings"
import { ANSWER_LINE, SENTENCE_LINE, sizeClass } from "./typesetting"

const text = strings.lesson
const LANG = "fi"
const PROMPT_ID = "prompt"
const SENTENCE_ID = "sentence"

interface FinnishScreen extends LessonScreen {
	explain: FinnishDeck["explain"]
}

export function finnishCards(deck: FinnishDeck): CardSet {
	const findFace = finnishFindCard(deck)
	return {
		judge(typed, exercise) {
			if (exercise.type === "find") return judgeTap(typed, exercise)
			return isGrown(exercise) ? deck.judge(typed, exercise) : null
		},
		preload(session, player) {
			player.preload(clipsOf(session))
			for (const { kind, exercise } of session.steps) {
				if (exercise.type === "find") preloadMap(exercise.map)
				// What is heard shows its photo only when it is new.
				const isShown = kind === "learn" || exercise.type !== "listen"
				if (isShown && isPictured(exercise))
					new Image().src = exercise.picture.src
			}
		},
		icon: ({ type }: FinnishExercise) =>
			type === "find" ? mapIcons.find() : icons[type](),
		name: typeName,
		face: (screen, exercise: FinnishExercise) =>
			exercise.type === "find"
				? pictured(findFace(screen, exercise))
				: faceOf({ ...screen, explain: deck.explain }, exercise),
	}
}

/** Set the way the card works: heard, written by hand, left blank. */
function typeName(exercise: FinnishExercise): HTMLElement {
	if (isWholeSentence(exercise)) return el("em", {}, text.writeSentence)
	const { type } = exercise
	if (type === "find") return el("span", {}, mapText.find)
	const name = text.types[type]
	if (type === "write") return el("em", {}, name)
	if (type === "listen") return el("span", {}, name)
	const [start, blank] = name.split(/ (?=\S+$)/)
	return el("span", {}, `${start} `, el("u", {}, blank))
}

function faceOf(
	screen: FinnishScreen,
	exercise: ListenExercise | TypedExercise,
): Face {
	const { lesson } = screen
	const { phase } = lesson.session
	if (phase.kind === "learn" && isPictured(exercise))
		return newPictureFace(screen, exercise)
	if (exercise.type === "listen") {
		if (phase.kind === "learn" || lesson.side === "answer")
			return meaningFace(screen, exercise)
		return soundFace(screen, exercise)
	}
	const face =
		phase.kind === "feedback"
			? feedbackFace(screen, exercise, phase.feedback)
			: questionFace(screen, exercise)
	return isPictured(exercise) ? pictured(face) : face
}

/** Listening, before the answer: the sound is the card. */
function soundFace(screen: FinnishScreen, exercise: ListenExercise): Face {
	const { lesson, sound, onReplay } = screen
	if (lesson.side === "text" || sound === "failed")
		return silentFace(screen, exercise)

	// What was heard is typed first. Nothing typed is an answer too.
	const field = answerField(exercise.fi, {
		lang: LANG,
		label: text.heard,
		describedBy: null,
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
	{ lesson, sound, onReplay }: FinnishScreen,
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
function meaningFace(screen: FinnishScreen, exercise: ListenExercise): Face {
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
					: [heard?.correct ? el("i", {}, fi) : fi]),
				heard?.correct ? tick() : null,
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
				? el("div", { class: "more" }, exampleLine(about))
				: null,
		actions: isNew
			? [nextButton({ onPress: lesson.next })]
			: selfGrade(LANG, gradeQuestion, touch, {
					missed: () => lesson.grade("again"),
					gotIt: () => lesson.grade("good"),
					enterGotIt: true,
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

type PicturedExercise = (ListenExercise | WriteExercise) &
	Required<Pick<WriteExercise, "picture" | "example">>

const isPictured = (exercise: Exercise): exercise is PicturedExercise =>
	"picture" in exercise && exercise.picture !== undefined

/** What a photo leaves to say once its word is out. */
const aboutPicture = (
	{ picture, example }: PicturedExercise,
	...first: Child[]
) =>
	el(
		"div",
		{ class: "about" },
		...first,
		exampleLine(example),
		el("p", { class: "credit" }, text.photo(picture.credit)),
	)

/** A new word that has a photo, whichever card presents it. */
function newPictureFace(
	{ lesson, sound, onReplay }: FinnishScreen,
	exercise: PicturedExercise,
): Face {
	const name = exercise.type === "listen" ? exercise.fi : exercise.answer
	const { en, picture } = exercise
	return pictured({
		given: picturesOf(picture),
		reply: el(
			"div",
			{ class: `reply ${sizeClass(name, ANSWER_LINE)}` },
			el("p", { lang: LANG }, name),
		),
		more: el(
			"div",
			{ class: "more" },
			aboutPicture(exercise, el("p", {}, ...withAsides(en))),
			soundButton("ear", sound, onReplay),
		),
		actions: [nextButton({ onPress: lesson.next })],
		announce: [
			el("p", {}, `${text.fresh}. `, el("span", { lang: LANG }, name)),
			el("p", {}, en),
		],
	})
}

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

/** A blank with words around it: a whole sentence is written like any text. */
const isGap = (exercise: TypedExercise): exercise is ClozeExercise =>
	exercise.type === "cloze" && !isWholeSentence(exercise)

function promptOf(exercise: TypedExercise): HTMLElement {
	const { en, cue = "" } = exercise
	if (isPictured(exercise)) {
		const picture = picturesOf({ ...exercise.picture, cue })
		picture.id = PROMPT_ID
		return picture
	}
	return el(
		"p",
		{ class: `given ${sizeClass(en + cue)}`, id: PROMPT_ID },
		...withAsides(en),
		cue && el("span", { class: "cue" }, ` ${cue}`),
	)
}

/** The sentence around a gap; nothing around a written answer. */
const inSentence = (exercise: TypedExercise, ...answer: Child[]): Child[] =>
	isGap(exercise) ? [exercise.before, ...answer, exercise.after] : answer

const hintText = ({ hint }: ClozeExercise) => (hint ? ` (${hint})` : "")

/** One size for the question and its correction, so the line stays put. */
function answerSize(exercise: TypedExercise, typed = ""): string {
	const longest =
		typed.length > exercise.answer.length ? typed : exercise.answer
	if (!isGap(exercise)) return sizeClass(longest, ANSWER_LINE)
	const size = sizeClass(
		exercise.before + longest + exercise.after + hintText(exercise),
		SENTENCE_LINE,
	)
	return `is-line ${size === "is-long" ? "" : size}`
}

const FINNISH_LETTERS = ["ä", "ö", "å"]

function questionFace(
	{ lesson }: FinnishScreen,
	exercise: TypedExercise,
): Face {
	const gap = isGap(exercise)
	const field = answerField(exercise.answer, {
		lang: LANG,
		label: isWholeSentence(exercise) ? text.sentenceField : text.field,
		describedBy: gap ? `${PROMPT_ID} ${SENTENCE_ID}` : PROMPT_ID,
		inSentence: gap,
	})
	const { submit, update } = checkButton(field)

	return {
		given: promptOf(exercise),
		reply: el(
			"div",
			{ class: `reply ${answerSize(exercise)} ${gap ? "" : "is-field"}` },
			gap
				? el(
						"p",
						{ lang: "fi" },
						...inSentence(
							exercise,
							el("span", { class: "gap" }, field),
							...hintOf(exercise),
						),
					)
				: field,
			gap && sentenceWithGap(exercise),
		),
		more: letterKeys(field, update),
		actions: [submit],
		onSubmit: () => lesson.check(field.value),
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

/** What the card says of an answer that is not the one it shows. */
interface Reading {
	/** `null` where nothing is marked: the answer may be right as it is. */
	correction: Correction | null
	line: HTMLElement | null
}

const noteOf = (line: string) => el("p", { class: "note why" }, line)

function readingOf(
	explain: FinnishDeck["explain"],
	exercise: TypedExercise,
	wrote: string,
	{ comparison, judgement }: Feedback,
): Reading {
	const explained = (explanation: Explanation | null | undefined) =>
		explanation ? whyOf(explanation) : null
	if (!judgement || !isGrown(exercise))
		return {
			correction: correctionOf(wrote, comparison),
			line: explained(explain(wrote, exercise)),
		}
	switch (judgement.verdict) {
		case "open":
			return {
				correction: null,
				line: noteOf(text.otherSentence[judgement.why]),
			}
		case "missed":
			return {
				correction: correctionBeside(judgement, wrote, exercise.answer),
				line: explained(judgement.explanation),
			}
		case "word":
			return {
				correction: correctionBeside(judgement, wrote, exercise.answer),
				line:
					explained(
						judgement.slips.find(({ explanation }) => explanation)?.explanation,
					) ?? noteOf(text.wordRight(exercise.own)),
			}
		default:
			return { correction: null, line: noteOf(text.otherWording) }
	}
}

/** The marks, which spare a subject pronoun that is no mistake. */
function correctionBeside(
	{ pronouns = [] }: { pronouns?: readonly string[] },
	wrote: string,
	answer: string,
): Correction {
	const isOptional = (part: string) => {
		const word = part.replace(INNER_MARKS, "").trim()
		return word === "" ? part.trim() !== "" : pronouns.includes(fold(word))
	}
	return correctionOf(
		wrote,
		compareSparing(wrote, answer, isOptional),
		isOptional,
	)
}

/** Whether the answer on screen says it all: it was typed, or nothing was. */
const saysItAll = ({ passed, canOverrule, judgement }: Feedback): boolean =>
	passed ? !judgement || judgement.verdict === "exact" : !canOverrule

function feedbackFace(
	screen: FinnishScreen,
	exercise: TypedExercise,
	feedback: Feedback,
): Face {
	const { lesson, sound, touch, onReplay } = screen
	const { typed } = lesson
	const { answer } = exercise
	const { passed, canOverrule, judgement } = feedback
	const replay = exercise.audio ? soundButton("ear", sound, onReplay) : null
	const keeper = touch ? [keyboardKeeper(LANG, text.next, "next")] : []
	const about = isPictured(exercise) ? aboutPicture(exercise) : null

	if (saysItAll(feedback)) {
		// Italic is the learner's voice, as in the field, and upright the app's.
		const shown = el(passed ? "i" : "b", {}, answer)
		return {
			given: promptOf(exercise),
			reply: el(
				"div",
				{ class: `reply ${answerSize(exercise)}` },
				el(
					"p",
					{ lang: "fi" },
					...inSentence(exercise, shown),
					passed && tick(),
				),
			),
			more: el("div", { class: "more" }, about ?? el("span"), replay),
			actions: [...keeper, nextButton({ submit: true })],
			onSubmit: lesson.next,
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

	// The card shows the given words already. Alone, they are what was typed.
	const wrote = (isGrown(exercise) && withoutGiven(typed, exercise)) || typed
	const size = answerSize(exercise, wrote)
	const { correction, line } = readingOf(
		screen.explain,
		exercise,
		wrote,
		feedback,
	)
	const isOpen = judgement?.verdict === "open"
	return {
		given: promptOf(exercise),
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
						el(
							"span",
							{ class: "marked" },
							...(correction ? markedWords(correction.wrote) : [wrote]),
						),
					),
				),
				// The tick says the sentence is right, which only this verdict knows.
				judgement?.verdict === "wording" && tick(),
			),
		),
		more: el(
			"div",
			{
				class: isGrown(exercise) ? "more is-told is-sentence" : "more is-told",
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
						el(
							// Bold tells the blank from the words given around it.
							isWholeSentence(exercise) ? "span" : "b",
							{},
							...(correction ? underlined(correction.answer) : [answer]),
						),
					),
				),
				line,
				about,
			),
			replay,
		),
		actions: isOpen
			? selfGrade(LANG, text.gradeWording, touch, {
					missed: lesson.next,
					gotIt: lesson.overrule,
				})
			: [
					...keeper,
					...(canOverrule
						? [
								button("quiet", {
									label: text.wasRight,
									key: "r",
									hint: "R",
									onPress: lesson.overrule,
								}),
							]
						: []),
					nextButton({ submit: true }),
				],
		// Enter must not answer « Is it right? » for the learner.
		onSubmit: isOpen ? undefined : lesson.next,
		announce: [
			el("p", {}, `${text.wrote} `, el("span", { lang: "fi" }, `${typed}.`)),
			el("p", {}, `${text.answer} `, el("span", { lang: "fi" }, answer)),
			...(line ? [line.cloneNode(true)] : []),
		],
	}
}

/** Past it, one line through the word reads better than a drawn stroke. */
const MAX_DRAWN_STRIKE = 6
const MAX_WHOLE_STRIKE = 9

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
	lang: string,
	question: string,
	touch: boolean,
	{
		missed,
		gotIt,
		enterGotIt = false,
	}: {
		missed: () => void
		gotIt: () => void
		/** Enter goes on, as from any card: not where the app itself is unsure. */
		enterGotIt?: boolean
	},
): HTMLElement[] {
	return [
		// Every card is typed, so the keyboard stays up here too.
		...(touch
			? [keyboardKeeper(lang, question, enterGotIt ? "next" : null)]
			: []),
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
				onPress: missed,
			}),
			button("quiet", {
				label: text.gotIt,
				icon: icons.tick(),
				key: enterGotIt ? "2,enter" : "2",
				hint: enterGotIt ? "Enter" : "2",
				onPress: gotIt,
			}),
		),
	]
}
