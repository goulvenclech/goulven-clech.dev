import {
	answerField,
	checkButton,
	keyboardKeeper,
	nextButton,
	tick,
	underlined,
	type CardSet,
	type Child,
	type Face,
	type LessonScreen,
} from "$src/client/card"
import { el } from "$src/client/dom"
import { correctionOf } from "$src/client/marks"
import { pictured, picturesOf, type Picture } from "$src/client/picture"
import { button } from "$src/client/sheet"
import { strings as app } from "$src/client/strings"
import { sizeClass } from "$src/client/typesetting"
import type { Exercise, NameExercise, PlaceExercise } from "$src/deck/exercise"
import type { Feedback, Session } from "$src/engine"
import { judgeTap, mapCards, outcomeOf } from "$src/map/findCard"
import { loadMap, preloadMap } from "$src/map/mapData"
import {
	createMap,
	type AtlasMap,
	type Drawn,
	type Mark,
} from "$src/map/mapView"
import { strings as mapText } from "$src/map/strings"
import { inSentence, type Atlas, type Place } from "./deck"
import { icons } from "./icons"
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

export function placeCards(deck: Atlas): CardSet {
	const { places } = deck
	const names = nameJudge(places)
	const maps = mapCards()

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

	const nameLine = ({ name }: Place, ...more: Child[]) =>
		el("p", { class: `given ${sizeClass(name)}` }, name, ...more)

	function findFace(screen: LessonScreen, place: Place): Face {
		const drawn = DRAWN[place.kind]
		// Any country drawn can be picked, but the answer is one that has this map.
		const targets = [...places.values()].filter((other) =>
			drawn === "land"
				? other.kind === "country"
				: DRAWN[other.kind] === drawn && other.map === place.map,
		)
		const idsOf = (some: readonly Place[]) => some.map(({ id }) => id)
		return maps.question(screen, {
			given: nameLine(place),
			draw: () => mapOf(place, mapText.findLabel(inSentence(place))),
			targets: idsOf(targets),
			among: idsOf(targets.filter(({ map }) => map === place.map)),
			announce: [el("p", {}, `${strings.find(place.kind)}: ${place.name}`)],
		})
	}

	function foundFace(
		screen: LessonScreen,
		place: Place,
		feedback: Feedback,
	): Face {
		const { passed } = feedback
		const picked = passed ? undefined : places.get(screen.lesson.typed)
		const line = picked ? mapText.youPicked(inSentence(picked)) : ""
		const about = aboutOf(place)
		return maps.answer(screen, feedback, {
			given: nameLine(place, passed ? tick() : null),
			marks: marksOf(place, picked),
			home: homeOf(place),
			more: noteLine([line, about].filter(Boolean).join(" ")),
			announce: [
				el("p", {}, outcomeOf(feedback, picked && inSentence(picked))),
				...(about ? [el("p", {}, about)] : []),
			],
		})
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
		exercise: NameExercise,
		other?: Place,
	): HTMLElement {
		const place = placeOf(exercise)
		const { phase } = screen.lesson.session
		const isAsked = phase.kind === "test"
		switch (exercise.type) {
			case "name": {
				const map = maps.mapOf(screen, () => mapOf(place, mapText.mapLabel))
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
				return beside
					? picturesOf(
							{ ...flagOf(place), name: place.name },
							{ ...flagOf(beside), name: beside.name },
						)
					: picturesOf(flagOf(place))
			}
		}
	}

	/** Beside a capital once it is known: where it is, and the one it is not. */
	function seatMap(place: Place, other?: Place): HTMLElement {
		const beside = other && isOnMapOf(place, other) ? other : undefined
		if (beside?.kind === "city" && !place.was) {
			const map = mapOf(place, mapText.mapLabel, "point")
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
		const map = mapOf(place, mapText.mapLabel)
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
	const cueOf = (place: Place, { type }: NameExercise): string =>
		type === "capital"
			? ""
			: (place.was?.years ??
				(type === "flag" && place.flag?.cue ? strings.in(place.where) : ""))

	function questionFace(screen: LessonScreen, exercise: NameExercise): Face {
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
		exercise: NameExercise,
		{ passed, comparison, canOverrule, judgement }: Feedback,
	): Face {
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
		{ type, noteId }: NameExercise,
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
	function learnFace(screen: LessonScreen, exercise: PlaceExercise): Face {
		const place = placeOf(exercise)
		const note =
			exercise.type === "capital"
				? place.capital!.note
				: exercise.type === "flag"
					? (tellOf(place.id) ?? cueOf(place, exercise))
					: place.was
						? `${place.was.years}. ${place.was.end}`
						: aboutOf(place)
		const announced = (answer: string) => [
			el("p", {}, `${text.fresh}. ${answer}`),
			...(note ? [el("p", {}, note)] : []),
		]
		if (exercise.type === "find")
			return maps.presentation(screen, {
				draw: () => mapOf(place, mapText.mapLabel),
				given: nameLine(place),
				marks: marksOf(place),
				home: homeOf(place),
				more: noteLine(note),
				announce: announced(`${place.name}.`),
			})
		const { answer } = exercise
		return {
			given: pictureOf(screen, exercise),
			reply: el(
				"div",
				{ class: `reply ${sizeOf(answer)}` },
				el("p", {}, answer),
			),
			more: noteLine(note, exercise.type === "capital" ? seatMap(place) : null),
			actions: [nextButton({ onPress: screen.lesson.next })],
			announce: announced(
				exercise.type === "capital" ? seatOf(place) : `${answer}.`,
			),
		}
	}

	return {
		judge(typed, exercise) {
			if (exercise.type === "find") return judgeTap(typed, exercise)
			const { type, noteId } = exercise as NameExercise
			return names.judge(typed, noteId, type)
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
			if (phase.kind === "learn") return pictured(learnFace(screen, exercise))
			const feedback = phase.kind === "feedback" ? phase.feedback : null
			if (exercise.type === "find")
				return pictured(
					feedback
						? foundFace(screen, place, feedback)
						: findFace(screen, place),
				)
			return pictured(
				feedback
					? answerFace(screen, exercise, feedback)
					: questionFace(screen, exercise),
			)
		},
		preload({ steps }: Session) {
			for (const { exercise } of steps) {
				const place = placeOf(exercise)
				if (exercise.type === "flag") new Image().src = flagUrl(place.id)
				else preloadMap(place.map)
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

const flagUrl = (id: string) => `/flags/${id}.webp`
const flagOf = ({ id, flag }: Place): Picture => ({
	src: flagUrl(id),
	ratio: flag!.ratio,
	alt: strings.flagLabel,
})
