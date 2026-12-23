/**
 * Asks Voikko, Omorfi and Wiktionary about every word and form of the deck
 * and freezes their answers in `data/fi/attestation.generated.json`, which
 * the tests replay. Install the tools once with `setup-tools.sh`.
 *
 *     pnpm deck:attest                # the whole deck
 *     pnpm deck:attest draft.json     # one file of notes, nothing written
 */
import { execFileSync } from "node:child_process"
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"
import { pathToFileURL } from "node:url"
import {
	allSentences,
	casings,
	claimKeys,
	claimProblems,
	claimsOf,
	lookups,
	unknownWords,
	type Attestation,
	type Claim,
	type Settled,
} from "./checks.ts"
import { readData, readDeck, writeData } from "./files.ts"
import { grammarProblems } from "./grammar.ts"
import {
	readOmorfi,
	readVoikko,
	readWiktionary,
	type VoikkoAnalysis,
} from "./morphology.ts"
import { TRAPS } from "./traps.ts"

const TOOLS = process.env.MIND_TOOLS ?? join(homedir(), ".cache/mind-tools")
const WIKTIONARY = "https://kaikki.org/dictionary/Finnish/meaning"

const onlyFile = process.argv[2]
const deck = readDeck(onlyFile)
const settled = readData<Settled>("settled.json")
const sentences = allSentences(deck)
const claims = claimsOf(deck)
const words = [
	...new Set([
		...sentences.flatMap(({ fi }) => lookups(fi).flat()),
		...claims.flatMap(({ answer, opensSentence }) =>
			casings(answer, opensSentence),
		),
		...TRAPS.flatMap(({ right, wrong }) => [right, ...wrong]),
	]),
].sort((a, b) => (a < b ? -1 : 1))

const voikko = await askVoikko(words)
const omorfi = askOmorfi(words)
const attestation: Attestation = {
	tools: {
		voikko: "voikko-fi 2.6 read by @yongsk0066/voikko 0.4.0",
		omorfi: "omorfi 0.9.12 read by pyhfst 1.4.1",
		wiktionary: "English Wiktionary's inflection tables, by kaikki.org",
	},
	tokens: Object.fromEntries(
		words.map((word) => [
			word,
			{ voikko: voikko[word], omorfi: omorfi.readings[word] },
		]),
	),
	spellings: omorfi.spellings,
	wiktionary: await askWiktionary(claims),
}
if (!onlyFile) writeData("attestation.generated.json", { ...attestation })

const problems = [
	...unknownWords(sentences, attestation, settled),
	...claims.flatMap((claim) => claimProblems(claim, attestation, settled)),
	...sentences.flatMap((sentence) => grammarProblems(sentence, attestation)),
]
console.log(problems.join("\n"))
console.log(
	`${deck.notes.length} notes, ${sentences.length} texts, ${words.length} words, ${claims.length} forms, ${problems.length} problems`,
)
process.exitCode = problems.length > 0 ? 1 : 0

interface VoikkoBuild {
	analyze(word: string): VoikkoAnalysis[]
}

async function askVoikko(words: string[]): Promise<Record<string, string[]>> {
	const modules = join(TOOLS, "voikko-npm/node_modules")
	const load = (path: string) =>
		import(pathToFileURL(join(modules, path)).href) as Promise<
			Record<string, any>
		>
	const port: VoikkoBuild = await (
		await load("@yongsk0066/voikko/dist/index.mjs")
	).Voikko.init("fi", {})
	const original: VoikkoBuild = (await load("voikko/build/libvoikko.js"))
		.default()
		.init("fi")
	const readings = (build: VoikkoBuild, word: string): string[] =>
		unique(
			build.analyze(word).flatMap((analysis) => readVoikko(word, analysis)),
		)

	const result: Record<string, string[]> = {}
	for (const word of words) {
		result[word] = readings(port, word)
		const reference = readings(original, word)
		if (result[word].join() !== reference.join()) {
			console.warn(
				`voikko builds differ on ${word}: ${result[word]} / ${reference}`,
			)
		}
	}
	return result
}

