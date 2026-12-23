import { describe, expect, it } from "vitest"
import { clipFile } from "../scripts/audio/clip"
import {
	RECIPE,
	currentRecord,
	formatRecords,
	manifestOf,
	overridesSchema,
	parseRecords,
	type ClipRecord,
} from "../scripts/audio/records"
import overrides from "../scripts/audio/overrides.fi.json"
import manifestJson from "../data/fi/audio.generated.json"
import { audioManifestSchema } from "$src/deck/audioManifest"

const VOICE = "fi_FI-harri-medium"

const record = (text: string, over: Partial<ClipRecord> = {}): ClipRecord => ({
	file: clipFile(VOICE, text),
	text,
	spoken: text,
	sha256: "0".repeat(64),
	attempt: 0,
	ms: 800,
	misread: [],
	mistimed: [],
	margin: 12.5,
	neighbour: "",
	ctc: text,
	whisper: text,
	referee: "",
	agreement: 2,
	passed: true,
	recipe: RECIPE,
	...over,
})

describe("clipFile", () => {
	it("never changes for a voice and a text, or every clip would be orphaned", () => {
		expect(clipFile(VOICE, "tuuli")).toBe("1622274652f29598.m4a")
		expect(clipFile(VOICE, "Hyvää yötä!")).toBe("0549b28a04e70379.m4a")
	})

	it("tells apart texts that differ by a length, a case or a voice", () => {
		const names = [
			clipFile(VOICE, "tuli"),
			clipFile(VOICE, "tuuli"),
			clipFile(VOICE, "Tuli"),
			clipFile("another-voice", "tuli"),
		]
		expect(new Set(names).size).toBe(names.length)
	})
})

describe("manifestOf", () => {
	it("lists clips that passed and clips accepted by hand, in a stable order", () => {
		const manifest = manifestOf(VOICE, [
			record("tuuli"),
			record("bussi", { passed: false, accepted: "heard as pussi" }),
			record("valo", { passed: false }),
			record("kala"),
		])
		expect(Object.keys(manifest.clips)).toEqual(["bussi", "kala", "tuuli"])
		expect(audioManifestSchema.parse(manifest)).toEqual(manifest)
	})
})

describe("currentRecord", () => {
	const refused = record("bussi", { passed: false })
	const accepted = { sha256: refused.sha256, reason: "loanword b" }

	it("keeps a clip that is still up to date", () => {
		const kept = record("tuuli")
		expect(currentRecord(VOICE, "tuuli", {}, kept)).toEqual(kept)
	})

	it.each([
		["was never rendered", undefined, {}],
		["was made by another recipe", record("WC", { recipe: RECIPE - 1 }), {}],
		["is now respelled", record("WC"), { WC: { spoken: "vee see" } }],
		["was made by another voice", record("WC", { file: "0" }), {}],
	])("asks for a new clip when it %s", (_case, stored, overrides) => {
		expect(currentRecord(VOICE, "WC", overrides, stored)).toBeNull()
	})

	it("accepts a refused clip only while an override names that very file", () => {
		const accept = (sha256: string) =>
			currentRecord(
				VOICE,
				"bussi",
				{ bussi: { accepted: { ...accepted, sha256 } } },
				refused,
			)?.accepted
		expect(accept(refused.sha256)).toBe("loanword b")
		expect(accept("f".repeat(64))).toBeUndefined()
	})

	it("forgets an acceptance the overrides withdrew", () => {
		const once = { ...refused, accepted: "loanword b" }
		expect(currentRecord(VOICE, "bussi", {}, once)?.accepted).toBeUndefined()
	})
})

describe("the screen records", () => {
	it("survive a round trip through the file, sorted by text", () => {
		const [b, a] = [record("tuuli"), record("Mitä kuuluu?")]
		expect(parseRecords(formatRecords([b, a]))).toEqual([a, b])
	})
})

describe("the committed Finnish data", () => {
	const manifest = audioManifestSchema.parse(manifestJson)

	it("names every clip after its own text", () => {
		for (const [text, file] of Object.entries(manifest.clips))
			expect(file, text).toBe(clipFile(manifest.voice, text))
	})

	it("has valid overrides", () => {
		expect(() => overridesSchema.parse(overrides)).not.toThrow()
	})
})
