import { EnvHttpProxyAgent, getGlobalDispatcher, setGlobalDispatcher } from "undici";

const LOOPBACK_NO_PROXY_HOSTS = ["localhost", "127.0.0.1", "::1", "[::1]"];

function resolveEnvValue(env: NodeJS.ProcessEnv, lowercase: string, uppercase: string): string | undefined {
	const value = env[lowercase] ?? env[uppercase];
	return value?.trim() || undefined;
}

function mergeNoProxyValues(env: NodeJS.ProcessEnv): string {
	const entries = [...(env.no_proxy ?? "").split(/[\s,]+/), ...(env.NO_PROXY ?? "").split(/[\s,]+/)];
	const merged: string[] = [];
	const seen = new Set<string>();
	for (const entry of [...entries, ...LOOPBACK_NO_PROXY_HOSTS]) {
		const value = entry.trim();
		const key = value.toLowerCase();
		if (value && !seen.has(key)) {
			seen.add(key);
			merged.push(value);
		}
	}
	return merged.join(",");
}

/**
 * Make Node's fetch honor standard proxy environment variables for provider
 * requests. Keep local Kanban runtime traffic direct even when NO_PROXY is
 * unset, and preserve exclusions supplied in either casing.
 */
export function configureHttpProxyFromEnv(env: NodeJS.ProcessEnv = process.env): (() => Promise<void>) | undefined {
	const httpProxy = resolveEnvValue(env, "http_proxy", "HTTP_PROXY");
	const httpsProxy = resolveEnvValue(env, "https_proxy", "HTTPS_PROXY");
	if (!httpProxy && !httpsProxy) {
		return undefined;
	}

	const previousDispatcher = getGlobalDispatcher();
	const dispatcher = new EnvHttpProxyAgent({
		httpProxy: httpProxy ?? "",
		httpsProxy: httpsProxy ?? "",
		noProxy: mergeNoProxyValues(env),
	});
	setGlobalDispatcher(dispatcher);
	return async () => {
		setGlobalDispatcher(previousDispatcher);
		await dispatcher.close();
	};
}
