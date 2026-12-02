import { access, lstat, stat } from "node:fs/promises";
import { join } from "node:path";

import { reportRuntimeWarning } from "../core/runtime-logger";

import { classifyIgnoredPath, getUniquePaths, listIgnoredPaths, shouldSkipIgnoredPath } from "./ignored-paths";
import { syncManagedIgnoredPathExcludes } from "./managed-excludes";
import { listNodeModulesCloneRequiredPaths } from "./worktree-build-detection";
import { type MaterializationMethod, type MaterializeSeams, materializeIgnoredPath } from "./worktree-materializer";

export interface MirroredIgnoredPath {
	path: string;
	method: Exclude<MaterializationMethod, "skipped">;
}

export interface SkippedIgnoredPath {
	path: string;
	reason: string;
}

export interface WorktreeMirrorReport {
	mirrored: MirroredIgnoredPath[];
	skipped: SkippedIgnoredPath[];
	/** Dependency directories that exist in the base checkout. */
	dependencyPathsFound: string[];
	/** Non-fatal discovery problems, e.g. `git ls-files` failures. */
	notes: string[];
}

export interface SyncIgnoredPathsIntoWorktreeOptions extends MaterializeSeams {
	repoPath: string;
	worktreePath: string;
	/**
	 * A configured worktree setup command installs dependencies inside the
	 * worktree, so dependency directories from the base checkout must not be
	 * shared (an install would otherwise mutate the base checkout).
	 */
	dependenciesProvisionedBySetupCommand?: boolean;
	allowHardlink?: boolean;
}

async function pathExists(path: string): Promise<boolean> {
	try {
		await access(path);
		return true;
	} catch {
		return false;
	}
}

async function isDirectoryPath(path: string): Promise<boolean> {
	try {
		return (await stat(path)).isDirectory();
	} catch {
		return false;
	}
}

/**
 * Uses `lstat` so dangling symlinks still count as materialized entries; a
 * symlink whose source disappeared should be reported, not re-created.
 */
async function getEntryKind(path: string): Promise<"missing" | "symlink" | "entry"> {
	try {
		return (await lstat(path)).isSymbolicLink() ? "symlink" : "entry";
	} catch {
		return "missing";
	}
}

/**
 * Mirror ignored paths from the base checkout into a task worktree.
 *
 * Dependencies are shared when possible so tasks can run builds immediately,
 * build outputs are left to each worktree so parallel tasks cannot corrupt each
 * other, and every path that cannot be provisioned is reported instead of being
 * dropped silently.
 */
export async function syncIgnoredPathsIntoWorktree(
	options: SyncIgnoredPathsIntoWorktreeOptions,
): Promise<WorktreeMirrorReport> {
	const report: WorktreeMirrorReport = {
		mirrored: [],
		skipped: [],
		dependencyPathsFound: [],
		notes: [],
	};

	const { paths, errors } = await listIgnoredPaths(options.repoPath);
	report.notes.push(...errors.map((error) => `Could not list ignored paths: ${error}`));

	const ignoredPaths = getUniquePaths(paths).filter((relativePath) => !shouldSkipIgnoredPath(relativePath));
	const cloneRequiredPaths = new Set(await listNodeModulesCloneRequiredPaths(options.repoPath));
	const allowHardlink = options.allowHardlink ?? true;
	const symlinkedPaths = new Set<string>();

	for (const relativePath of ignoredPaths) {
		const kind = classifyIgnoredPath(relativePath);
		if (kind === "build-output") {
			continue;
		}

		const sourcePath = join(options.repoPath, relativePath);
		if (!(await pathExists(sourcePath))) {
			continue;
		}

		const isDependency = kind === "dependency";
		if (isDependency) {
			report.dependencyPathsFound.push(relativePath);
			if (options.dependenciesProvisionedBySetupCommand) {
				continue;
			}
		}

		const targetPath = join(options.worktreePath, relativePath);
		const existingTargetKind = await getEntryKind(targetPath);
		if (existingTargetKind === "symlink") {
			// Keep the exclude entry for symlinks created by an earlier run so a
			// re-sync never drops a live path from `.git/info/exclude`.
			symlinkedPaths.add(relativePath);
			continue;
		}
		if (existingTargetKind === "entry") {
			continue;
		}

		const outcome = await materializeIgnoredPath({
			sourcePath,
			targetPath,
			isDirectory: await isDirectoryPath(sourcePath),
			preferClone: cloneRequiredPaths.has(relativePath),
			allowHardlink,
			...(options.createSymlink ? { createSymlink: options.createSymlink } : {}),
			...(options.cloneReflink ? { cloneReflink: options.cloneReflink } : {}),
			...(options.cloneHardlink ? { cloneHardlink: options.cloneHardlink } : {}),
			...(options.copyPath ? { copyPath: options.copyPath } : {}),
			...(options.measureDirectoryBytes ? { measureDirectoryBytes: options.measureDirectoryBytes } : {}),
		});

		if (outcome.method === "skipped") {
			report.skipped.push({ path: relativePath, reason: outcome.reason ?? "materialization failed" });
			continue;
		}

		report.mirrored.push({ path: relativePath, method: outcome.method });
		if (outcome.method === "symlink") {
			symlinkedPaths.add(relativePath);
		}
	}

	await syncManagedIgnoredPathExcludes(options.repoPath, Array.from(symlinkedPaths));

	for (const skipped of report.skipped) {
		reportRuntimeWarning(`Could not provision "${skipped.path}" in a task worktree: ${skipped.reason}`);
	}
	for (const note of report.notes) {
		reportRuntimeWarning(note);
	}

	return report;
}

export function buildWorktreeMirrorWarning(report: WorktreeMirrorReport): string | null {
	if (report.skipped.length === 0) {
		return null;
	}
	const details = report.skipped.map((entry) => `${entry.path} (${entry.reason})`).join("; ");
	return `Some ignored paths could not be provisioned into this task worktree: ${details}. Run the project's install command in the task terminal if a build fails.`;
}
