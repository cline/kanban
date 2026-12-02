import { getGitCommandErrorMessage, getGitStdout } from "./git-utils";

const IGNORED_PATH_SEGMENT_BLACKLIST = new Set([
	".git",
	".DS_Store",
	"Thumbs.db",
	"Desktop.ini",
	"Icon\r",
	".Spotlight-V100",
	".Trashes",
]);

const DEPENDENCY_DIRECTORY_NAMES = new Set([
	".bundle",
	".gradle",
	".m2",
	".pnpm-store",
	".venv",
	".yarn",
	"bower_components",
	"node_modules",
	"Pods",
	"vendor",
	"venv",
]);

const BUILD_OUTPUT_DIRECTORY_NAMES = new Set([
	".cache",
	".next",
	".nuxt",
	".output",
	".parcel-cache",
	".svelte-kit",
	".turbo",
	".vercel",
	"build",
	"coverage",
	"dist",
	"out",
	"playwright-report",
	"target",
	"test-results",
]);

const IGNORED_PATH_LIST_ARGS = ["ls-files", "--others", "--ignored", "--directory"];

export type IgnoredPathKind = "dependency" | "build-output" | "file";

export interface ListIgnoredPathsResult {
	paths: string[];
	errors: string[];
}

export function toPlatformRelativePath(path: string): string {
	return path
		.trim()
		.replaceAll("\\", "/")
		.replace(/\/+$/g, "")
		.split("/")
		.filter((segment) => segment.length > 0 && segment !== ".")
		.join("/");
}

export function isPathWithinRoot(path: string, root: string): boolean {
	return path === root || path.startsWith(`${root}/`);
}

/**
 * Deduplicate ignored paths and drop entries nested inside another entry so
 * each ignored root is materialized exactly once, shallowest first.
 */
export function getUniquePaths(relativePaths: string[]): string[] {
	const uniquePaths = Array.from(new Set(relativePaths.map((path) => toPlatformRelativePath(path)).filter(Boolean)));
	uniquePaths.sort((left, right) => {
		const leftDepth = left.split("/").length;
		const rightDepth = right.split("/").length;
		if (leftDepth !== rightDepth) {
			return leftDepth - rightDepth;
		}
		return left.localeCompare(right);
	});

	const roots: string[] = [];
	for (const path of uniquePaths) {
		if (roots.some((root) => isPathWithinRoot(path, root))) {
			continue;
		}
		roots.push(path);
	}

	return roots;
}

export function shouldSkipIgnoredPath(relativePath: string): boolean {
	const segments = relativePath.split("/").filter((segment) => segment.length > 0);
	if (segments.length === 0) {
		return true;
	}
	return segments.some((segment) => IGNORED_PATH_SEGMENT_BLACKLIST.has(segment));
}

/**
 * Ignored paths fall into three classes that must not share one policy:
 * dependency directories can be shared between worktrees, build outputs must
 * stay per-worktree, and everything else (untracked files such as `.env`) is
 * mirrored as-is.
 */
export function classifyIgnoredPath(relativePath: string): IgnoredPathKind {
	const segments = toPlatformRelativePath(relativePath).split("/");
	const name = segments.at(-1) ?? "";
	if (DEPENDENCY_DIRECTORY_NAMES.has(name)) {
		return "dependency";
	}
	if (BUILD_OUTPUT_DIRECTORY_NAMES.has(name)) {
		return "build-output";
	}
	return "file";
}

async function readIgnoredPathList(repoPath: string, args: string[]): Promise<string[]> {
	const output = await getGitStdout(args, repoPath);
	return output
		.split("\n")
		.map((line) => toPlatformRelativePath(line))
		.filter((line) => line.length > 0);
}

/**
 * List ignored roots in the base checkout.
 *
 * Both passes are needed: `--exclude-per-directory=.gitignore` covers repository
 * `.gitignore` files, while `--exclude-standard` additionally covers
 * `core.excludesFile` (global gitignore) and `.git/info/exclude`. Repositories
 * that ignore `node_modules` globally would otherwise mirror nothing at all.
 */
export async function listIgnoredPaths(repoPath: string): Promise<ListIgnoredPathsResult> {
	const errors: string[] = [];
	const paths: string[] = [];

	for (const args of [
		[...IGNORED_PATH_LIST_ARGS, "--exclude-per-directory=.gitignore"],
		[...IGNORED_PATH_LIST_ARGS, "--exclude-standard"],
	]) {
		try {
			paths.push(...(await readIgnoredPathList(repoPath, args)));
		} catch (error) {
			errors.push(getGitCommandErrorMessage(error));
		}
	}

	return { paths, errors };
}
