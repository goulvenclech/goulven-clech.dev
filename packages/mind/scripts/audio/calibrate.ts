/**
 * Measures the screen on the hard cases of `pilot.json` and rewrites
 * `pilot.tsv`, the evidence behind its thresholds. Rerun it after any change
 * to the voice, the recognisers, or a threshold. The clips stay in the cache.
 *
 *     node scripts/audio/calibrate.ts
 */

import { CACHE, runPython } from "./python.ts"

runPython("calibrate.py", [
	`${CACHE}/pilot`,
	`${import.meta.dirname}/pilot.tsv`,
])
