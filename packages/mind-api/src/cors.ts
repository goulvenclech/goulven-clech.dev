const MIND_ORIGINS = [
	"https://mind.goulven-clech.dev",
	// Dev and preview servers of packages/mind.
	"http://localhost:4324",
	"http://localhost:4325",
]

function isAllowedOrigin(origin: string | null): origin is string {
	return origin !== null && MIND_ORIGINS.includes(origin)
}

export function corsHeaders(request: Request): Record<string, string> {
	const origin = request.headers.get("origin")
	return isAllowedOrigin(origin)
		? { "Access-Control-Allow-Origin": origin, Vary: "Origin" }
		: { Vary: "Origin" }
}

export function preflight(request: Request, allowedMethods: string): Response {
	if (!isAllowedOrigin(request.headers.get("origin")))
		return new Response(null, { status: 204 })
	return new Response(null, {
		status: 204,
		headers: {
			"Access-Control-Allow-Methods": allowedMethods,
			"Access-Control-Allow-Headers": "authorization, content-type",
			"Access-Control-Max-Age": "86400",
		},
	})
}