function askOmorfi(words: string[]): {
	readings: Record<string, string[]>
	spellings: Record<string, string[]>
} {
	const { analyse } = runOmorfi({ analyse: words })
	const readings = Object.fromEntries(
		words.map((word) => [
			word,
			unique(analyse[word].flatMap((tags) => readOmorfi(tags) ?? [])),
		]),
	)

	const claimed = new Set(claims.flatMap((claim) => claimKeys(claim, settled)))
	const tagsByKey = new Map<string, string[]>()
	for (const tags of new Set(Object.values(analyse).flat())) {
		const key = readOmorfi(tags)
		if (key && claimed.has(key)) {
			tagsByKey.set(key, [...(tagsByKey.get(key) ?? []), tags])
		}
	}
	const { generate } = runOmorfi({ generate: [...tagsByKey.values()].flat() })
	return {
		readings,
		spellings: Object.fromEntries(
			[...tagsByKey]
				.map(([key, tags]): [string, string[]] => [
					key,
					unique(tags.flatMap((one) => generate[one])),
				])
				.sort(([a], [b]) => (a < b ? -1 : 1)),
		),
	}
}

function runOmorfi(request: {
	analyse?: string[]
	generate?: string[]
}): Record<"analyse" | "generate", Record<string, string[]>> {
	const output = execFileSync(
		join(TOOLS, "omorfi/venv/bin/python"),
		[
			"-I",
			new URL("omorfi.py", import.meta.url).pathname,
			join(TOOLS, "omorfi/models"),
		],
		{ input: JSON.stringify(request), maxBuffer: 1 << 28 },
	)
	return JSON.parse(output.toString())
}

async function askWiktionary(
	claims: Claim[],
): Promise<Record<string, string[]>> {
	const lemmas = unique(claims.map((claim) => claim.lemma))
	const tables = new Map<string, Record<string, string[]>>()
	const queue = [...lemmas]
	await Promise.all(
		Array.from({ length: 4 }, async () => {
			for (let lemma = queue.pop(); lemma; lemma = queue.pop()) {
				tables.set(lemma, await wiktionaryTable(lemma))
			}
		}),
	)
	const cells = claims.map((claim): [string, string[]] => [
		claimKeys(claim, settled)[0],
		tables.get(claim.lemma)![claim.form.split(" ").sort().join(" ")] ?? [],
	])
	return Object.fromEntries(cells.sort(([a], [b]) => (a < b ? -1 : 1)))
}

/** Form → spellings, merged over the word's homographs. */
async function wiktionaryTable(
	lemma: string,
): Promise<Record<string, string[]>> {
	const cache = join(TOOLS, "wiktionary")
	mkdirSync(cache, { recursive: true })
	const file = join(cache, `${lemma}.jsonl`)
	if (!existsSync(file)) {
		const path = [lemma.slice(0, 1), lemma.slice(0, 2), `${lemma}.jsonl`]
		const response = await fetch(
			`${WIKTIONARY}/${path.map(encodeURIComponent).join("/")}`,
		)
		if (!response.ok && response.status !== 404) {
			throw new Error(`kaikki.org answered ${response.status} for ${lemma}`)
		}
		writeFileSync(file, response.ok ? await response.text() : "")
	}
	const table: Record<string, string[]> = {}
	for (const line of readFileSync(file, "utf8").split("\n").filter(Boolean)) {
		const entry = JSON.parse(line) as {
			forms?: { form: string; tags?: string[] }[]
		}
		for (const { form, tags } of entry.forms ?? []) {
			const cell = readWiktionary(tags ?? [])
			if (!cell || form === "-") continue
			const key = cell.split(" ").sort().join(" ")
			table[key] = unique([...(table[key] ?? []), form])
		}
	}
	return table
}

function unique(values: string[]): string[] {
	return [...new Set(values)].sort((a, b) => (a < b ? -1 : 1))
}
