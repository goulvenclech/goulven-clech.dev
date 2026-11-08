// @ts-ignore - Please EleventyFetch type your shit 🙏
import EleventyFetch from "@11ty/eleventy-fetch"

/** Only the fields we read. Docs → https://docs.github.com/en/rest/users/users#get-a-user */
export interface GithubUser {
	name: string | null
	avatar_url: string
	html_url: string
}

/**
 * The data is public: the token only lifts the rate limit from 60 to 5,000
 * requests an hour, so a permissionless one is enough. Without a token the
 * request is anonymous, since GitHub rejects `Bearer undefined`.
 */
export async function fetchGithubUser(
	userId: string,
	token: string | undefined,
): Promise<GithubUser> {
	const headers: Record<string, string> = {}
	if (token) headers.Authorization = `Bearer ${token}`
	return EleventyFetch(`https://api.github.com/user/${userId}`, {
		duration: "1d",
		type: "json",
		// EleventyFetch forwards only `fetchOptions` to fetch(); top-level headers are dropped.
		fetchOptions: { headers },
	})
}
