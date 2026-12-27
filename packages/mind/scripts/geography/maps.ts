/**
 * Draws the maps of both packs from Natural Earth, in `public/maps/`.
 *
 *     pnpm geography:maps
 *
 * Needs `mapshaper`, installed next to the sources (see the README).
 */
import { execFile } from "node:child_process"
import { mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { promisify } from "node:util"
import { gzipSync } from "node:zlib"
import { mapOf } from "../../src/geography/compile.ts"
import { frames, type Frame } from "./frames.ts"
import {
	CACHE,
	DATA,
	ecoregion,
	naturalEarth,
	PUBLIC,
	readJson,
	wikidataAbout,
	WORK,
	type Feature,
	inside,
	parts,
} from "./sources.ts"

type Point = [number, number]
type Ring = Point[]

/** Longest side of what a map must show, in the units its paths are in. */
const SIZE = 2000
/** Detail kept: what is smaller than this many units is dropped. */
const DETAIL = 1.3
/** A shape narrower than this is drawn as a point: its capital. */
const POINT = 60
const EARTH = 6371

const run = promisify(execFile)
/** One command as the shell would take it: no path here has a space. */
const mapshaper = (command: string) =>
	run(
		join(CACHE, "tool/node_modules/.bin/mapshaper"),
		command.trim().split(/\s+/),
		{ maxBuffer: 2 ** 28 },
	)
const save = (name: string, features: Feature[]) => {
	const path = join(WORK, `${name}.geojson`)
	writeFileSync(path, JSON.stringify({ type: "FeatureCollection", features }))
	return path
}
const load = (path: string): Feature<{ id: string }>[] =>
	readJson(path).features ?? []

/** Lambert azimuthal equal-area on a sphere, in kilometres, y down. */
function project([lon0, lat0]: Point) {
	const rad = Math.PI / 180
	const [sin0, cos0] = [Math.sin(lat0 * rad), Math.cos(lat0 * rad)]
	return ([lon, lat]: readonly number[]): Point => {
		const l = (lon! - lon0) * rad
		const [sin, cos] = [Math.sin(lat! * rad), Math.cos(lat! * rad)]
		const k = Math.sqrt(2 / (1 + sin0 * sin + cos0 * cos * Math.cos(l)))
		return [
			EARTH * k * cos * Math.sin(l),
			-EARTH * k * (cos0 * sin - sin0 * cos * Math.cos(l)),
		]
	}
}

const boxOf = (points: readonly Point[]) => {
	const xs = points.map(([x]) => x)
	const ys = points.map(([, y]) => y)
	const [x, y] = [Math.min(...xs), Math.min(...ys)]
	return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y }
}

/** From kilometres to the units of the map, and what is kept around it. */
function layout({ centre, focus: [west, south, east, north] }: Frame) {
	const to = project(centre)
	const right = east < west ? east + 360 : east
	const edges = Array.from({ length: 41 }, (_, i) => i / 40).flatMap((t) => [
		to([west + (right - west) * t, south]),
		to([west + (right - west) * t, north]),
		to([west, south + (north - south) * t]),
		to([right, south + (north - south) * t]),
	])
	const box = boxOf(edges)
	const margin = 0.03 * Math.max(box.w, box.h)
	const [w, h] = [box.w + 2 * margin, box.h + 2 * margin]
	const scale = SIZE / Math.max(w, h)
	const [cx, cy] = [box.x + box.w / 2, box.y + box.h / 2]
	// The land beyond the focus fills a screen of any usual shape.
	const [halfW, halfH] = [Math.max(w, h * 3.2) / 2, Math.max(h, w * 1.8) / 2]
	return {
		w: Math.round(w * scale),
		h: Math.round(h * scale),
		scale,
		clip: [cx - halfW, cy - halfH, cx + halfW, cy + halfH] as const,
		point: ([x, y]: Point): Point => [
			Math.round((x - cx + w / 2) * scale),
			Math.round((y - cy + h / 2) * scale),
		],
		place: (coordinates: Point): Point => {
			const [x, y] = to(coordinates)
			return [
				Math.round((x - cx + w / 2) * scale),
				Math.round((y - cy + h / 2) * scale),
			]
		},
	}
}

const area = (ring: Ring) =>
	Math.abs(
		ring.reduce((sum, [x, y], i) => {
			const [u, v] = ring[(i + 1) % ring.length]!
			return sum + x * v - u * y
		}, 0) / 2,
	)

