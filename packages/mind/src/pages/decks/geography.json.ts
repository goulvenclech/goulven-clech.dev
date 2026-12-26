import type { APIRoute } from "astro"
import { compileAtlas } from "$src/geography/compile"
import { atlasSources } from "$src/geography/sources"

/** Written once, by the build. */
export const GET: APIRoute = () =>
	Response.json(compileAtlas("geography", atlasSources))
