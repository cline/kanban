import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { detectWorktreeSetupCommand, runWorktreeSetupCommand } from "../../src/workspace/worktree-setup-command";
import { createTempDir } from "../utilities/temp-dir";

function createRepo(files: string[]): { path: string; cleanup: () => void } {
	const { path, cleanup } = createTempDir("kanban-setup-command-");
	for (const file of files) {
		writeFileSync(join(path, file), "", "utf8");
	}
	return { path, cleanup };
}

describe("detectWorktreeSetupCommand", () => {
	it("prefers pnpm over a leftover package lock", async () => {
		const repo = createRepo(["package-lock.json", "pnpm-lock.yaml"]);
		try {
			await expect(detectWorktreeSetupCommand(repo.path)).resolves.toEqual({
				command: "pnpm install --prefer-offline",
				lockfile: "pnpm-lock.yaml",
			});
		} finally {
			repo.cleanup();
		}
	});

	it("detects npm, python, rust and go projects", async () => {
		for (const [lockfile, command] of [
			["package-lock.json", "npm ci"],
			["uv.lock", "uv sync"],
			["Cargo.toml", "cargo fetch"],
			["go.sum", "go mod download"],
		] as const) {
			const repo = createRepo([lockfile]);
			try {
				await expect(detectWorktreeSetupCommand(repo.path)).resolves.toEqual({ command, lockfile });
			} finally {
				repo.cleanup();
			}
		}
	});

	it("returns null when no lockfile is present", async () => {
		const repo = createRepo([]);
		try {
			await expect(detectWorktreeSetupCommand(repo.path)).resolves.toBeNull();
		} finally {
			repo.cleanup();
		}
	});
});

describe("runWorktreeSetupCommand", () => {
	it("reports success and captures output", async () => {
		const { path, cleanup } = createTempDir("kanban-setup-run-");
		try {
			const result = await runWorktreeSetupCommand({
				command: "echo provisioned && exit 0",
				cwd: path,
			});
			expect(result.ok).toBe(true);
			expect(result.exitCode).toBe(0);
			expect(result.output).toContain("provisioned");
			expect(result.timedOut).toBe(false);
		} finally {
			cleanup();
		}
	});

	it("reports a non-zero exit code without throwing", async () => {
		const { path, cleanup } = createTempDir("kanban-setup-run-fail-");
		try {
			const result = await runWorktreeSetupCommand({
				command: "exit 3",
				cwd: path,
			});
			expect(result.ok).toBe(false);
			expect(result.exitCode).toBe(3);
		} finally {
			cleanup();
		}
	});

	it("does not hang the worktree when the command exceeds the timeout", async () => {
		const { path, cleanup } = createTempDir("kanban-setup-run-timeout-");
		try {
			const result = await runWorktreeSetupCommand({
				command: "sleep 30",
				cwd: path,
				timeoutMs: 100,
			});
			expect(result.ok).toBe(false);
			expect(result.timedOut).toBe(true);
		} finally {
			cleanup();
		}
	});
});

describe("worktree setup command detection in nested working directories", () => {
	it("resolves lockfiles at the repository root only", async () => {
		const { path, cleanup } = createTempDir("kanban-setup-nested-");
		try {
			mkdirSync(join(path, "packages", "web"), { recursive: true });
			writeFileSync(join(path, "packages", "web", "pnpm-lock.yaml"), "", "utf8");
			await expect(detectWorktreeSetupCommand(path)).resolves.toBeNull();
		} finally {
			cleanup();
		}
	});
});
