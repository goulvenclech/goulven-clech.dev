import sharp from "sharp"
import { fetchWithBuildCache, type BuildFetchRequest } from "$src/buildFetch"

export interface RemoteImage {
	src: string
	width: number
	height: number
}

/**
 * `src` holds the image itself, as a data URI. Given the URL, Astro would
 * download it again: it forgets an expired image whose host sends no validator,
 * and an outage then fails the build.
 */
export function fetchImageWithBuildCache(
	request: BuildFetchRequest,
): Promise<RemoteImage> {
	return fetchWithBuildCache(request, async (response) => {
		const image = Buffer.from(await response.arrayBuffer())
		const metadata = await sharp(image).metadata()
		// autoOrient reports the dimensions as browsers will display them,
		// with EXIF rotation applied (width/height swapped for orientations 5-8).
		const { width, height } = metadata.autoOrient ?? metadata
		return {
			src: `data:image/${metadata.format};base64,${image.toString("base64")}`,
			width,
			height,
		}
	})
}
