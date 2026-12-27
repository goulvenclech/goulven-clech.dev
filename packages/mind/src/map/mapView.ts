import { el } from "$src/client/dom"
import { button, FOCUS_ATTRIBUTE } from "$src/client/sheet"
import { strings as app } from "$src/client/strings"
import { icons } from "./icons"
import type { MapData, Shape } from "./mapData"
import { strings } from "./strings"
import {
	around,
	clearest,
	between,
	closeUp,
	framed,
	held,
	meantBy,
	joined,
	landmarks,
	reshaped,
	showing,
	spotsAlong,
	spotsAround,
	TOLERANCE,
	widthOn,
	towards,
	zoomed,
	zoomToSplit,
	type Box,
	type Point,
} from "./view"

/**
 * What a place is on the map, which decides how it is drawn and touched. A
 * country as a point is its capital.
 */
export type Drawn = "land" | "area" | "line" | "point"

export interface Mark {
	id: string
	as: "asked" | "right" | "wrong"
	name?: string
	/** Shows its capital too. */
	seat?: true
}

/** The marked places up close, or where the map already is. */
export type Reach = "close" | "here"

export interface AtlasMap {
	element: HTMLElement
	/** Lets the learner pick a place, on the part of the map that has `within`. */
	ask(
		targets: readonly string[],
		within: readonly string[],
		onPick: (id: string | null) => void,
	): void
	/** Marks places, and brings them into view. A light tint shows `home`. */
	show(marks: readonly Mark[], reach: Reach, home?: string): void
}

const SVG = "http://www.w3.org/2000/svg"
/** Units of a map 2,000 wide. A narrower country is drawn as a point. */
const TINY = 34
/** Pixels. A narrower country is easy to miss with a finger. */
const SMALL = 48
/** Pixels from the middle of a dot to the edge of its rim, once picked. */
const DOT = 10
/** A press that moves less than this is a tap. */
const STILL = 8
const MOVE_MS = 280
const ARROWS: Record<string, Point> = {
	ArrowLeft: [-1, 0],
	ArrowRight: [1, 0],
	ArrowUp: [0, -1],
	ArrowDown: [0, 1],
}

function svg(name: string, attributes: Record<string, string>): SVGElement {
	const element = document.createElementNS(SVG, name)
	for (const [key, value] of Object.entries(attributes))
		element.setAttribute(key, value)
	return element
}

const measured = new Map<string, readonly Point[]>()
/** Points along a line, close enough to one another to measure from. */
function pointsOf(d: string): readonly Point[] {
	const known = measured.get(d)
	if (known) return known
	const path = svg("path", { d }) as SVGPathElement
	const length = path.getTotalLength()
	const points = Array.from({ length: 241 }, (_, i): Point => {
		const { x, y } = path.getPointAtLength((length * i) / 240)
		return [x, y]
	})
	measured.set(d, points)
	return points
}

const dot = ([x, y]: Point) => `M${x} ${y}h0`
const boxOf = ({ box, at }: Shape): Box =>
	box
		? { x: box[0], y: box[1], w: box[2], h: box[3] }
		: { x: at[0], y: at[1], w: 0, h: 0 }
const sizeOf = (shape: Shape) => {
	const { w, h } = boxOf(shape)
	return Math.max(w, h)
}

