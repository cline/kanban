import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { getCommitDiff, getGitLog, getGitRefs } from "../../src/workspace/git-history";
import { discardGitChanges, getGitSyncSummary, probeGitWorkspaceState } from "../../src/workspace/git-sync";
import { createGitTestEnv } from "../utilities/git-env";
import { createTempDir } from "../utilities/temp-dir";

function runGit(cwd: string, args: string[]): string {
	const result = spawnSync("git", args, {
		cwd,
		encoding: "utf8",
		env: createGitTestEnv(),
	});
	if (result.status !== 0) {
		throw new Error(result.stderr || result.stdout || `git ${args.join(" ")} failed`);
	}
	return result.stdout.trim();
}

function initRepository(path: string): void {
	runGit(path, ["init", "-q"]);
	runGit(path, ["config", "user.name", "Test User"]);
	runGit(path, ["config", "user.email", "test@example.com"]);
}

function commitAll(cwd: string, message: string): string {
	runGit(cwd, ["add", "."]);
	runGit(cwd, ["commit", "-qm", message]);
	return runGit(cwd, ["rev-parse", "HEAD"]);
}

async function probeAfterRepeatedEdits(repoPath: string, relativePath: string, recordKind: "1" | "2" | "u") {
	const path = join(repoPath, relativePath);
	const statusArgs = ["status", "--porcelain=v2", "--untracked-files=all"];
	writeFileSync(path, "first edit\n", "utf8");
	const firstStatus = runGit(repoPath, statusArgs);
	expect(firstStatus.startsWith(`${recordKind} `)).toBe(true);
	const firstProbe = await probeGitWorkspaceState(repoPath);

	const contents = "a second edit with a different size\n";
	writeFileSync(path, contents, "utf8");
	expect(runGit(repoPath, statusArgs)).toBe(firstStatus);
	const secondProbe = await probeGitWorkspaceState(repoPath);

	expect(firstProbe.changedFiles).toBe(1);
	expect(secondProbe.changedFiles).toBe(1);
	expect(secondProbe.stateToken).not.toBe(firstProbe.stateToken);
	expect(secondProbe.stateToken).toContain(`${relativePath}\t${Buffer.byteLength(contents)}\t`);
	return secondProbe;
}

