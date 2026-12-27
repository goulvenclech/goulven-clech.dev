import { stroke } from "$src/client/icons"
import { icons as map } from "$src/map/icons"

/** A pin, a place and its line, a star and a flag. */
export const icons = {
	find: map.find,
	name: stroke(20, "M4 5.5h0M8 5.5h8.5M4 11h12.5M4 16.5h8"),
	capital: stroke(
		20,
		"M10 2.8l2.2 4.6 5 .7-3.6 3.5.9 5-4.5-2.4-4.5 2.4.9-5L2.8 8.1l5-.7z",
	),
	flag: stroke(20, "M4.5 18V3.2M4.5 4h11.4l-2.6 3.9 2.6 3.9H4.5"),
}
