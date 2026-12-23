import { execFileSync } from "node:child_process"
import { mkdirSync } from "node:fs"
import { homedir } from "node:os"

/** The environment, the voice, and the models (about 10 GB) live here. */
export const CACHE = `${homedir()}/.cache/mind-tools/audio`

/** Run a script of this folder in its locked environment. */
export function runPython(
	script: string,
	args: readonly string[],
	input = "",
): void {
	mkdirSync(CACHE, { recursive: true })
	const folder = import.meta.dirname
	execFileSync(
		"uv",
		[
			"run",
			"--locked",
			"--project",
			folder,
			"python",
			`${folder}/${script}`,
			...args,
		],
		{
			input,
			stdio: ["pipe", "inherit", "inherit"],
			env: {
				...process.env,
				UV_PROJECT_ENVIRONMENT: `${CACHE}/venv`,
				HF_HOME: `${CACHE}/hf`,
				PYTHONDONTWRITEBYTECODE: "1",
			},
		},
	)
}
