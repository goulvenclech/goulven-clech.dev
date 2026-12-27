import type { PlaceKind } from "./deck"

const list = new Intl.ListFormat("en-GB")
/** Countries named in full; more would fill the card. */
const LISTED = 4

/** Every word the geography cards add to the interface. */
const kinds: Record<PlaceKind, string> = {
	country: "country",
	former: "former country",
	city: "city",
	river: "river",
	desert: "desert",
	range: "mountain range",
}

export const strings = {
	find: (kind: PlaceKind) => `Find the ${kinds[kind]}`,
	name: (kind: PlaceKind) => `Name the ${kinds[kind]}`,
	flag: "Name the country",
	capital: "Name the capital",
	field: { name: "Its name", capital: "The capital" },
	flagLabel: "A flag",
	capitalOf: (capital: string, country: string) =>
		`${capital} is the capital of ${country}.`,
	capitalWas: (capital: string, country: string) =>
		`${capital} was the capital of ${country}.`,
	notCapital: (city: string, country: string) =>
		`${city} is in ${country}, but is not its capital.`,
	/** What an answer adds about a city, a river, a desert or a range. */
	placeIn: (place: string, countries: readonly string[]) =>
		countries.length > LISTED
			? `${place} is in ${countries.slice(0, 3).join(", ")} and other countries.`
			: `${place} is in ${list.format(countries)}.`,
	rises: (river: string, country: string) => `${river} rises in ${country}.`,
	flows: (river: string, water: string) => `${river} flows into ${water}.`,
	risesAndFlows: (river: string, country: string, water: string) =>
		`${river} rises in ${country} and flows into ${water}.`,
	peak: (range: string, peak: string, metres: number) =>
		`The highest peak of ${range} is ${peak}, ${metres.toLocaleString("en")} m.`,
	borders: (year: number) => `Borders of ${year}`,
	in: (where: string) => `In ${where}`,
	capitalIs: (country: string) => `Capital of ${country}`,
}
