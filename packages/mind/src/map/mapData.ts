/** What `scripts/geography/maps.ts` writes for each map. */
export interface Shape {
	/** Absent for a city, which is only a point. */
	d?: string
	/** A river's mouth, where it is as wide as a sea. */
	water?: string
	/** Its main piece: x, y, width, height. */
	box?: [number, number, number, number]
	/** Where its name goes, and where it is when too small to see. */
	at: [number, number]
	/** Its capital, where it is wide enough to have a place in it. */
	seat?: [number, number]
}
export interface MapData {
	w: number
	h: number
	/** Land no card asks for. */
	neutral: string
	countries: Record<string, Shape>
	features: Record<string, Shape>
}

const maps = new Map<string, Promise<MapData>>()

/** Fetched once a visit; a map that failed is asked for again. */
export function loadMap(name: string): Promise<MapData> {
	const known = maps.get(name)
	if (known) return known
	const map = fetch(`/maps/${name}.json`).then((answer) => {
		if (!answer.ok) throw new Error(`the ${name} map answered ${answer.status}`)
		return answer.json() as Promise<MapData>
	})
	maps.set(name, map)
	map.catch(() => maps.delete(name))
	return map
}

/** The card shows a map that failed, and asks for it again. */
export const preloadMap = (name: string): void =>
	void loadMap(name).catch(() => {})
