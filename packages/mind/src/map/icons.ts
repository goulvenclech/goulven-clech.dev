import { stroke } from "$src/client/icons"

export const icons = {
	/** A pin. */
	find: stroke(
		20,
		"M10 18c3.6-4 5.4-7 5.4-9.6a5.4 5.4 0 0 0-10.8 0C4.6 11 6.4 14 10 18zM10 8.4h0",
	),
	/** Four corners. */
	wholeMap: stroke(
		20,
		"M3.5 7.5v-4h4M12.5 3.5h4v4M16.5 12.5v4h-4M7.5 16.5h-4v-4",
	),
}
