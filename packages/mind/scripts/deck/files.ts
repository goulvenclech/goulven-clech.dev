import { readdirSync, readFileSync, writeFileSync } from "node:fs"
import { parseDeckSources } from "../../src/deck/compile.ts"
import type { DeckSources } from "../../src/deck/schema.ts"

const DATA = new URL("../../data/fi/", import.meta.url)

export const readData = <T>(name: string): T =>
	JSON.parse(readFileSync(new URL(name, DATA), "utf8")) as T

/** One entry per line, so that a diff shows which ones changed. */
export function writeData(
	name: string,
	sections: Record<string, Record<string, unknown>>,
): void {
	const body = Object.entries(sections).map(([section, entries]) => {
		const lines = Object.entries(entries).map(
			([key, value]) => `\t\t${JSON.stringify(key)}: ${JSON.stringify(value)}`,
		)
		return `\t${JSON.stringify(section)}: {\n${lines.join(",\n")}\n\t}`
	})
	writeFileSync(new URL(name, DATA), `{\n${body.join(",\n")}\n}\n`)
}

/** The whole deck, or one file of notes on its own while it is written. */
export function readDeck(onlyFile?: string): DeckSources {
	const deck = {
		...readData<object>("deck.json"),
		map: readData("map.json"),
		pictures: readData<{ note: string }[]>("pictures.generated.json"),
	}
	if (onlyFile) {
		const notes = JSON.parse(readFileSync(onlyFile, "utf8")) as { id: string }[]
		const order = notes.map((note) => note.id)
		const pictures = deck.pictures.filter(({ note }) => order.includes(note))
		return parseDeckSources({
			...deck,
			notes,
			order,
			pictures,
			patterns: [],
			nouns: [],
		})
	}
	return parseDeckSources({
		...deck,
		notes: readdirSync(new URL("notes/", DATA))
			.filter((name) => name.endsWith(".json"))
			.flatMap((name) => readData<unknown[]>(`notes/${name}`)),
		order: readData("order.json"),
		patterns: readData("patterns.json"),
		nouns: readData("nouns.json"),
	})
}