/** A path in relative steps, the shortest way to write one. */
function path(points: readonly Point[], closed: boolean): string {
	let [px, py] = points[0]!
	const steps = points.slice(1, closed ? -1 : undefined).map(([x, y]) => {
		const [dx, dy] = [x - px, y - py]
		;[px, py] = [x, y]
		return `${dx}${dy < 0 ? "" : " "}${dy}`
	})
	return `M${points[0]!.join(" ")}l${steps.join(" ").replaceAll(" -", "-")}${closed ? "z" : ""}`
}

/**
 * The point of a shape that is furthest from its edges, to put its name: on
 * the map, for a country that runs off it.
 */
function middle(rings: Ring[], [wide, high]: Point): Point {
	const whole = boxOf(rings[0]!)
	const [x, y] = [Math.max(0, whole.x), Math.max(0, whole.y)]
	const w = Math.min(wide, whole.x + whole.w) - x
	const h = Math.min(high, whole.y + whole.h) - y
	if (w <= 0 || h <= 0) return [Math.round(whole.x), Math.round(whole.y)]
	const edge = rings.flat()
	let best: Point = [Math.round(x + w / 2), Math.round(y + h / 2)]
	let room = -1
	for (let i = 1; i < 24; i++) {
		for (let j = 1; j < 24; j++) {
			const at: Point = [x + (w * i) / 24, y + (h * j) / 24]
			if (!inside(at, rings)) continue
			const near = Math.min(
				...edge.map(([a, b]) => Math.hypot(a - at[0], b - at[1])),
				at[0],
				at[1],
				wide - at[0],
				high - at[1],
			)
			if (near > room)
				[room, best] = [near, [Math.round(at[0]), Math.round(at[1])]]
		}
	}
	return best
}

/** Thousands of units on a side are drawn with whole numbers. */
const rounded = (ring: number[][], point: (at: Point) => Point) =>
	ring
		.map(([x, y]) => point([x!, -y!]))
		.filter((at, i, all) => i === 0 || at.join() !== all[i - 1]!.join())

interface Shape {
	d: string
	/** Its main piece: x, y, width, height. */
	box: number[]
	/** Where its name goes, and where a shape too small to see is. */
	at: Point
	/** The capital, on the map that asks for the country. */
	seat?: Point
}

function areaShape(
	geometry: Feature["geometry"],
	point: (at: Point) => Point,
	smallest: number,
	size: Point,
): Shape | null {
	const polygons = parts(geometry, "Polygon")
		.map((rings: number[][][]) => rings.map((ring) => rounded(ring, point)))
		.map((rings) => ({ rings, size: area(rings[0]!) }))
		.sort((a, b) => b.size - a.size)
	const main = polygons[0]
	if (!main) return null
	// An archipelago keeps its islands, however small.
	const kept = polygons.filter(
		({ rings, size }, i) =>
			rings[0]!.length > 3 && (size >= smallest || (main.size < 400 && i < 14)),
	)
	const { x, y, w, h } = boxOf(main.rings[0]!)
	return {
		d: kept
			.flatMap(({ rings }) =>
				rings.filter(
					(ring, i) => ring.length > 3 && (i === 0 || area(ring) > 14),
				),
			)
			.map((ring) => path(ring, true))
			.join(""),
		box: [x, y, w, h],
		at: middle(main.rings, size),
	}
}

function lineShape(
	geometry: Feature["geometry"],
	point: (at: Point) => Point,
): Shape | null {
	const lines = parts(geometry, "LineString")
		.map((line: number[][]) => rounded(line, point))
		.filter((line) => line.length > 1)
	if (lines.length === 0) return null
	const all = lines.flat()
	const { x, y, w, h } = boxOf(all)
	const centre: Point = [x + w / 2, y + h / 2]
	const at = all.toSorted(
		(a, b) =>
			Math.hypot(a[0] - centre[0], a[1] - centre[1]) -
			Math.hypot(b[0] - centre[0], b[1] - centre[1]),
	)[0]!
	return { d: lines.map((l) => path(l, false)).join(""), box: [x, y, w, h], at }
}

