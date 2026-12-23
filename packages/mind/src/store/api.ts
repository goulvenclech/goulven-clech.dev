const DEV_API = "http://localhost:8787"

/** Entries per page, both ways: the Worker refuses bigger batches. */
export const LOG_PAGE = 500

/**
 * Called when a request is made, not on import, so a page still renders and
 * the static build still passes without the variable. A deployed site that
 * lacks it fails loudly instead of calling the visitor's own machine.
 */
export function apiBase(): string {
	const configured: string | undefined = import.meta.env.PUBLIC_MIND_API_URL
	if (configured) return configured.replace(/\/+$/, "")
	if (import.meta.env.DEV) return DEV_API
	throw new Error("PUBLIC_MIND_API_URL was not set when the site was built")
}
