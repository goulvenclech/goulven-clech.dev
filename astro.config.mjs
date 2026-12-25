import { defineConfig, envField, fontProviders } from "astro/config"
import mdx from "@astrojs/mdx"
import astroExpressiveCode, { ExpressiveCodeTheme } from "astro-expressive-code"
import fs from "node:fs"
import { fileURLToPath } from "node:url"
import tailwindcss from "@tailwindcss/vite"
import split from "./src/assets/fonts/split.json" with { type: "json" }

import netlify from "@astrojs/netlify"
import { cacheNetlify } from "@astrojs/netlify/cache"

// Astro Expressive Code - Used to style code blocks
/** @type {import('astro-expressive-code').AstroExpressiveCodeOptions} */
const darkThemeJsoncString = fs.readFileSync(
	new URL(`src/assets/code-dark-theme.jsonc`, import.meta.url),
	"utf-8",
)
const lightThemeJsoncString = fs.readFileSync(
	new URL(`src/assets/code-light-theme.jsonc`, import.meta.url),
	"utf-8",
)
const myDarkTheme = ExpressiveCodeTheme.fromJSONString(darkThemeJsoncString)
const myLightTheme = ExpressiveCodeTheme.fromJSONString(lightThemeJsoncString)

const astroExpressiveCodeOptions = {
	themes: [myDarkTheme, myLightTheme, "github-dark", "github-light"],
	useDarkModeMediaQuery: false,
	frames: {
		showCopyToClipboardButton: false,
	},
	styleOverrides: {
		frames: {
			frameBoxShadowCssValue: "0",
		},
		codeFontFamily: "var(--font-monaspace), ui-monospace, monospace",
		uiFontFamily: "var(--font-monaspace), ui-monospace, monospace",
		codeFontSize: "14px",
		borderRadius: "0",
	},
}

/**
 * Serves the fonts scripts/split-fonts.py splits in two files. The built-in local
 * provider can't name a file's subset, which `<Font preload>` filters on and the
 * fallback's metrics are read from.
 */
const splitFonts = {
	name: "split",
	resolveFont: ({ familyName, options }) => ({
		fonts: options.faces.flatMap(({ file, ...face }) =>
			// `latin` last: the other way round, WebKit takes the face for one still
			// loading until `rest` is fetched, and underlines cross the descenders.
			["rest", "latin"].map((subset) => ({
				...face,
				src: [
					{
						url: fileURLToPath(
							new URL(
								`src/assets/fonts/${file}.${subset}.woff2`,
								import.meta.url,
							),
						),
						format: "woff2",
					},
				],
				unicodeRange: split.unicodeRanges[familyName][subset],
				meta: { subset },
			})),
		),
	}),
}

// https://astro.build/config
export default defineConfig({
	site: "https://goulven-clech.dev",
	integrations: [astroExpressiveCode(astroExpressiveCodeOptions), mdx()],

	image: {
		service: {
			entrypoint: "./src/imageService.ts",
		},
		domains: [
			"maps.googleapis.com",
			"places.googleapis.com",
			"lh3.googleusercontent.com",
			"m.media-amazon.com",
		],
		remotePatterns: [
			// Per store, so /_image can't transcode any Shopify merchant's files.
			...[
				"/s/files/1/0220/1594/**",
				"/s/files/1/0760/0770/2809/**",
				"/s/files/1/0916/9970/8282/**",
				"/s/files/1/0550/9047/9283/**",
			].map((pathname) => ({
				protocol: "https",
				hostname: "cdn.shopify.com",
				pathname,
			})),
			{
				protocol: "https",
				hostname: "wiki.dominionstrategy.com",
				pathname: "/images/a/a4/Sauna~English~2022.jpg",
			},
		],
	},

	env: {
		schema: {
			WEBSITE_URL: envField.string({
				context: "client",
				access: "public",
				default: "http://localhost:4321/",
			}),
			MAPS_TOKEN: envField.string({ context: "server", access: "secret" }),
			TURSO_TOKEN: envField.string({ context: "server", access: "secret" }),
			TURSO_URL: envField.string({ context: "server", access: "public" }),
			CATALOGUE_PASSWORD: envField.string({
				context: "server",
				access: "secret",
			}),
			BODY_SYNC_SECRET: envField.string({
				context: "server",
				access: "secret",
			}),
			IGDB_ID: envField.string({ context: "server", access: "secret" }),
			IGDB_SECRET: envField.string({ context: "server", access: "secret" }),
			BGG_TOKEN: envField.string({
				context: "server",
				access: "secret",
				default: "",
			}),
			TMDB_TOKEN: envField.string({ context: "server", access: "secret" }),
			TMDB_KEY: envField.string({ context: "server", access: "secret" }),
			SPOTIFY_ID: envField.string({ context: "server", access: "secret" }),
			SPOTIFY_SECRET: envField.string({ context: "server", access: "secret" }),
		},
	},

	vite: {
		plugins: [tailwindcss()],
		resolve: {
			alias: {
				$assets: new URL("./src/assets", import.meta.url).pathname,
			},
		},
	},

	adapter: netlify({
		imageCDN: false, // Conflict with our image service
	}),

	cache: { provider: cacheNetlify() },

	// "true" preserves whitespace between inline elements; the "jsx" default
	// strips it, breaking spacing around our inline typography.
	compressHTML: true,

	fonts: [
		{
			provider: splitFonts,
			name: "EB Garamond",
			cssVariable: "--font-eb-garamond",
			fallbacks: ["serif"],
			weights: ["400 800"],
			styles: ["normal", "italic"],
			options: {
				faces: [
					{
						file: "EB_Garamond/EBGaramond-VariableFont_wght",
						weight: "400 800",
						style: "normal",
					},
					{
						file: "EB_Garamond/EBGaramond-Italic-VariableFont_wght",
						weight: "400 800",
						style: "italic",
					},
				],
			},
		},
		{
			provider: splitFonts,
			name: "Monaspace Neon",
			cssVariable: "--font-monaspace",
			fallbacks: ["monospace"],
			weights: ["200 800"],
			styles: ["normal", "italic"],
			options: {
				faces: [
					{
						file: "Monaspace Neon/Monaspace Neon Var",
						weight: "200 800",
						style: "normal",
					},
					{
						file: "Monaspace Radon/Monaspace Radon Var",
						weight: "200 800",
						style: "italic",
					},
				],
			},
		},
		{
			provider: fontProviders.local(),
			name: "Abby",
			cssVariable: "--font-abby",
			fallbacks: ["cursive"],
			options: {
				variants: [
					{
						weight: 400,
						style: "normal",
						src: ["./src/assets/fonts/Abby/AbbyYOFF.woff2"],
					},
				],
			},
		},
	],
})
