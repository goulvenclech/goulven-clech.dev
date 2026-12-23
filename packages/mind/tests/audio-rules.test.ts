import { spawnSync } from "node:child_process"
import { fileURLToPath } from "node:url"
import { expect, it } from "vitest"

// The spelling and timing rules are Python, like the recognisers they feed.
it("passes the Python tests of the screen's rules", () => {
	const folder = fileURLToPath(new URL("../scripts/audio", import.meta.url))
	const run = spawnSync(
		"python3",
		["-B", "-m", "unittest", "discover", "-s", folder, "-p", "test_*.py"],
		{ encoding: "utf8" },
	)
	expect(run.status, run.stderr).toBe(0)
	expect(run.stderr).toMatch(/Ran [1-9]\d* tests/)
})
