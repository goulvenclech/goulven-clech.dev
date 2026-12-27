import { vi } from "vitest"
import type { MapData } from "$src/map/mapData"

/** Serves this map, on a screen as large as it. */
export function stubMap(map: MapData): void {
	vi.stubGlobal("fetch", async () => Response.json(map))
	const contentRect = { width: map.w, height: map.h }
	vi.stubGlobal(
		"ResizeObserver",
		class {
			constructor(readonly tell: (entries: unknown[]) => void) {}
			observe = () => this.tell([{ contentRect }])
		},
	)
}