// The world: the pack's countries under the borders the UN recognises.
mkdirSync(WORK, { recursive: true })
const countries: any[] = readJson(join(DATA, "countries.json"))
const places: any[] = readJson(join(DATA, "places.json"))
const former: any[] = readJson(join(DATA, "former.json")).countries
const borders = readJson(join(DATA, "borders.json"))
/** The Finnish pack's own map, and its places by note. */
const finnish = readJson(join(DATA, "../fi/map.json"))
const moved = new Map<string, string | null>(
	borders.moved.map((m: any) => [m.code, m.to]),
)
const joinedTo = new Map<string, string>(
	borders.joined.map((j: any) => [j.code, j.to]),
)
const NEUTRAL = "neutral"
const known = new Set(countries.map(({ id }) => id))

const admin0 = await naturalEarth("ne_10m_admin_0_countries")
const idOf = (p: any): string => {
	if (p.ADM0_A3 === "PSX") return "ps"
	const whole = joinedTo.get(p.ADM0_A3)
	if (whole) return whole
	const own =
		["Sovereign country", "Country", "Sovereignty"].includes(p.TYPE) ||
		p.ADM0_A3 === "ISR"
	const id = p.ISO_A2_EH.toLowerCase()
	return own && known.has(id) ? id : NEUTRAL
}
const disputed = save(
	"disputed",
	(await naturalEarth("ne_10m_admin_0_disputed_areas"))
		.filter(({ properties: p }) => moved.has(p.BRK_A3))
		.map((f) => ({
			...f,
			properties: { id: moved.get(f.properties.BRK_A3) ?? NEUTRAL },
		})),
)
const states = save(
	"states",
	admin0.map((f) => ({ ...f, properties: { id: idOf(f.properties) } })),
)
const world = join(WORK, "world.geojson")
await mapshaper(`-i ${states} -erase ${disputed} -o ${WORK}/base.geojson`)
await mapshaper(
	`-i ${WORK}/base.geojson ${disputed} combine-files
	-merge-layers force -dissolve2 id -o ${world}`,
)
const lakes = await naturalEarth("ne_10m_lakes")
const lakeland = join(WORK, "lakeland.geojson")
await mapshaper(`-i ${world} -erase ${save("lakes", lakes)} -o ${lakeland}`)
const drawn = new Map(load(world).map((f) => [f.properties.id, f]))
const missing = countries.filter(({ id }) => !drawn.has(id))
if (missing.length > 0)
	throw new Error(`No shape for ${missing.map(({ id }) => id).join(", ")}`)

// Former countries, from today's countries and provinces.
const provinces = await naturalEarth("ne_10m_admin_1_states_provinces")
const pieces = former.flatMap(({ id, parts }) =>
	(parts as any[]).flatMap((part): Feature[] => {
		const { regions: kept, without: lost } = part
		const found =
			kept || lost
				? provinces.filter(
						({ properties: p }) =>
							p.iso_a2 === part.country.toUpperCase() &&
							(kept?.includes(p.name) ?? !lost.includes(p.name)),
					)
				: part.neutral
					? admin0.filter(({ properties: p }) => p.NAME === part.neutral)
					: [drawn.get(part.country)!]
		const expected = part.regions?.length ?? 1
		if (found.length < expected)
			throw new Error(
				`${id}: ${found.length} of ${expected} pieces in ${part.country}`,
			)
		return found.map((f) => ({
			...f,
			properties: { id, within: part.within?.join() ?? "" },
		}))
	}),
)
// One at a time: they overlap, and mapshaper shares out what overlaps.
const unions = save(
	"unions",
	(
		await Promise.all(
			former.map(async ({ id }) => {
				const own = pieces.filter((f) => f.properties.id === id)
				const cuts = [...new Set(own.map((f) => f.properties.within))]
				const cut = await Promise.all(
					cuts.map(async (within, i) => {
						const whole = own.filter((f) => f.properties.within === within)
						const path = save(`pieces-${id}-${i}`, whole)
						if (within === "") return path
						const out = `${WORK}/cut-${id}-${i}.geojson`
						await mapshaper(`-i ${path} -clip bbox=${within} -o ${out}`)
						return out
					}),
				)
				const out = `${WORK}/union-${id}.geojson`
				await mapshaper(
					`-i ${cut.join(" ")} combine-files -merge-layers force
					-dissolve2 id -o ${out}`,
				)
				return load(out)
			}),
		)
	).flat(),
)

