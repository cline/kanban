import { spawnSync } from "node:child_process";
import { mkdirSync, realpathSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { loadGlobalRuntimeConfig, loadRuntimeConfig } from "../../src/config/runtime-config";
import type { RuntimeBoardData } from "../../src/core/api-contract";
import { createWorkspaceRegistry } from "../../src/server/workspace-registry";
import { listWorkspaceIndexEntries, loadWorkspaceState, saveWorkspaceState } from "../../src/state/workspace-state";
import { createGitTestEnv } from "../utilities/git-env";
import { createTempDir } from "../utilities/temp-dir";

async function withTemporaryHome<T>(run: () => Promise<T>): Promise<T> {
	const { path: tempHome, cleanup } = createTempDir("kanban-home-prune-");
	const previousHome = process.env.HOME;
	const previousUserProfile = process.env.USERPROFILE;
	process.env.HOME = tempHome;
	process.env.USERPROFILE = tempHome;
	try {
		return await run();
	} finally {
		if (previousHome === undefined) {
			delete process.env.HOME;
		} else {
			process.env.HOME = previousHome;
		}
		if (previousUserProfile === undefined) {
			delete process.env.USERPROFILE;
		} else {
			process.env.USERPROFILE = previousUserProfile;
		}
		cleanup();
	}
}

function initGitRepository(path: string): void {
	mkdirSync(path, { recursive: true });
	const init = spawnSync("git", ["init"], { cwd: path, stdio: "ignore", env: createGitTestEnv() });
	if (init.status !== 0) {
		throw new Error(`Failed to initialize git repository at ${path}`);
	}
}

function createBoardWithBacklogCard(taskId: string): RuntimeBoardData {
	return {
		columns: [
			{
				id: "backlog",
				title: "Backlog",
				cards: [
					{
						id: taskId,
						title: `Task ${taskId}`,
						prompt: `Task ${taskId}`,
						startInPlanMode: false,
						baseRef: "main",
						createdAt: Date.now(),
						updatedAt: Date.now(),
					},
				],
			},
			{ id: "in_progress", title: "In Progress", cards: [] },
			{ id: "review", title: "Review", cards: [] },
			{ id: "trash", title: "Done", cards: [] },
		],
		dependencies: [],
	};
}

async function seedProject(repoPath: string, taskId: string): Promise<void> {
	initGitRepository(repoPath);
	const initial = await loadWorkspaceState(repoPath);
	await saveWorkspaceState(repoPath, {
		board: createBoardWithBacklogCard(taskId),
		sessions: {},
		expectedRevision: initial.revision,
	});
}

function permissionDeniedError(path: string): NodeJS.ErrnoException {
	const error: NodeJS.ErrnoException = new Error(`EPERM: operation not permitted, stat '${path}'`);
	error.code = "EPERM";
	return error;
}

describe.sequential("workspace registry project pruning", () => {
	it("keeps a project and its board when the project path cannot be checked", async () => {
		await withTemporaryHome(async () => {
			const { path: sandboxRoot, cleanup } = createTempDir("kanban-prune-keep-");
			try {
				const repoPath = join(sandboxRoot, "protected-project");
				await seedProject(repoPath, "task-1");
				const canonicalRepoPath = realpathSync(repoPath);
				const warnings: string[] = [];

				const registry = await createWorkspaceRegistry({
					cwd: sandboxRoot,
					loadGlobalRuntimeConfig,
					loadRuntimeConfig,
					hasGitRepository: (path) => path !== sandboxRoot,
					pathIsDirectory: async (path) => {
						throw permissionDeniedError(path);
					},
					warn: (message) => warnings.push(message),
				});
				const removed: string[] = [];
				await registry.resolveWorkspaceForStream(null, {
					onRemovedWorkspace: (workspace) => removed.push(workspace.repoPath),
				});

				expect(removed).toEqual([]);
				expect((await listWorkspaceIndexEntries()).map((entry) => entry.repoPath)).toEqual([canonicalRepoPath]);
				const state = await loadWorkspaceState(repoPath);
				expect(state.board.columns.find((column) => column.id === "backlog")?.cards.map((card) => card.id)).toEqual(
					["task-1"],
				);
				expect(warnings).toHaveLength(1);
				expect(warnings[0]).toContain(canonicalRepoPath);
			} finally {
				cleanup();
			}
		});
	}, 30_000);

	it("still removes a project whose path no longer exists", async () => {
		await withTemporaryHome(async () => {
			const { path: sandboxRoot, cleanup } = createTempDir("kanban-prune-missing-");
			try {
				const repoPath = join(sandboxRoot, "deleted-project");
				await seedProject(repoPath, "task-1");
				const canonicalRepoPath = realpathSync(repoPath);

				const registry = await createWorkspaceRegistry({
					cwd: sandboxRoot,
					loadGlobalRuntimeConfig,
					loadRuntimeConfig,
					hasGitRepository: (path) => path !== sandboxRoot,
					pathIsDirectory: async () => false,
				});
				const removed: string[] = [];
				await registry.resolveWorkspaceForStream(null, {
					onRemovedWorkspace: (workspace) => removed.push(workspace.repoPath),
				});

				expect(removed).toEqual([canonicalRepoPath]);
				expect(await listWorkspaceIndexEntries()).toEqual([]);
			} finally {
				cleanup();
			}
		});
	}, 30_000);
});
