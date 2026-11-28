import type { Config, Context } from "@netlify/edge-functions"

/**
 * No-op handler that only carries the rate limit. The shared CATALOGUE_PASSWORD
 * is typed a handful of times at most, so the paging budget in rate-limit.ts
 * would be a brute-force budget here.
 */
export default (_request: Request, context: Context) => context.next()

export const config: Config = {
	path: ["/api/body/auth", "/api/catalogue/reviews"],
	method: "POST",
	rateLimit: {
		windowLimit: 10,
		windowSize: 60,
		aggregateBy: ["ip", "domain"],
	},
}