/** Area on the sphere, in km². */
function squareKilometres(geometry: Feature["geometry"]): number {
	const rad = Math.PI / 180
	const ringArea = (ring: number[][]) =>
		ring.reduce((sum, [x1, y1], i) => {
			const [x2, y2] = ring[(i + 1) % ring.length]!
			return (
				sum +
				(x2! - x1!) * rad * (2 + Math.sin(y1! * rad) + Math.sin(y2! * rad))
			)
		}, 0) *
		(EARTH ** 2 / 2)
	return parts(geometry, "Polygon")
		.flat()
		.reduce((sum: number, ring: number[][]) => sum - ringArea(ring), 0)
}
for (const union of load(unions)) {
	const { area: then, borders } = former.find(
		({ id }) => id === union.properties.id,
	)
	const now = Math.abs(squareKilometres(union.geometry))
	const gap = then ? `${((now / then - 1) * 100).toFixed(0)}%` : "no figure"
	console.log(
		`${union.properties.id}: ${Math.round(now)} km², ${gap} (${borders})`,
	)
}

// Rivers, deserts, ranges.
const streams = await naturalEarth("ne_10m_rivers_lake_centerlines")
const regions = await naturalEarth("ne_10m_geography_regions_polys")
const seas = await naturalEarth("ne_10m_geography_marine_polys")
const lines = save(
	"rivers",
	[
		...places.filter(({ stretches }) => stretches),
		...Object.entries(finnish.rivers).map(([id, river]) => ({
			id,
			stretches: [river],
		})),
	].flatMap(({ id, stretches, cut }) =>
		(stretches as number[]).flatMap((stretch) =>
			streams
				.filter(({ properties: p }) => p.rivernum === stretch)
				.flatMap((f) => parts(f.geometry, "LineString"))
				.map((line: number[][]) =>
					cut?.stretch === stretch
						? line.filter(
								([, lat]) =>
									lat! <= (cut.south ?? 90) && lat! >= (cut.north ?? -90),
							)
						: line,
				)
				.filter((line: number[][]) => line.length > 1)
				.map((coordinates: number[][]) => ({
					type: "Feature",
					properties: { id },
					geometry: { type: "LineString", coordinates },
				})),
		),
	),
)
const elsewhere: Feature[] = await Promise.all(
	places
		.filter(({ ecoregion }) => ecoregion)
		.map(async (place) => ({
			properties: { id: place.id },
			geometry: await ecoregion(place.ecoregion),
		})),
)
const areas = save("areas", [
	...elsewhere.map((f) => ({ type: "Feature", ...f })),
	...Object.entries(finnish.lakes).map(([id, lake]) => {
		const shape = lakes.find(({ properties: p }) => p.ne_id === lake)
		if (!shape) throw new Error(`No shape for ${id}`)
		return { ...shape, properties: { id } }
	}),
	...places.flatMap(({ id, region, waters }) => {
		const shape = region
			? regions.find(({ properties: p }) => p.NE_ID === region)
			: waters && seas.find(({ properties: p }) => p.name === waters)
		if ((region || waters) && !shape) throw new Error(`No shape for ${id}`)
		return shape ? [{ ...shape, properties: { id } }] : []
	}),
])

const capitals = new Map(
	(
		await wikidataAbout(
			"capital-at",
			countries.flatMap(({ capital }) => capital?.qid ?? []),
			"?at",
			"?item wdt:P625 ?at.",
		)
	).map(({ item, at }) => [
		item!,
		at!.match(/-?[\d.]+/g)!.map(Number) as Point,
	]),
)

mkdirSync(join(PUBLIC, "maps"), { recursive: true })

