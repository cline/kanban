import { spawn } from "node:child_process";
import { access } from "node:fs/promises";
import { join } from "node:path";

import { terminateProcessForTimeout } from "../core/process-termination";

const DEFAULT_SETUP_TIMEOUT_MS = 10 * 60 * 1000;
const MAX_OUTPUT_CHARACTERS = 8000;

interface SetupCommandCandidate {
	command: string;
	lockfiles: string[];
}

/**
 * Ordered by specificity: a monorepo that has both a `pnpm-lock.yaml` and a
 * leftover `package-lock.json` should use pnpm.
 */
const SETUP_COMMAND_CANDIDATES: readonly SetupCommandCandidate[] = [
	{ command: "pnpm install --prefer-offline", lockfiles: ["pnpm-lock.yaml"] },
	{ command: "bun install", lockfiles: ["bun.lockb", "bun.lock"] },
	{ command: "yarn install --prefer-offline", lockfiles: ["yarn.lock"] },
	{ command: "npm ci", lockfiles: ["package-lock.json"] },
	{ command: "uv sync", lockfiles: ["uv.lock"] },
	{ command: "poetry install", lockfiles: ["poetry.lock"] },
	{ command: "cargo fetch", lockfiles: ["Cargo.toml"] },
	{ command: "go mod download", lockfiles: ["go.sum"] },
	{ command: "bundle install", lockfiles: ["Gemfile"] },
	{ command: "composer install", lockfiles: ["composer.lock"] },
];

export interface WorktreeSetupCommandSuggestion {
	command: string;
	lockfile: string;
}

export interface WorktreeSetupCommandResult {
	command: string;
	ok: boolean;
	exitCode: number | null;
	timedOut: boolean;
	durationMs: number;
	output: string;
}

export interface RunWorktreeSetupCommandOptions {
	command: string;
	cwd: string;
	timeoutMs?: number;
	env?: NodeJS.ProcessEnv;
}

async function pathExists(path: string): Promise<boolean> {
	try {
		await access(path);
		return true;
	} catch {
		return false;
	}
}

/**
 * Suggest the install command for a repository based on its lockfiles. Used in
 * warnings and settings so users can adopt a worktree setup command in one
 * click instead of remembering per-ecosystem commands.
 */
export async function detectWorktreeSetupCommand(repoPath: string): Promise<WorktreeSetupCommandSuggestion | null> {
	for (const candidate of SETUP_COMMAND_CANDIDATES) {
		for (const lockfile of candidate.lockfiles) {
			if (await pathExists(join(repoPath, lockfile))) {
				return { command: candidate.command, lockfile };
			}
		}
	}
	return null;
}

function appendOutput(current: string, chunk: string): string {
	if (current.length >= MAX_OUTPUT_CHARACTERS) {
		return current;
	}
	return (current + chunk).slice(0, MAX_OUTPUT_CHARACTERS);
}

/**
 * Run a user-configured setup command inside a task worktree.
 *
 * The command is intentionally executed through a shell because it comes from
 * project configuration and may chain multiple steps. Output is bounded and the
 * whole process tree is terminated on timeout so a hung install cannot pin the
 * worktree forever.
 */
export async function runWorktreeSetupCommand(
	options: RunWorktreeSetupCommandOptions,
): Promise<WorktreeSetupCommandResult> {
	const startedAt = Date.now();
	const timeoutMs = options.timeoutMs ?? DEFAULT_SETUP_TIMEOUT_MS;

	return await new Promise<WorktreeSetupCommandResult>((resolve) => {
		let output = "";
		let timedOut = false;
		let settled = false;

		const child = spawn(options.command, {
			cwd: options.cwd,
			shell: true,
			env: { ...process.env, ...options.env },
			stdio: ["ignore", "pipe", "pipe"],
		});

		let timeoutHandle: NodeJS.Timeout | null = null;
		const finish = (exitCode: number | null) => {
			if (settled) {
				return;
			}
			settled = true;
			if (timeoutHandle) {
				clearTimeout(timeoutHandle);
			}
			resolve({
				command: options.command,
				ok: !timedOut && exitCode === 0,
				exitCode,
				timedOut,
				durationMs: Date.now() - startedAt,
				output: output.trim(),
			});
		};

		timeoutHandle = setTimeout(() => {
			timedOut = true;
			terminateProcessForTimeout(child);
		}, timeoutMs);

		child.stdout?.on("data", (chunk: Buffer | string) => {
			output = appendOutput(output, chunk.toString());
		});
		child.stderr?.on("data", (chunk: Buffer | string) => {
			output = appendOutput(output, chunk.toString());
		});
		child.on("error", (error) => {
			output = appendOutput(output, error.message);
			finish(null);
		});
		child.on("close", (code) => {
			finish(typeof code === "number" ? code : null);
		});
	});
}
