/**
 * The maps a card can show. Each is drawn in Lambert's azimuthal equal-area
 * projection around its own centre, so that no region is stretched.
 */
export interface Frame {
	/** Centre of the projection: longitude, latitude. */
	centre: [number, number]
	/** What has to be on screen, in degrees: west, south, east, north. */
	focus: [number, number, number, number]
	/** Near enough for its lakes to be landmarks. */
	lakes?: true
}

export const frames: Record<string, Frame> = {
	europe: { centre: [14, 53], focus: [-23, 35, 44, 70.5] },
	africa: { centre: [18, 2], focus: [-24, -34.5, 57, 37] },
	"middle-east": { centre: [45, 28], focus: [26, 12.5, 63, 43.5] },
	"central-south-asia": { centre: [73, 30], focus: [45, 1, 96, 54] },
	"east-asia": { centre: [115, 20], focus: [88, -11, 146, 52] },
	"north-america": { centre: [-98, 48], focus: [-165, 15, -55, 72] },
	"central-america": { centre: [-78, 17], focus: [-107, 7, -59, 31] },
	"south-america": { centre: [-60, -20], focus: [-81, -55, -35, 12.5] },
	oceania: { centre: [160, -12], focus: [113, -46, -155, 20] },
	australasia: { centre: [145, -26], focus: [113, -46, 178.5, 0] },
	asia: { centre: [92, 36], focus: [27, -9, 148, 72] },
	finland: { centre: [26, 64.5], focus: [20, 59.5, 31.6, 70.1], lakes: true },
}