async function build(name: string) {
	const frame = frames[name]!
	const plan = layout(frame)
	const [lon, lat] = frame.centre
	const [x0, y0, x1, y1] = plan.clip
	const extent: Point = [plan.w, plan.h]
	const projected = async (input: string, kind: string) => {
		const out = join(WORK, `${name}-${kind}.geojson`)
		// A thin stretch between two banks would close up.
		const detail = kind.endsWith("-river-banks") ? DETAIL / 5 : DETAIL
		await mapshaper(
			`-i ${input}
			-proj +proj=laea +lat_0=${lat} +lon_0=${lon} +x_0=0 +y_0=0 +R=${EARTH} +units=m
			-clip bbox=${x0},${-y1},${x1},${-y0}
			-dissolve id
			-simplify visvalingam interval=${detail / plan.scale} keep-shapes
			${kind === "land" ? "-clean" : ""}
			-o ${out} precision=0.001`,
		)
		return load(out)
	}
	const home = (id: string) =>
		former.some((place) => place.id === id && place.frame === name) ||
		(name === finnish.name && (id in finnish.lakes || id in finnish.rivers)) ||
		places.some((place) => place.id === id && mapOf(place) === name)
	/** One by one: together, those that overlap would share it out. */
	const apart = async (input: string, kind: string) => {
		const own = load(input).filter(({ properties }) => home(properties.id))
		const shapes = await Promise.all(
			own.map((shape) => {
				const { id } = shape.properties
				const banks = places.some((p) => p.id === id && p.waters)
				return projected(
					save(`${name}-${id}`, [shape]),
					`${kind}-${id}${banks ? "-river-banks" : ""}`,
				)
			}),
		)
		return shapes.flat()
	}
	const [land, unionShapes, lineShapes, areaShapes] = await Promise.all([
		projected(frame.lakes ? lakeland : world, "land"),
		apart(unions, "unions"),
		projected(lines, "lines"),
		apart(areas, "areas"),
	])
	const countriesOut: Record<string, Shape> = {}
	const features: Record<string, Partial<Shape>> = {}
	let neutral = ""
	for (const { properties, geometry } of land) {
		const shape = areaShape(
			geometry,
			plan.point,
			properties.id === NEUTRAL ? 20 : 14,
			extent,
		)
		if (!shape) continue
		if (properties.id === NEUTRAL) {
			neutral = shape.d
			continue
		}
		const country = countries.find(({ id }) => id === properties.id)
		const seat = capitals.get(country.capital?.qid)
		if (seat && Math.max(shape.box[2]!, shape.box[3]!) < POINT)
			shape.at = plan.place(seat)
		else if (seat && country.frame === name) shape.seat = plan.place(seat)
		countriesOut[properties.id] = shape
	}
	for (const { properties, geometry } of unionShapes) {
		const { capital } = former.find((f) => f.id === properties.id)
		const today = countries.find(({ id }) => id === capital.today)
		const seat = today
			? capitals.get(today.capital.qid)!
			: places.find(({ id }) => id === capital.today).at
		features[properties.id] = {
			...areaShape(geometry, plan.point, 14, extent)!,
			seat: plan.place(seat),
		}
	}
	for (const { properties, geometry } of areaShapes)
		features[properties.id] = areaShape(geometry, plan.point, 14, extent)!
	for (const { properties, geometry } of lineShapes) {
		if (!home(properties.id)) continue
		const { d, ...line } = lineShape(geometry, plan.point)!
		const mouth = features[properties.id]
		features[properties.id] = {
			...line,
			...(mouth && { box: joined(line.box, mouth.box!), at: mouth.at! }),
			d,
			...(mouth && { water: mouth.d }),
		} as Shape
	}
	// A city is on its country's map too, for who takes it for the capital.
	const holds = (id: string) =>
		countries.some((country) => country.id === id && country.frame === name)
	for (const place of places)
		if (place.at && (home(place.id) || holds(place.country)))
			features[place.id] = { at: plan.place(place.at) }
	if (name === finnish.name)
		for (const [id, at] of Object.entries<Point>(finnish.towns))
			features[id] = { at: plan.place(at) }

	const file = JSON.stringify({
		w: plan.w,
		h: plan.h,
		neutral,
		countries: countriesOut,
		features,
	})
	writeFileSync(join(PUBLIC, "maps", `${name}.json`), file)
	const [raw, packed] = [file.length, gzipSync(file).length]
	console.log(
		`${name}: ${Object.keys(countriesOut).length} countries, ${Object.keys(features).length} others, ${(raw / 1024).toFixed(0)} kB, ${(packed / 1024).toFixed(0)} kB compressed`,
	)
}

const joined = (a: number[], b: number[]) => {
	const { x, y, w, h } = boxOf([
		[a[0]!, a[1]!],
		[a[0]! + a[2]!, a[1]! + a[3]!],
		[b[0]!, b[1]!],
		[b[0]! + b[2]!, b[1]! + b[3]!],
	])
	return [x, y, w, h]
}

const queue = Object.keys(frames)
await Promise.all(
	[1, 2, 3].map(async () => {
		for (let name = queue.shift(); name; name = queue.shift()) await build(name)
	}),
)
