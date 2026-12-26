import about from "../../data/geography/about.json"
import attested from "../../data/geography/attested.json"
import countries from "../../data/geography/countries.json"
import flags from "../../data/geography/flags.attested.json"
import former from "../../data/geography/former.json"
import lookalikes from "../../data/geography/lookalikes.json"
import places from "../../data/geography/places.json"
import type { AtlasSources } from "./compile"

/** For the build and the tests: none of it reaches the browser as it is. */
export const atlasSources: AtlasSources = {
	countries,
	places,
	former: former.countries,
	flags,
	lookalikes,
	about,
	attested,
}
