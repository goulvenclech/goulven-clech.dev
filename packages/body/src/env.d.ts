// The types generated in .cloudflare/ would replace the browser's, which the
// client is written against. Only the bindings are taken from the config.
declare module "cloudflare:workers" {
	type Config = import("cf/config").UnwrapConfig<
		typeof import("../cloudflare.config").default
	>
	export const env: import("cf/config").InferEnv<
		import("cf/config").UnwrapConfig<Config["worker"]>
	>
}
