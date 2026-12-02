import { describe, expect, it } from "vitest";

import {
	DEFAULT_SHUTDOWN_TIMEOUT_MS,
	MAX_SHUTDOWN_TIMEOUT_MS,
	MIN_SHUTDOWN_TIMEOUT_MS,
	parseShutdownTimeoutMs,
	resolveShutdownTimeoutMs,
	SHUTDOWN_TIMEOUT_ENV,
} from "../../src/core/shutdown-timeout";

describe("parseShutdownTimeoutMs", () => {
	it("accepts integer millisecond values inside the supported range", () => {
		expect(parseShutdownTimeoutMs("45000", "--shutdown-timeout")).toBe(45_000);
		expect(parseShutdownTimeoutMs(`  ${MIN_SHUTDOWN_TIMEOUT_MS}  `, SHUTDOWN_TIMEOUT_ENV)).toBe(
			MIN_SHUTDOWN_TIMEOUT_MS,
		);
		expect(parseShutdownTimeoutMs(String(MAX_SHUTDOWN_TIMEOUT_MS), SHUTDOWN_TIMEOUT_ENV)).toBe(
			MAX_SHUTDOWN_TIMEOUT_MS,
		);
	});

	it("rejects non-numeric and out-of-range values with the source label", () => {
		for (const rawValue of ["two minutes", "120000ms", "0", "-1", String(MAX_SHUTDOWN_TIMEOUT_MS + 1)]) {
			expect(() => parseShutdownTimeoutMs(rawValue, SHUTDOWN_TIMEOUT_ENV)).toThrow(
				new RegExp(`^Invalid ${SHUTDOWN_TIMEOUT_ENV} value`),
			);
		}
	});

	it("rejects blank values as missing", () => {
		for (const rawValue of ["", "   "]) {
			expect(() => parseShutdownTimeoutMs(rawValue, "--shutdown-timeout")).toThrow(/^Missing value for/);
		}
	});

	it("rejects values below the minimum", () => {
		expect(() => parseShutdownTimeoutMs(String(MIN_SHUTDOWN_TIMEOUT_MS - 1), "--shutdown-timeout")).toThrow(
			/Invalid --shutdown-timeout value/,
		);
	});
});

describe("resolveShutdownTimeoutMs", () => {
	it("falls back to the default budget when nothing is configured", () => {
		expect(resolveShutdownTimeoutMs({ env: {} })).toBe(DEFAULT_SHUTDOWN_TIMEOUT_MS);
	});

	it("reads KANBAN_SHUTDOWN_TIMEOUT_MS from the environment", () => {
		expect(resolveShutdownTimeoutMs({ env: { [SHUTDOWN_TIMEOUT_ENV]: "90000" } })).toBe(90_000);
	});

	it("prefers the CLI flag over the environment", () => {
		expect(resolveShutdownTimeoutMs({ flagMs: 30_000, env: { [SHUTDOWN_TIMEOUT_ENV]: "90000" } })).toBe(30_000);
	});

	it("ignores a blank environment value", () => {
		expect(resolveShutdownTimeoutMs({ env: { [SHUTDOWN_TIMEOUT_ENV]: "   " } })).toBe(DEFAULT_SHUTDOWN_TIMEOUT_MS);
	});

	it("reports a malformed environment value instead of silently using the default", () => {
		expect(() => resolveShutdownTimeoutMs({ env: { [SHUTDOWN_TIMEOUT_ENV]: "a while" } })).toThrow(
			new RegExp(SHUTDOWN_TIMEOUT_ENV),
		);
	});

	it("rejects a flag value outside the supported range", () => {
		expect(() => resolveShutdownTimeoutMs({ flagMs: 0, env: {} })).toThrow(/--shutdown-timeout/);
	});
});
