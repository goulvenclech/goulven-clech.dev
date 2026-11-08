import { describe, it, expect, vi, beforeEach, type Mock } from "vitest"
// @ts-ignore - Please EleventyFetch type your shit 🙏
import EleventyFetch from "@11ty/eleventy-fetch"
import { fetchGithubUser } from "../src/githubUtils"

vi.mock("@11ty/eleventy-fetch", () => ({ default: vi.fn() }))
const eleventyFetchMock = EleventyFetch as unknown as Mock

const user = {
	name: "Octo Cat",
	avatar_url: "https://avatars.githubusercontent.com/u/583231",
	html_url: "https://github.com/octocat",
}

function sentRequest() {
	const [url, options] = eleventyFetchMock.mock.calls[0]
	return { url, headers: options.fetchOptions?.headers ?? {} }
}

beforeEach(() => {
	eleventyFetchMock.mockReset()
	eleventyFetchMock.mockResolvedValue(user)
})

describe("fetchGithubUser", () => {
	it("returns the user fetched from the GitHub API", async () => {
		const result = await fetchGithubUser("583231", "a-token")

		expect(result).toEqual(user)
		expect(sentRequest().url).toBe("https://api.github.com/user/583231")
	})

	it("authenticates the request when a token is given", async () => {
		await fetchGithubUser("583231", "a-token")

		expect(sentRequest().headers).toEqual({ Authorization: "Bearer a-token" })
	})

	it("sends no Authorization header without a token", async () => {
		await fetchGithubUser("583231", undefined)

		expect(sentRequest().headers).not.toHaveProperty("Authorization")
	})

	it("sends no Authorization header for an empty token", async () => {
		await fetchGithubUser("583231", "")

		expect(sentRequest().headers).not.toHaveProperty("Authorization")
	})
})