export function createMap(
	drawn: Drawn,
	label: string,
	load: () => Promise<MapData>,
): AtlasMap {
	const canvas = svg("svg", {
		role: "img",
		"aria-label": label,
	}) as SVGSVGElement
	const names = el("div", { class: "names", "aria-hidden": "true" })
	const failure = el("div", { class: "failure", role: "alert" })
	const reset = el(
		"button",
		{
			type: "button",
			class: "whole",
			"aria-label": strings.wholeMap,
			hidden: true,
		},
		icons.wholeMap(),
	)
	const element = el("div", { class: "atlas" }, canvas, names, failure, reset)

	let data: MapData | null = null
	let size = { w: 0, h: 0 }
	let view: Box = { x: 0, y: 0, w: 1, h: 1 }
	let targets: readonly string[] = []
	/** The places that the answer is one of. */
	let within: readonly string[] = []
	let onPick: ((id: string | null) => void) | null = null
	let picked: string | null = null
	let marks: readonly Mark[] = []
	/** The country tinted around the marks. */
	let home: string | undefined
	let isClose = false
	let frame = 0
	/** The learner moved the map: it stays there, whatever the page does. */
	let isMoved = false

	/** Those of the places asked for that this map has, and shows whole. */
	function pickable(): string[] {
		const { x, y, w, h } = whole()
		const edge = (DOT * w) / size.w
		return targets.filter(isDrawn).filter((id) => {
			// A dot of another map could be cut by the edge of this one.
			if (within.includes(id) || !isPoint(id)) return true
			const [a, b] = shapeOf(id).at
			return (
				a >= x + edge && a <= x + w - edge && b >= y + edge && b <= y + h - edge
			)
		})
	}
	const isDrawn = (id: string) =>
		drawn === "land" ? data!.countries[id] : data!.features[id]
	function shapeOf(id: string): Shape {
		const { countries, features } = data!
		if (drawn === "land" && countries[id]) return countries[id]
		const shape = (features[id] ?? countries[id])!
		return drawn === "point" ? { at: shape.seat ?? shape.at } : shape
	}
	const ratio = () => size.w / size.h
	/** As far as the map goes: all that there is to pick from. */
	function whole(): Box {
		const { w, h } = data!
		const isInside = ({ x, y, w: wide, h: high }: Box) =>
			x >= 0 && y >= 0 && x + wide <= w && y + high <= h
		// Russia runs off the map of Europe: the middle of what shows is enough.
		const places = within
			.filter(isDrawn)
			.map(shapeOf)
			.map((shape) =>
				isInside(boxOf(shape)) ? boxOf(shape) : boxOf({ at: shape.at }),
			)
		return around(
			places.length > 0 ? framed(places, { w, h }) : { x: 0, y: 0, w, h },
			ratio(),
		)
	}
	/** Pixels in a unit of the map. */
	const scale = () => size.w / view.w
	const isPoint = (id: string) =>
		drawn === "point" || (drawn === "land" && sizeOf(shapeOf(id)) < TINY)

	const isSmall = (id: string) =>
		isPoint(id) || sizeOf(shapeOf(id)) * scale() < SMALL

	// Drawing

	const layer = (name: string) =>
		canvas.querySelector<SVGGElement>(`g.${name}`)!

	function draw() {
		if (!data) return
		const land = svg("g", { class: "land" })
		land.append(svg("path", { class: "neutral", d: data.neutral }))
		for (const [id, { d }] of Object.entries(data.countries))
			land.append(svg("path", { "data-id": id, d: d! }))
		canvas.replaceChildren(
			land,
			svg("g", { class: "places" }),
			svg("g", { class: "touch" }),
		)
		drawPlaces()
		look()
	}

	/** The places to pick from, then the marked ones over them. */
	function drawPlaces() {
		if (!data) return
		const places = layer("places")
		const touch = layer("touch")
		places.replaceChildren()
		touch.replaceChildren()
		const role = (id: string) =>
			marks.find((mark) => mark.id === id)?.as ??
			(id === picked ? "picked" : "")
		for (const path of layer("land").querySelectorAll<SVGElement>("[data-id]"))
			path.setAttribute(
				"class",
				(drawn === "land" && role(path.dataset.id!)) ||
					(path.dataset.id === home ? "home" : ""),
			)
		const shown = [
			...targets
				.filter(isDrawn)
				.filter((id) => !marks.some((mark) => mark.id === id)),
			// A country can hold another, as the Ottoman Empire does Türkiye.
			...marks
				.map(({ id }) => id)
				.toSorted((a, b) => sizeOf(shapeOf(b)) - sizeOf(shapeOf(a))),
		]
		const hasFormer = marks.some(({ id }) => !data!.countries[id])
		for (const id of shown) {
			const shape = shapeOf(id)
			const as = role(id)
			if (isPoint(id)) {
				places.append(
					svg("path", { class: `rim ${as}`, "data-of": id, d: dot(shape.at) }),
					svg("path", { class: `spot ${as}`, "data-of": id, d: dot(shape.at) }),
				)
			} else if (shape !== data.countries[id] || (hasFormer && as)) {
				if (shape.water)
					places.append(
						svg("path", { class: `area water ${as}`, d: shape.water }),
					)
				places.append(
					svg("path", {
						class: `${drawn === "line" ? "line" : "area"} ${as}`,
						d: shape.d!,
					}),
				)
			}
			if (onPick) touch.append(touchOf(id, shape))
		}
		for (const { id, seat: isShown } of marks) {
			const { seat } = shapeOf(id)
			if (isShown && seat)
				places.append(
					svg("path", { class: "rim seat", d: dot(seat) }),
					svg("path", { class: "spot seat", d: dot(seat) }),
				)
		}
	}

	/** What a finger can hit: larger than what is drawn. */
	function touchOf(id: string, shape: Shape): SVGElement {
		const as = isPoint(id) ? "point" : drawn
		return svg("path", {
			class: as,
			"data-id": id,
			d: as === "point" ? dot(shape.at) : shape.d!,
			"stroke-width": String(2 * TOLERANCE[as]),
		})
	}

	/** Brings the picture in step with `view`. */
	function look() {
		if (!data || size.w === 0) return
		const { x, y, w, h } = view
		canvas.setAttribute("viewBox", `${x} ${y} ${w} ${h}`)
		reset.hidden = w > whole().w * 0.98
		const shown = new Set([...pickable(), ...marks.map(({ id }) => id)])
		for (const ring of layer("places").querySelectorAll<SVGElement>(
			"[data-of]",
		)) {
			const id = ring.dataset.of!
			// Close enough, a tiny country is itself, and needs no ring.
			const isItself = drawn === "land" && sizeOf(shapeOf(id)) * scale() > 26
			ring.toggleAttribute("hidden", isItself || !shown.has(id))
		}
		placeNames()
	}

	function placeNames() {
		const labels = [...names.querySelectorAll<HTMLElement>("[data-of]")]
		const latitudes = labels.map(({ dataset }) => shapeOf(dataset.of!).at[1])
		const taken = labels.flatMap(({ dataset }) => markedPoints(dataset.of!))
		for (const name of labels) {
			const shape = shapeOf(name.dataset.of!)
			const extent: Point = [name.offsetWidth, name.offsetHeight]
			const [middle] = onScreen(shape.at)
			// Of two neighbours, the lower one is named below.
			const isLower = shape.at[1] > Math.min(...latitudes)
			const spots =
				drawn === "line"
					? spotsAlong(markedPoints(name.dataset.of!), extent, size)
					: spotsAround(boxOnScreen(shape), middle, extent, isLower)
			const [left, top] = clearest(spots, extent, size, taken)
			name.style.transform = `translate(${left}px, ${top}px)`
			taken.push(...landmarks({ x: left, y: top, w: extent[0], h: extent[1] }))
		}
	}

	const onScreen = ([x, y]: Point): Point => [
		(x - view.x) * scale(),
		(y - view.y) * scale(),
	]
	function boxOnScreen(shape: Shape): Box {
		const { x, y, w, h } = boxOf(shape)
		const [left, top] = onScreen([x, y])
		return { x: left, y: top, w: w * scale(), h: h * scale() }
	}
	/** What no name may cover of a marked place, in pixels. */
	function markedPoints(id: string): Point[] {
		const shape = shapeOf(id)
		if (drawn === "line") return pointsOf(shape.d!).map(onScreen)
		return [
			...landmarks(boxOnScreen(shape)),
			...(shape.seat ? [onScreen(shape.seat)] : []),
		]
	}

	function stop() {
		cancelAnimationFrame(frame)
		frame = 0
	}

	function goTo(next: Box, isAnimated = true) {
		stop()
		const to = held(next, whole())
		const still = matchMedia("(prefers-reduced-motion: reduce)").matches
		if (!isAnimated || still) {
			view = to
			return look()
		}
		const from = view
		const start = performance.now()
		const step = (now: number) => {
			// The first frame can be dated before the call.
			const t = Math.min(1, Math.max(0, now - start) / MOVE_MS)
			view = between(from, to, 1 - (1 - t) ** 4)
			look()
			frame = t < 1 ? requestAnimationFrame(step) : 0
		}
		frame = requestAnimationFrame(step)
	}

	/** Close enough to see the marked places, with what is around them. */
	function resting(): Box {
		if (!isClose || marks.length === 0) return whole()
		const box = joined(marks.map(({ id }) => boxOf(shapeOf(id))))
		return held(closeUp(box, { w: data!.w, h: data!.h }, ratio()), whole())
	}

	// Picking

	function pick(id: string | null) {
		picked = id
		drawPlaces()
		look()
		onPick?.(id)
		element.setAttribute("aria-description", id === null ? "" : strings.picked)
	}

	/** Pixels from a tap to a small place. */
	function distance(id: string, [x, y]: Point): number {
		const shape = shapeOf(id)
		if (drawn === "line") return lineDistance(shape.d!, [x, y]) * scale()
		if (isPoint(id))
			return Math.hypot(shape.at[0] - x, shape.at[1] - y) * scale()
		const box = boxOf(shape)
		return (
			Math.hypot(
				Math.max(box.x - x, 0, x - box.x - box.w),
				Math.max(box.y - y, 0, y - box.y - box.h),
			) * scale()
		)
	}

	function offCentre(id: string, [x, y]: Point): number {
		const shape = shapeOf(id)
		return Math.hypot(shape.at[0] - x, shape.at[1] - y) / sizeOf(shape)
	}

	function lineDistance(d: string, [x, y]: Point): number {
		return Math.min(
			...pointsOf(d).map((at) => Math.hypot(at[0] - x, at[1] - y)),
		)
	}

	/** A tap that could mean several places brings the map closer instead. */
	function tap(clientX: number, clientY: number) {
		const under = document
			.elementsFromPoint(clientX, clientY)
			.filter((hit) => canvas.contains(hit)) as SVGElement[]
		const idsOf = (paths: readonly SVGElement[]) =>
			new Set(paths.map(({ dataset }) => dataset.id!))
		const lands = under.filter((path) => layer("land").contains(path))
		const landIds = idsOf(lands)
		// Deserts and ranges have no edge to be inside of.
		const isArea = drawn === "area"
		const can = new Set(pickable())
		const hits = [...idsOf(under)].filter((id) => can.has(id))
		const at = pointAt(clientX, clientY)
		const meant = meantBy(
			hits.map((id) => ({
				id,
				gap: distance(id, at),
				isSmall: drawn === "line" || (!isArea && isSmall(id)),
				off: offCentre(id, at),
				isUnder: isArea || landIds.has(id),
			})),
			{
				zoom: whole().w / view.w,
				isLine: drawn === "line",
				isOnLand: isArea || (drawn === "land" && lands.length > 0),
			},
		)
		if (meant !== "closer") return pick(meant.pick)
		pick(null)
		isMoved = true
		const middles = hits.map((id) => shapeOf(id).at)
		const closer = zoomed(view, zoomToSplit(middles, scale()), at, whole())
		// A dot near an edge would leave the screen by it.
		const dots = hits.filter(isPoint).map((id) => shapeOf(id).at)
		const air = (TOLERANCE.point * closer.w) / size.w
		goTo(dots.length > 0 ? showing(closer, dots, air) : closer)
	}

	// Moving

	function pointAt(clientX: number, clientY: number): Point {
		const box = canvas.getBoundingClientRect()
		return [
			view.x + (clientX - box.left) / scale(),
			view.y + (clientY - box.top) / scale(),
		]
	}

	const fingers = new Map<number, { x: number; y: number }>()
	let start = { x: 0, y: 0 }
	let isTap = false
	let grip: { at: Point; spread: number; w: number } | null = null

	const hold = () => {
		const all = [...fingers.values()]
		const x = all.reduce((sum, finger) => sum + finger.x, 0) / all.length
		const y = all.reduce((sum, finger) => sum + finger.y, 0) / all.length
		const [a, b] = all
		return { x, y, spread: a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0 }
	}
	const regrip = () => {
		if (fingers.size === 0) return (grip = null)
		const { x, y, spread } = hold()
		grip = { at: pointAt(x, y), spread, w: view.w }
	}

	// A field keeps the focus, and a phone its keyboard, while the map moves.
	element.addEventListener("mousedown", (event) => {
		if (!onPick) event.preventDefault()
	})
	canvas.addEventListener("pointerdown", (event) => {
		if (!data || event.button !== 0) return
		stop()
		isTap = fingers.size === 0
		start = { x: event.clientX, y: event.clientY }
		fingers.set(event.pointerId, { ...start })
		canvas.setPointerCapture(event.pointerId)
		regrip()
	})
	canvas.addEventListener("pointermove", (event) => {
		const finger = fingers.get(event.pointerId)
		if (!finger || !grip) return
		finger.x = event.clientX
		finger.y = event.clientY
		if (Math.hypot(finger.x - start.x, finger.y - start.y) >= STILL)
			isTap = false
		if (isTap) return
		isMoved = true
		// What was under the fingers stays under them.
		const { x, y, spread } = hold()
		const w = widthOn(
			whole(),
			grip.spread > 0 ? (grip.w * grip.spread) / spread : grip.w,
		)
		const box = canvas.getBoundingClientRect()
		const unit = w / size.w
		view = held(
			{
				x: grip.at[0] - (x - box.left) * unit,
				y: grip.at[1] - (y - box.top) * unit,
				w,
				h: w / ratio(),
			},
			whole(),
		)
		look()
	})
	const lift = (event: PointerEvent) => {
		if (!fingers.delete(event.pointerId)) return
		if (event.type === "pointerup" && isTap && onPick)
			tap(event.clientX, event.clientY)
		regrip()
	}
	canvas.addEventListener("pointerup", lift)
	canvas.addEventListener("pointercancel", lift)
	canvas.addEventListener(
		"wheel",
		(event) => {
			if (!data) return
			event.preventDefault()
			stop()
			isMoved = true
			const by = Math.exp(-event.deltaY * (event.ctrlKey ? 0.012 : 0.0022))
			view = held(
				zoomed(view, by, pointAt(event.clientX, event.clientY), whole()),
				whole(),
			)
			look()
		},
		{ passive: false },
	)
	reset.addEventListener("click", () => {
		isClose = false
		isMoved = false
		goTo(whole())
		element.focus({ preventScroll: true })
	})
	element.addEventListener("keydown", (event) => {
		if (!data || event.metaKey || event.ctrlKey || event.altKey) return
		const middle: Point = [view.x + view.w / 2, view.y + view.h / 2]
		const closer = { "+": 1.6, "=": 1.6, "-": 1 / 1.6 }[event.key]
		if (closer) {
			isMoved = true
			const at = picked ? shapeOf(picked).at : middle
			goTo(zoomed(view, closer, at, whole()), false)
			return event.preventDefault()
		}
		const way = ARROWS[event.key]
		if (!way || !onPick) return
		event.preventDefault()
		// Some countries have their middle where the map does not go.
		const room = whole()
		const places = pickable()
			.map((id) => ({ at: shapeOf(id).at as Point, target: id }))
			.filter(
				({ at: [x, y], target }) =>
					target !== picked &&
					x >= room.x &&
					y >= room.y &&
					x <= room.x + room.w &&
					y <= room.y + room.h,
			)
		const next = picked
			? towards(shapeOf(picked).at, way, places)
			: places.toSorted(
					(a, b) =>
						Math.hypot(a.at[0] - middle[0], a.at[1] - middle[1]) -
						Math.hypot(b.at[0] - middle[0], b.at[1] - middle[1]),
				)[0]?.target
		if (!next) return
		pick(next)
		const [x, y] = shapeOf(next).at
		const edge = view.w * 0.08
		const isSeen =
			x > view.x + edge &&
			x < view.x + view.w - edge &&
			y > view.y + edge &&
			y < view.y + view.h - edge
		if (isSeen) return
		isMoved = true
		goTo({ ...view, x: x - view.w / 2, y: y - view.h / 2 }, false)
	})

	new ResizeObserver(([entry]) => {
		const { width, height } = entry!.contentRect
		if (width === 0 || height === 0) return
		size = { w: width, h: height }
		if (!data) return
		const isMoving = frame !== 0
		stop()
		view = held(reshaped(view, ratio()), whole())
		if (isMoved) look()
		else goTo(resting(), isMoving)
	}).observe(element)

	async function fill() {
		failure.replaceChildren()
		try {
			data = await load()
		} catch {
			failure.append(
				el("p", {}, strings.mapFailed),
				button("quiet", { label: app.retry, onPress: () => void fill() }),
			)
			return
		}
		showNames()
		draw()
		if (size.w > 0) {
			view = resting()
			look()
		}
	}
	void fill()

	const showNames = () =>
		names.replaceChildren(
			...marks
				.filter(({ name }) => name)
				.map(({ id, as, name }) =>
					el("span", { class: as, "data-of": id }, name!),
				),
		)

	return {
		element,
		ask(ids, among, then) {
			targets = ids
			within = among
			onPick = then
			element.setAttribute("role", "application")
			element.setAttribute("aria-label", label)
			canvas.setAttribute("aria-hidden", "true")
			element.setAttribute("tabindex", "0")
			element.setAttribute(FOCUS_ATTRIBUTE, "map")
			if (data) drawPlaces()
		},
		show(next, how, country) {
			marks = next
			home = country
			isClose = how === "close"
			onPick = null
			picked = null
			// « here » keeps the view of the question.
			isMoved = how === "here"
			for (const name of [
				"role",
				"aria-label",
				"aria-description",
				"tabindex",
				FOCUS_ATTRIBUTE,
			])
				element.removeAttribute(name)
			canvas.setAttribute("aria-label", strings.mapLabel)
			canvas.removeAttribute("aria-hidden")
			if (!data) return
			showNames()
			drawPlaces()
			look()
			if (size.w > 0 && how !== "here") goTo(resting())
		},
	}
}
