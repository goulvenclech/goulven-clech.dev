import type { AudioManifest } from "../../src/deck/audioManifest.ts"
import type { clipTexts } from "../../src/deck/compile.ts"
import {
	currentRecord,
	isUsable,
	standingRefusal,
	type ClipRecord,
	type Overrides,
} from "./records.ts"

type Records = ReadonlyMap<string, ClipRecord>
type DeckTexts = ReturnType<typeof clipTexts>

/** Deck texts without a clip. */
export const silentTexts = (
	{ entries, sentences }: DeckTexts,
	{ clips }: AudioManifest,
): string[] =>
	[...new Set([...entries, ...sentences])].filter(
		(text) => !Object.hasOwn(clips, text),
	)

/**
 * Where the manifest and the deck disagree. A sentence may be silent, but only
 * if the screen refused it as it would be spoken today: any other silence is
 * a forgotten `audio:generate`.
 */
export function coverageProblems(
	voice: string,
	texts: DeckTexts,
	manifest: AudioManifest,
	refused: Records,
	overrides: Overrides,
): string[] {
	const entries = new Set(texts.entries)
	const asked = new Set([...texts.entries, ...texts.sentences])
	return [
		...silentTexts(texts, manifest).flatMap((text) => {
			if (!standingRefusal(voice, text, overrides, refused.get(text)))
				return [`"${text}" has no clip, and no refusal that still holds`]
			return entries.has(text) ? [`entry "${text}" was refused a clip`] : []
		}),
		...Object.keys(manifest.clips)
			.filter((text) => !asked.has(text))
			.map((text) => `"${text}" has a clip but is not in the deck`),
	]
}

/** Clips that did not pass the screen under today's recipe and overrides. */
export const screenProblems = (
	voice: string,
	{ clips }: AudioManifest,
	records: Records,
	overrides: Overrides,
): string[] =>
	Object.entries(clips).flatMap(([text, file]) => {
		const record = currentRecord(voice, text, overrides, records.get(text))
		return record?.file === file && isUsable(record)
			? []
			: [`"${text}": ${file} has no passing screen that still holds`]
	})
