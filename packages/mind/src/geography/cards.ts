import {
	answerField,
	checkButton,
	keyboardKeeper,
	nextButton,
	underlined,
	type CardSet,
	type Child,
	type Face,
	type LessonScreen,
} from "$src/client/card"
import { el } from "$src/client/dom"
import { icons as shared } from "$src/client/icons"
import { correctionOf } from "$src/client/marks"
import { button } from "$src/client/sheet"
import { strings as app } from "$src/client/strings"
import { sizeClass } from "$src/client/typesetting"
import type { Exercise, PlaceExercise } from "$src/deck/exercise"
import type { Feedback, Session } from "$src/engine"
import { inSentence, type Atlas, type Place } from "./deck"
import { icons } from "./icons"
import { flagUrl, loadMap } from "./mapData"
import { createMap, type AtlasMap, type Drawn, type Mark } from "./mapView"
import { nameJudge, normalise } from "./names"
import { strings } from "./strings"
import styles from "./geography.css?inline"

// Imported plainly, Astro would link it from the page, for every pack.
document.head.append(el("style", {}, styles))

const text = app.lesson
const LANG = "en"
const PROMPT_ID = "place"

const DRAWN: Record<Place["kind"], Drawn> = {
	country: "land",
	former: "land",
	city: "point",
	river: "line",
	desert: "area",
	range: "area",
}

type PlaceFace = Face & { given: HTMLElement }

/** The map of the card on screen; an answer shows on its question's own. */
interface OpenMap {
	phase: unknown
	map: AtlasMap
	picked: string | null
}

