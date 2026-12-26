import { stroke } from "$src/client/icons"

/** A pin, a place and its line, a star, a flag, and four corners. */
export const icons = {
	find: stroke(
		20,
		"M10 18c3.6-4 5.4-7 5.4-9.6a5.4 5.4 0 0 0-10.8 0C4.6 11 6.4 14 10 18zM10 8.4h0",
	),
	name: stroke(20, "M4 5.5h0M8 5.5h8.5M4 11h12.5M4 16.5h8"),
	capital: stroke(
		20,
		"M10 2.8l2.2 4.6 5 .7-3.6 3.5.9 5-4.5-2.4-4.5 2.4.9-5L2.8 8.1l5-.7z",
	),
	flag: stroke(20, "M4.5 18V3.2M4.5 4h11.4l-2.6 3.9 2.6 3.9H4.5"),
	wholeMap: stroke(
		20,
		"M3.5 7.5v-4h4M12.5 3.5h4v4M16.5 12.5v4h-4M7.5 16.5h-4v-4",
	),
}
