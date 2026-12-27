/** Every word a map adds to the interface. */
export const strings = {
	find: "Find it on the map",
	/** The map while it asks, for who cannot see it. */
	findLabel: (name: string) =>
		`Map. Find ${name}. The arrow keys go from place to place.`,
	youPicked: (name: string) => `You picked ${name}.`,
	/** Read out: the map shows the right place. */
	shown: "The right place is marked.",
	mapLabel: "Map, with one place marked",
	picked: "One place picked",
	wholeMap: "Show the whole map",
	mapFailed: "The map didn’t load.",
}