export function placeCards(deck: Atlas): CardSet {
	const { places } = deck
	const names = nameJudge(places)
	let open: OpenMap | null = null

	const placeOf = ({ noteId }: Exercise): Place => places.get(noteId)!
	/** What tells a flag from those it looks like, and one it was taken for. */
	const tellOf = (id: string, other: string = id) => {
		const group = deck.tells.find((tells) => tells[id] && tells[other])
		const tell = group?.[id]
		// Some tells compare the two already.
		return !tell || other === id || tell.includes(places.get(other)!.name)
			? tell
			: `${tell} ${group![other]}`
	}
	const seatOf = (place: Place) =>
		(place.was ? strings.capitalWas : strings.capitalOf)(
			place.capital!.name,
			inSentence(place),
		)
	const nameOf = (id: string) => inSentence(places.get(id)!)
	/** Where a city is that was taken for the capital of a country. */
	function notCapital(city: Place, country: Place): string {
		const home = places.get(homeOf(city)!)!
		// « It was Rio de Janeiro before » says it already.
		if (home === country && country.capital!.note?.includes(city.name))
			return ""
		return home.capital?.accept?.includes(city.name)
			? strings.placeIn(city.name, [inSentence(home)])
			: strings.notCapital(city.name, inSentence(home))
	}
	/** What the answer adds about a place that is no country. */
	function aboutOf(place: Place): string | undefined {
		const { in: countries, from, to, peak } = place.about ?? {}
		const name = inSentence(place)
		const start = name.charAt(0).toUpperCase() + name.slice(1)
		if (countries) return strings.placeIn(start, countries.map(nameOf))
		if (peak) return strings.peak(name, peak.name, peak.metres)
		if (from && to) return strings.risesAndFlows(start, nameOf(from), to)
		if (from) return strings.rises(start, nameOf(from))
		return to && strings.flows(start, to)
	}

	function mapFor(phase: unknown, place: Place, label: string): OpenMap {
		if (open && open.phase === phase) return open
		const map = mapOf(place, label)
		const next: OpenMap = { phase, map, picked: null }
		open = next
		return next
	}

	function findFace({ lesson }: LessonScreen, place: Place): PlaceFace {
		const { phase } = lesson.session
		const shown = mapFor(phase, place, strings.findLabel(inSentence(place)))
		const label = el("span")
		const update = () => {
			label.textContent = shown.picked ? text.check : text.unknown
		}
		const drawn = DRAWN[place.kind]
		// Any country drawn can be picked, but the answer is one that has this map.
		const targets = [...places.values()].filter((other) =>
			drawn === "land"
				? other.kind === "country"
				: DRAWN[other.kind] === drawn && other.map === place.map,
		)
		const idsOf = (some: readonly Place[]) => some.map(({ id }) => id)
		const among = targets.filter(({ map }) => map === place.map)
		shown.map.ask(idsOf(targets), idsOf(among), (id) => {
			shown.picked = id
			update()
		})
		update()
		const check = el(
			"button",
			{ type: "button", class: "btn is-main", "data-key": "enter" },
			label,
			el("kbd", { "aria-hidden": "true" }, "Enter"),
		)
		check.addEventListener("click", () => lesson.check(shown.picked ?? ""))
		return {
			given: el("p", { class: `given ${sizeClass(place.name)}` }, place.name),
			reply: asReply(shown.map.element),
			actions: [check],
			announce: [el("p", {}, `${strings.find(place.kind)}: ${place.name}`)],
		}
	}

	function foundFace(
		{ lesson }: LessonScreen,
		place: Place,
		feedback: Feedback,
	): PlaceFace {
		const { passed } = feedback
		const { map } = open!
		const picked = passed ? undefined : places.get(lesson.typed)
		map.show(marksOf(place, picked), passed ? "here" : "close", homeOf(place))
		const line = picked ? strings.youPicked(inSentence(picked)) : ""
		const about = aboutOf(place)
		return {
			given: el(
				"p",
				{ class: `given ${sizeClass(place.name)}` },
				place.name,
				passed ? tick() : null,
			),
			reply: asReply(map.element),
			more: noteLine([line, about].filter(Boolean).join(" ")),
			actions: [nextButton({ onPress: lesson.next })],
			announce: [
				el("p", {}, passed ? `${text.right}.` : `${line} ${strings.shown}`),
				...(about ? [el("p", {}, about)] : []),
			],
		}
	}

	const asReply = (map: HTMLElement) => {
		map.classList.add("is-reply")
		return map
	}

	/** One name on the map is on the card already; two have to be told apart. */
	const marksOf = (place: Place, other?: Place): Mark[] =>
		other
			? [
					{ id: other.id, as: "wrong", name: dated(other) },
					{ id: place.id, as: "right", name: dated(place) },
				]
			: [{ id: place.id, as: "right" }]

	/** The picture a typed card asks about, and what its answer adds to it. */
	function pictureOf(
		screen: LessonScreen,
		exercise: PlaceExercise,
		other?: Place,
	): HTMLElement {
		const place = placeOf(exercise)
		const { phase } = screen.lesson.session
		const isAsked = phase.kind === "test"
		switch (exercise.type) {
			case "find":
			case "name": {
				const map =
					phase.kind === "feedback"
						? open!.map
						: mapFor(phase, place, strings.mapLabel).map
				const beside =
					other !== place &&
					other?.map === place.map &&
					DRAWN[other.kind] === DRAWN[place.kind]
				map.show(
					isAsked
						? [{ id: place.id, as: "asked" }]
						: marksOf(place, beside ? other : undefined),
					"close",
					isAsked ? undefined : homeOf(place),
				)
				return map.element
			}
			case "capital":
				return el(
					"p",
					{ class: `given ${sizeClass(place.name)}`, id: PROMPT_ID },
					phase.kind === "learn"
						? strings.capitalIs(inSentence(place))
						: place.name,
					place.was
						? el("span", { class: "cue" }, ` ${place.was.years}`)
						: null,
				)
			case "flag": {
				const beside = other?.flag && other !== place ? other : undefined
				return el(
					"div",
					{ class: "flags" },
					flagOf(place, beside && place.name),
					beside ? flagOf(beside, beside.name) : null,
				)
			}
		}
	}

	/** Beside a capital once it is known: where it is, and the one it is not. */
	function seatMap(place: Place, other?: Place): HTMLElement {
		const beside = other && isOnMapOf(place, other) ? other : undefined
		if (beside?.kind === "city" && !place.was) {
			const map = mapOf(place, strings.mapLabel, "point")
			map.show(
				[
					{ id: beside.id, as: "wrong", name: beside.name },
					{ id: place.id, as: "right", name: place.capital!.name },
				],
				"close",
				place.id,
			)
			return map.element
		}
		const map = mapOf(place, strings.mapLabel)
		map.show(
			marksOf(place, beside).map((mark) => ({ ...mark, seat: true })),
			"close",
		)
		return map.element
	}

	/** A city is on the map of its continent, and on its country's. */
	const isOnMapOf = ({ map }: Place, other: Place) =>
		map === other.map || map === places.get(homeOf(other) ?? other.id)!.map

	/** Nothing on a map or a flag says which years or which continent. */
	const cueOf = (place: Place, { type }: PlaceExercise): string =>
		type === "capital"
			? ""
			: (place.was?.years ??
				(type === "flag" && place.flag?.cue ? strings.in(place.where) : ""))

	function questionFace(
		screen: LessonScreen,
		exercise: PlaceExercise,
	): PlaceFace {
		const { lesson } = screen
		const place = placeOf(exercise)
		const isCapital = exercise.type === "capital"
		const field = answerField(exercise.answer, {
			lang: LANG,
			label: isCapital ? strings.field.capital : strings.field.name,
			describedBy: isCapital ? PROMPT_ID : null,
			inSentence: true,
		})
		const { submit } = checkButton(field)
		const cue = cueOf(place, exercise)
		return {
			given: pictureOf(screen, exercise),
			reply: el(
				"div",
				{ class: `reply ${sizeOf(exercise.answer)} is-field` },
				field,
			),
			more: noteLine(cue),
			actions: [submit],
			onSubmit: () => lesson.check(field.value),
			announce: cue ? [el("p", {}, cue)] : [],
		}
	}

	function answerFace(
		screen: LessonScreen,
		exercise: PlaceExercise,
		{ passed, comparison, canOverrule, judgement }: Feedback,
	): PlaceFace {
		const { lesson, touch } = screen
		const { typed } = lesson
		const place = placeOf(exercise)
		const mistaken =
			judgement?.verdict === "mistaken" && judgement.other
				? places.get(judgement.other)
				: undefined
		const isExact =
			judgement?.verdict === "exact" || judgement?.verdict === "wording"
		const letters =
			isExact || mistaken || typed === ""
				? [asTyped(exercise.answer, typed)]
				: underlined(correctionOf(typed, comparison).answer)
		const line = () =>
			passed
				? isExact
					? [cueOf(place, exercise)]
					: youWrote(typed)
				: whyOf(exercise, typed, mistaken)
		// « You wrote Almaty. » needs the rest: it was the capital until 1997.
		const story =
			exercise.type === "capital" &&
			(!mistaken || homeOf(mistaken) === place.id) &&
			(isExact || !passed)
				? place.capital?.note
				: exercise.type === "name"
					? aboutOf(place)
					: undefined
		const note = () => {
			const why = line().filter(Boolean)
			return story ? [...why, why.length > 0 ? " " : null, story] : why
		}
		return {
			given: pictureOf(screen, exercise, mistaken),
			reply: el(
				"div",
				{ class: `reply ${sizeOf(exercise.answer)}` },
				el(
					"p",
					{},
					el(passed ? "span" : "b", {}, ...letters),
					passed ? tick() : null,
				),
			),
			more: noteLine(
				note(),
				exercise.type === "capital" ? seatMap(place, mistaken) : null,
			),
			actions: [
				...(touch ? [keyboardKeeper(LANG, text.next, "next")] : []),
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
			onSubmit: lesson.next,
			announce: [
				el(
					"p",
					{},
					`${passed ? text.right : text.answer}: ${exercise.answer}. `,
					...note(),
				),
			],
		}
	}

	/** What the wrong answer is the answer to, when the pack knows. */
	function whyOf(
		{ type, noteId }: PlaceExercise,
		typed: string,
		other: Place | undefined,
	): Child[] {
		if (typed === "") return [(type === "flag" && tellOf(noteId)) || null]
		if (!other) return youWrote(typed)
		if (type === "capital")
			return [
				other.kind === "city"
					? notCapital(other, places.get(noteId)!)
					: seatOf(other),
			]
		const tell = type === "flag" && tellOf(noteId, other.id)
		return tell ? [tell] : youWrote(typed, other.name)
	}

	/** A card that shows its answer before it asks for it. */
	function learnFace(screen: LessonScreen, exercise: PlaceExercise): PlaceFace {
		const place = placeOf(exercise)
		const { lesson } = screen
		const isFind = exercise.type === "find"
		const answer = isFind ? place.name : exercise.answer
		const note =
			exercise.type === "capital"
				? place.capital!.note
				: exercise.type === "flag"
					? (tellOf(place.id) ?? cueOf(place, exercise))
					: place.was
						? `${place.was.years}. ${place.was.end}`
						: aboutOf(place)
		return {
			given: isFind
				? el("p", { class: `given ${sizeClass(answer)}` }, answer)
				: pictureOf(screen, exercise),
			reply: isFind
				? asReply(pictureOf(screen, exercise))
				: el("div", { class: `reply ${sizeOf(answer)}` }, el("p", {}, answer)),
			more: noteLine(note, exercise.type === "capital" ? seatMap(place) : null),
			actions: [nextButton({ onPress: lesson.next })],
			announce: [
				el(
					"p",
					{},
					`${text.fresh}. ` +
						(exercise.type === "capital" ? seatOf(place) : `${answer}.`),
				),
				...(note ? [el("p", {}, note)] : []),
			],
		}
	}

	return {
		judge(typed, exercise) {
			const { type, noteId } = exercise as PlaceExercise
			if (type !== "find") return names.judge(typed, noteId, type)
			return typed === noteId
				? { verdict: "exact" }
				: { verdict: "mistaken", other: typed || null }
		},
		icon: ({ type }: PlaceExercise) => icons[type](),
		name(exercise: PlaceExercise) {
			const { kind } = placeOf(exercise)
			const { type } = exercise
			return el(
				"span",
				{},
				type === "find" || type === "name"
					? strings[type](kind)
					: strings[type],
			)
		},
		face(screen, exercise: PlaceExercise) {
			const { phase } = screen.lesson.session
			const place = placeOf(exercise)
			const isFind = exercise.type === "find"
			const face =
				phase.kind === "learn"
					? learnFace(screen, exercise)
					: phase.kind === "feedback"
						? isFind
							? foundFace(screen, place, phase.feedback)
							: answerFace(screen, exercise, phase.feedback)
						: isFind
							? findFace(screen, place)
							: questionFace(screen, exercise)
			// What geography.css knows its sheets by.
			face.given.classList.add("geography")
			return face
		},
		preload({ steps }: Session) {
			for (const { exercise } of steps) {
				const place = placeOf(exercise)
				if (exercise.type === "flag") new Image().src = flagUrl(place.id)
				// The card shows a map that failed, and asks for it again.
				else loadMap(place.map).catch(() => {})
			}
		},
	}
}

/** The country of a city, by id. */
const homeOf = ({ kind, about }: Place): string | undefined =>
	kind === "city" ? about?.in?.[0] : undefined

/** The borders of a former country moved: its map says when these stood. */
function mapOf(
	place: Place,
	label: string,
	drawn: Drawn = DRAWN[place.kind],
): AtlasMap {
	const map = createMap(drawn, label, () => loadMap(place.map))
	if (place.was)
		map.element.append(
			el("p", { class: "year" }, strings.borders(place.was.borders)),
		)
	return map
}

const dated = ({ name, was }: Place): string =>
	was ? `${name}, ${was.borders}` : name

/** A name stays on one line, beside its tick, on the narrowest phone. */
const sizeOf = ({ length }: string): string =>
	length > 24
		? "is-full"
		: length > 16
			? "is-wrap"
			: length > 10
				? "is-long"
				: ""

const tick = (): HTMLElement => el("span", { class: "tick" }, shared.tick())

/** Italic is the learner's voice, as in the field, and upright the app's. */
const asTyped = (name: string, typed: string): Child =>
	normalise(name) === normalise(typed) ? el("i", {}, name) : name

/** Quotes the learner, by the pack's name for the place they meant. */
const youWrote = (typed: string, name = typed): Child[] => [
	`${text.wrote} `,
	asTyped(name, typed),
	".",
]

const noteLine = (
	line: string | Child[] | undefined,
	below: HTMLElement | null = null,
): HTMLElement =>
	el(
		"div",
		{ class: "more" },
		line?.length ? el("p", { class: "note" }, ...[line].flat()) : null,
		below,
	)

/** Its size is known before it loads, so that nothing moves. */
const flagOf = ({ id, flag }: Place, name: string | undefined): HTMLElement =>
	el(
		"figure",
		{ style: `--ratio: ${flag!.ratio}` },
		el("img", {
			src: flagUrl(id),
			alt: name ? "" : strings.flagLabel,
			draggable: "false",
		}),
		name ? el("figcaption", {}, name) : null,
	)
