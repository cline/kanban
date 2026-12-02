/*
Shutdown cleanup has to run a lot of work before the process can exit: stop PTY
sessions, persist interrupted cards, delete task worktrees, dispose the Cline
runtime, and close the HTTP/WebSocket servers. How long that takes depends on
the machine and on the repositories being managed, so the watchdog budget that
bounds it is configurable instead of a fixed constant.

Resolution order (first match wins):

1. `--shutdown-timeout <ms>` on the CLI
2. `KANBAN_SHUTDOWN_TIMEOUT_MS` in the environment
3. `DEFAULT_SHUTDOWN_TIMEOUT_MS`

The CLI path only matters for invocations that actually start the runtime, so an
invalid value never breaks task/hook subcommands that share this module graph.
*/
export const SHUTDOWN_TIMEOUT_ENV = "KANBAN_SHUTDOWN_TIMEOUT_MS";

export const DEFAULT_SHUTDOWN_TIMEOUT_MS = 120_000;
export const MIN_SHUTDOWN_TIMEOUT_MS = 1_000;
export const MAX_SHUTDOWN_TIMEOUT_MS = 600_000;

export function parseShutdownTimeoutMs(rawValue: string, sourceLabel: string): number {
	const normalizedValue = rawValue.trim();
	if (!normalizedValue) {
		throw new Error(
			`Missing value for ${sourceLabel}. Expected an integer from ${MIN_SHUTDOWN_TIMEOUT_MS} to ${MAX_SHUTDOWN_TIMEOUT_MS} (milliseconds).`,
		);
	}
	const parsedValue = Number(normalizedValue);
	if (
		!Number.isInteger(parsedValue) ||
		parsedValue < MIN_SHUTDOWN_TIMEOUT_MS ||
		parsedValue > MAX_SHUTDOWN_TIMEOUT_MS
	) {
		throw new Error(
			`Invalid ${sourceLabel} value "${rawValue}". Expected an integer from ${MIN_SHUTDOWN_TIMEOUT_MS} to ${MAX_SHUTDOWN_TIMEOUT_MS} (milliseconds).`,
		);
	}
	return parsedValue;
}

export interface ResolveShutdownTimeoutOptions {
	flagMs?: number | null;
	env?: NodeJS.ProcessEnv;
}

export function resolveShutdownTimeoutMs(options: ResolveShutdownTimeoutOptions = {}): number {
	if (typeof options.flagMs === "number") {
		return parseShutdownTimeoutMs(String(options.flagMs), "--shutdown-timeout");
	}
	const env = options.env ?? process.env;
	const rawEnvValue = env[SHUTDOWN_TIMEOUT_ENV]?.trim();
	if (!rawEnvValue) {
		return DEFAULT_SHUTDOWN_TIMEOUT_MS;
	}
	return parseShutdownTimeoutMs(rawEnvValue, SHUTDOWN_TIMEOUT_ENV);
}
