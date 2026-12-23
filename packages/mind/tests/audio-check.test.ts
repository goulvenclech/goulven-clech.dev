import { describe, expect, it } from "vitest"
import { coverageProblems, screenProblems } from "../scripts/audio/audit"
import { clipFile } from "../scripts/audio/clip"
import {
	RECIPE,
	overridesSchema,
	type ClipRecord,
	type Overrides,
} from "../scripts/audio/records"
import { REFUSED, VOICE, readRecords } from "../scripts/audio/store"
import overridesJson from "../scripts/audio/overrides.fi.json"
import { readDeck } from "../scripts/deck/files"
import manifestJson from "../data/fi/audio.generated.json"
import {
	audioManifestSchema,
	type AudioManifest,
} from "$src/deck/audioManifest"
import { clipTexts } from "$src/deck/compile"
import { record } from "./audio-records"

const refusal = (text: string, over: Partial<ClipRecord> = {}) =>
	record(text, { passed: false, ...over })
const byText = (...records: ClipRecord[]) =>
	new Map(records.map((one) => [one.text, one]))
const manifest = (...texts: string[]): AudioManifest => ({
	voice: VOICE,
	clips: Object.fromEntries(texts.map((text) => [text, clipFile(VOICE, text)])),
})

describe("coverageProblems", () => {
	const texts = {
		entries: ["kaupunki"],
		sentences: ["Helsinki on suuri kaupunki.", "Bussi tulee pian."],
	}
	const complete = manifest("kaupunki", "Helsinki on suuri kaupunki.")
	const refused = byText(refusal("Bussi tulee pian."))
	const problems = (
		over: {
			texts?: typeof texts
			manifest?: AudioManifest
			refused?: Map<string, ClipRecord>
			overrides?: Overrides
		} = {},
	) =>
		coverageProblems(
			VOICE,
			over.texts ?? texts,
			over.manifest ?? complete,
			over.refused ?? refused,
			over.overrides ?? {},
		)

	it("lets a sentence stay silent when its clip was refused", () => {
		expect(problems()).toEqual([])
	})

	it("reports a sentence edited since the last run, and its old clip", () => {
		const edited = {
			...texts,
			sentences: ["Helsinki on suuri kaupunki!", "Bussi tulee pian."],
		}
		expect(problems({ texts: edited })).toEqual([
			expect.stringContaining('"Helsinki on suuri kaupunki!" has no clip'),
			expect.stringContaining('"Helsinki on suuri kaupunki." has a clip but'),
		])
	})

	it("reports a refused entry, which the site cannot build without", () => {
		expect(
			problems({
				manifest: manifest("Helsinki on suuri kaupunki."),
				refused: byText(refusal("kaupunki"), refusal("Bussi tulee pian.")),
			}),
		).toEqual([expect.stringContaining('entry "kaupunki"')])
	})

	it.each<[string, Map<string, ClipRecord>, Overrides]>([
		[
			"another recipe made it",
			byText(refusal("Bussi tulee pian.", { recipe: RECIPE - 1 })),
			{},
		],
		[
			"a respelling is waiting to be tried",
			refused,
			{ "Bussi tulee pian.": { spoken: "Pussi tulee pian." } },
		],
		[
			"the clip has been accepted since",
			refused,
			{
				"Bussi tulee pian.": {
					accepted: { sha256: "0".repeat(64), reason: "loanword b" },
				},
			},
		],
	])("stops trusting a refusal when %s", (_case, refused, overrides) => {
		expect(problems({ refused, overrides })).toEqual([
			expect.stringContaining('"Bussi tulee pian." has no clip'),
		])
	})
})

describe("screenProblems", () => {
	const problems = (stored: ClipRecord, overrides: Overrides = {}) =>
		screenProblems(VOICE, manifest("bussi"), byText(stored), overrides)
	const accepted = { sha256: "0".repeat(64), reason: "loanword b" }

	it("trusts a clip that passed, or that an override still accepts", () => {
		expect(problems(record("bussi"))).toEqual([])
		expect(problems(refusal("bussi"), { bussi: { accepted } })).toEqual([])
	})

	it.each<[string, ClipRecord, Overrides]>([
		["has no record", record("pussi"), {}],
		["failed", refusal("bussi"), {}],
		["was made by another recipe", record("bussi", { recipe: RECIPE - 1 }), {}],
		["is now respelled", record("bussi"), { bussi: { spoken: "pussi" } }],
		["is no longer accepted", refusal("bussi", { accepted: "loanword b" }), {}],
	])("reports a clip that %s", (_case, stored, overrides) => {
		expect(problems(stored, overrides)).toEqual([
			expect.stringContaining('"bussi"'),
		])
	})
})

describe("the committed Finnish audio", () => {
	it("covers the deck, except the sentences the screen refused", () => {
		expect(
			coverageProblems(
				VOICE,
				clipTexts(readDeck().notes),
				audioManifestSchema.parse(manifestJson),
				readRecords(REFUSED),
				overridesSchema.parse(overridesJson),
			),
			"run pnpm audio:generate",
		).toEqual([])
	})
})
