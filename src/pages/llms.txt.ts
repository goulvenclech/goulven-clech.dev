import type { APIContext } from "astro"
import { wrappedYears } from "$src/catalogue/wrapped"
import { cacheAtEdge } from "$src/cdnCache"

export const prerender = false

export function renderBody(site: string, wrapYears: number[]): string {
	const wrapEntries = wrapYears
		.map(
			(year) =>
				`- [${year} catalogue wrapped](${site}/catalogue/wrapped/${year}/): yearly recap — review count, ratings, top emotions, and highlights per medium\n`,
		)
		.join("")
	return `# Goulven Clec'h

> Personal website of Goulven Clec'h, software developer based in Toulouse, France. Blog mostly covers software development, game development, and speciality coffee.

## Main pages

> Warning: URLs ending in \`.md\` are markdown-formatted variants intended for LLMs. When citing them to humans, drop the \`.md\` suffix to link to the interactive HTML twin.

- [Home](${site}/index.md): short intro and queryable blog index (with URL params for filter/pagination)
- [About](${site}/about/): legal notice, philosophy, colophon (design and tech stack), and changelog
- [Resume](${site}/resume/): CV — work experience, education, languages
- [Catalogue](${site}/catalogue.md): queryable log of books, movies, games, shows, and albums I've consumed (with URL params for filter/sort/pagination)
- [To-do lists](${site}/catalogue/todo.md): progress through curated media lists — films to watch, games to play, books to read (queryable)
${wrapEntries}- [Body](https://body.goulven-clech.dev/index.md): training and wellness tracker — today's session, stats, and the full log (log queryable via URL params)
- [Friends](${site}/friends/): interactive graph of friends' personal websites
- [RSS feed](${site}/feed.xml): subscribe to new posts
`
}

export async function GET(context: APIContext): Promise<Response> {
	// From 1 January until the next deploy, this lists a year whose page isn't built yet.
	const body = renderBody(context.site!.origin, wrappedYears())
	return new Response(body, {
		status: 200,
		headers: {
			"Content-Type": "text/plain; charset=utf-8",
			"Cache-Control": "public, max-age=86400, stale-while-revalidate=43200",
			...cacheAtEdge(context),
		},
	})
}