describe.sequential("git history runtime", () => {
	it("returns correct metadata for root commit diffs", async () => {
		const { path: repoPath, cleanup } = createTempDir("kanban-git-history-root-");
		try {
			initRepository(repoPath);
			writeFileSync(join(repoPath, "first.txt"), "hello\nworld\n", "utf8");
			const rootCommit = commitAll(repoPath, "first commit");

			const response = await getCommitDiff({
				cwd: repoPath,
				commitHash: rootCommit,
			});

			expect(response.ok).toBe(true);
			expect(response.files).toHaveLength(1);
			expect(response.files[0]).toMatchObject({
				path: "first.txt",
				status: "added",
				additions: 2,
				deletions: 0,
			});
			expect(response.files[0]?.patch).toContain("+++ b/first.txt");
		} finally {
			cleanup();
		}
	});

	it("returns rename metadata for rename-only commits", async () => {
		const { path: repoPath, cleanup } = createTempDir("kanban-git-history-rename-");
		try {
			initRepository(repoPath);
			writeFileSync(join(repoPath, "old.txt"), "hello\n", "utf8");
			commitAll(repoPath, "init");

			runGit(repoPath, ["mv", "old.txt", "new.txt"]);
			const renameCommit = commitAll(repoPath, "rename file");

			const response = await getCommitDiff({
				cwd: repoPath,
				commitHash: renameCommit,
			});

			expect(response.ok).toBe(true);
			expect(response.files).toHaveLength(1);
			expect(response.files[0]).toMatchObject({
				path: "new.txt",
				previousPath: "old.txt",
				status: "renamed",
				additions: 0,
				deletions: 0,
			});
			expect(response.files[0]?.patch).toContain("rename from old.txt");
			expect(response.files[0]?.patch).toContain("rename to new.txt");
		} finally {
			cleanup();
		}
	});

	it("detects repeated edits to a tracked path with leading and repeated spaces", async () => {
		const { path: repoPath, cleanup } = createTempDir("kanban-git-workspace-spaced-path-");
		try {
			initRepository(repoPath);
			const relativePath = " my  file.txt";
			writeFileSync(join(repoPath, relativePath), "base\n", "utf8");
			commitAll(repoPath, "init");

			await probeAfterRepeatedEdits(repoPath, relativePath, "1");
		} finally {
			cleanup();
		}
	});

	it("fingerprints both paths for a staged rename with spaces and counts one change", async () => {
		const { path: repoPath, cleanup } = createTempDir("kanban-git-workspace-spaced-rename-");
		try {
			initRepository(repoPath);
			const previousPath = " old  file.txt";
			const currentPath = " new  file.txt";
			writeFileSync(join(repoPath, previousPath), "base\n", "utf8");
			commitAll(repoPath, "init");
			runGit(repoPath, ["mv", "--", previousPath, currentPath]);

			const probe = await probeAfterRepeatedEdits(repoPath, currentPath, "2");
			expect(probe.stateToken).toContain(`${previousPath}\tnull\tnull\tnull`);
		} finally {
			cleanup();
		}
	});

	it("detects repeated edits to an unmerged path with spaces", async () => {
		const { path: repoPath, cleanup } = createTempDir("kanban-git-workspace-spaced-conflict-");
		try {
			initRepository(repoPath);
			const relativePath = " conflicted  file.txt";
			const path = join(repoPath, relativePath);
			writeFileSync(path, "base\n", "utf8");
			commitAll(repoPath, "init");
			const branch = runGit(repoPath, ["symbolic-ref", "--short", "HEAD"]);
			runGit(repoPath, ["checkout", "-qb", "conflict"]);
			writeFileSync(path, "theirs\n", "utf8");
			commitAll(repoPath, "theirs");
			runGit(repoPath, ["checkout", "-q", branch]);
			writeFileSync(path, "ours\n", "utf8");
			commitAll(repoPath, "ours");
			expect(() => runGit(repoPath, ["merge", "conflict"])).toThrow();

			await probeAfterRepeatedEdits(repoPath, relativePath, "u");
		} finally {
			cleanup();
		}
	});

	it("discards tracked, staged, and untracked working copy changes", async () => {
		const { path: repoPath, cleanup } = createTempDir("kanban-git-history-discard-");
		try {
			initRepository(repoPath);
			writeFileSync(join(repoPath, "tracked.txt"), "original\n", "utf8");
			commitAll(repoPath, "init");

			writeFileSync(join(repoPath, "tracked.txt"), "changed\n", "utf8");
			runGit(repoPath, ["add", "tracked.txt"]);
			mkdirSync(join(repoPath, "scratch"), { recursive: true });
			writeFileSync(join(repoPath, "scratch", "note.txt"), "temp\n", "utf8");

			const response = await discardGitChanges({ cwd: repoPath });

			expect(response.ok).toBe(true);
			expect(response.summary.changedFiles).toBe(0);
			expect(readFileSync(join(repoPath, "tracked.txt"), "utf8").replace(/\r\n/gu, "\n")).toBe("original\n");
			expect(existsSync(join(repoPath, "scratch", "note.txt"))).toBe(false);
		} finally {
			cleanup();
		}
	});

	it("returns correct UTF-8 paths for non-ASCII filenames", async () => {
		const { path: repoPath, cleanup } = createTempDir("kanban-git-history-nonascii-");
		try {
			initRepository(repoPath);
			const dirName = "提出書類";
			const fileName = "設計書.md";
			const relativePath = `${dirName}/${fileName}`;
			mkdirSync(join(repoPath, dirName), { recursive: true });
			writeFileSync(join(repoPath, dirName, fileName), "# 設計書\n", "utf8");
			const commitHash = commitAll(repoPath, "add non-ASCII path");

			const response = await getCommitDiff({
				cwd: repoPath,
				commitHash,
			});

			expect(response.ok).toBe(true);
			expect(response.files).toHaveLength(1);
			expect(response.files[0]).toMatchObject({
				path: relativePath,
				status: "added",
			});
			expect(response.files[0]?.patch).toContain(`+++ b/${relativePath}`);
		} finally {
			cleanup();
		}
	});

	it("reads ahead and behind counts from tracked branches", { timeout: 15_000 }, async () => {
		const { path: sandboxRoot, cleanup } = createTempDir("kanban-git-history-refs-");
		try {
			const remotePath = join(sandboxRoot, "remote.git");
			const localPath = join(sandboxRoot, "local");
			const peerPath = join(sandboxRoot, "peer");

			mkdirSync(remotePath, { recursive: true });
			runGit(remotePath, ["init", "--bare", "-q"]);

			mkdirSync(localPath, { recursive: true });
			initRepository(localPath);
			writeFileSync(join(localPath, "file.txt"), "base\n", "utf8");
			commitAll(localPath, "init");
			runGit(localPath, ["remote", "add", "origin", remotePath]);
			const currentBranch = runGit(localPath, ["symbolic-ref", "--short", "HEAD"]);
			runGit(localPath, ["push", "-u", "origin", currentBranch]);

			runGit(sandboxRoot, ["clone", "-q", remotePath, peerPath]);
			runGit(peerPath, ["config", "user.name", "Peer User"]);
			runGit(peerPath, ["config", "user.email", "peer@example.com"]);
			writeFileSync(join(peerPath, "peer.txt"), "remote\n", "utf8");
			commitAll(peerPath, "remote commit");
			runGit(peerPath, ["push", "origin", currentBranch]);

			writeFileSync(join(localPath, "local.txt"), "local\n", "utf8");
			commitAll(localPath, "local commit");
			runGit(localPath, ["fetch", "origin"]);

			const refsResponse = await getGitRefs(localPath);
			expect(refsResponse.ok).toBe(true);
			const headBranch = refsResponse.refs.find((ref) => ref.isHead);
			expect(headBranch).toMatchObject({
				name: currentBranch,
				type: "branch",
				upstreamName: `origin/${currentBranch}`,
				ahead: 1,
				behind: 1,
			});

			expect(refsResponse.refs).toEqual(
				expect.arrayContaining([
					expect.objectContaining({
						name: `origin/${currentBranch}`,
						type: "remote",
					}),
				]),
			);

			const summary = await getGitSyncSummary(localPath);
			expect(summary.aheadCount).toBe(1);
			expect(summary.behindCount).toBe(1);

			const logResponse = await getGitLog({
				cwd: localPath,
				refs: [currentBranch, `origin/${currentBranch}`],
			});
			expect(logResponse.ok).toBe(true);
			expect(logResponse.commits).toEqual(
				expect.arrayContaining([
					expect.objectContaining({
						message: "local commit",
						relation: "selected",
					}),
					expect.objectContaining({
						message: "remote commit",
						relation: "upstream",
					}),
				]),
			);
		} finally {
			cleanup();
		}
	});
});
