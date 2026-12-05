import { once } from "node:events";
import * as http from "node:http";
import { connect } from "node:net";
import { EnvHttpProxyAgent, getGlobalDispatcher, setGlobalDispatcher } from "undici";
import { afterEach, describe, expect, it } from "vitest";
import { configureHttpProxyFromEnv } from "../../../src/core/env-http-proxy";

const PROXY_ENV_KEYS = ["http_proxy", "HTTP_PROXY", "https_proxy", "HTTPS_PROXY", "no_proxy", "NO_PROXY"] as const;
const originalEnv = Object.fromEntries(PROXY_ENV_KEYS.map((key) => [key, process.env[key]]));
const originalDispatcher = getGlobalDispatcher();
let restoreProxy: (() => Promise<void>) | undefined;
let servers: http.Server[] = [];

function clearProxyEnv(): void {
	for (const key of PROXY_ENV_KEYS) {
		delete process.env[key];
	}
}

async function listen(server: http.Server): Promise<number> {
	servers.push(server);
	server.listen(0, "127.0.0.1");
	await once(server, "listening");
	const address = server.address();
	if (!address || typeof address === "string") {
		throw new Error("Expected an internet socket address.");
	}
	return address.port;
}

afterEach(async () => {
	if (restoreProxy) {
		await restoreProxy();
		restoreProxy = undefined;
	} else {
		setGlobalDispatcher(originalDispatcher);
	}
	for (const key of PROXY_ENV_KEYS) {
		const value = originalEnv[key];
		if (value === undefined) {
			delete process.env[key];
		} else {
			process.env[key] = value;
		}
	}
	await Promise.all(servers.map((server) => new Promise<void>((resolve) => server.close(() => resolve()))));
	servers = [];
});

describe.sequential("configureHttpProxyFromEnv", () => {
	it("leaves the default dispatcher alone when proxy variables are absent", () => {
		clearProxyEnv();
		const before = getGlobalDispatcher();

		expect(configureHttpProxyFromEnv()).toBeUndefined();
		expect(getGlobalDispatcher()).toBe(before);
	});

	it("routes external fetches through a lowercase proxy and bypasses loopback", async () => {
		clearProxyEnv();
		let proxiedHost: string | undefined;
		let originRequests = 0;
		const originServer = http.createServer((_request, response) => {
			originRequests += 1;
			response.end("local runtime");
		});
		const originPort = await listen(originServer);
		const proxyServer = http.createServer();
		proxyServer.on("connect", (request, clientSocket, head) => {
			proxiedHost = request.url;
			const upstream = connect(originPort, "127.0.0.1", () => {
				clientSocket.write("HTTP/1.1 200 Connection Established\r\n\r\n");
				if (head.length > 0) {
					upstream.write(head);
				}
				clientSocket.pipe(upstream).pipe(clientSocket);
			});
		});
		const proxyPort = await listen(proxyServer);
		process.env.http_proxy = `http://127.0.0.1:${proxyPort}`;
		restoreProxy = configureHttpProxyFromEnv();
		expect(restoreProxy).toBeTypeOf("function");
		expect(getGlobalDispatcher()).toBeInstanceOf(EnvHttpProxyAgent);

		const proxiedResponse = await fetch("http://provider.example/v1/models");
		expect(await proxiedResponse.text()).toBe("local runtime");
		expect(proxiedHost).toBe("provider.example:80");
		expect(originRequests).toBe(1);

		const originResponse = await fetch(`http://127.0.0.1:${originPort}/health`);
		expect(await originResponse.text()).toBe("local runtime");
		expect(originRequests).toBe(2);
	});

	it("keeps exclusions from both NO_PROXY casings", () => {
		clearProxyEnv();
		process.env.HTTPS_PROXY = "http://proxy.example:8080";
		process.env.NO_PROXY = ".corp.example.com";
		process.env.no_proxy = "internal.example.com";

		restoreProxy = configureHttpProxyFromEnv();
		expect(restoreProxy).toBeTypeOf("function");
	});
});
