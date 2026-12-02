import { execFile } from "node:child_process";
import { cp, mkdir, rm, symlink } from "node:fs/promises";
import { dirname } from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const DEFAULT_MAX_COPY_BYTES = 3 * 1024 * 1024 * 1024;
const COPY_COMMAND_TIMEOUT_MS = 10 * 60 * 1000;
const DIRECTORY_SIZE_TIMEOUT_MS = 60 * 1000;

export type MaterializationMethod = "symlink" | "reflink-copy" | "hardlink-copy" | "copy" | "skipped";

export interface MaterializationOutcome {
	method: MaterializationMethod;
	reason?: string;
}

export type CreateSymlink = (target: string, path: string, type: "dir" | "file") => Promise<void>;
export type CloneDirectory = (sourcePath: string, targetPath: string) => Promise<boolean>;
export type CopyPath = (sourcePath: string, targetPath: string) => Promise<void>;
export type MeasureDirectoryBytes = (path: string) => Promise<number | null>;

/** Injectable filesystem operations so materialization is unit-testable. */
export interface MaterializeSeams {
	createSymlink?: CreateSymlink;
	cloneReflink?: CloneDirectory;
	cloneHardlink?: CloneDirectory;
	copyPath?: CopyPath;
	measureDirectoryBytes?: MeasureDirectoryBytes;
}

export interface MaterializeIgnoredPathOptions extends MaterializeSeams {
	sourcePath: string;
	targetPath: string;
	isDirectory: boolean;
	/**
	 * Skip the shared symlink and clone the directory instead. Used for tooling
	 * that cannot resolve modules through a symlinked dependency directory.
	 */
	preferClone?: boolean;
	/** Hardlink clones let in-place writes mutate the base checkout. */
	allowHardlink?: boolean;
	maxCopyBytes?: number;
}

function getErrorMessage(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}

function formatBytes(bytes: number): string {
	const units = ["B", "KB", "MB", "GB", "TB"];
	let value = bytes;
	let unitIndex = 0;
	while (value >= 1024 && unitIndex < units.length - 1) {
		value /= 1024;
		unitIndex += 1;
	}
	return `${Math.round(value)}${units[unitIndex]}`;
}

async function runCopyCommand(args: string[]): Promise<boolean> {
	try {
		await execFileAsync("cp", args, { timeout: COPY_COMMAND_TIMEOUT_MS });
		return true;
	} catch {
		return false;
	}
}

/**
 * Copy-on-write clone. APFS supports it via `cp -c`; Linux filesystems with
 * reflink support require `--reflink=always` so a silent full copy is not
 * mistaken for a clone.
 */
async function cloneDirectoryWithReflink(sourcePath: string, targetPath: string): Promise<boolean> {
	if (process.platform === "win32") {
		return false;
	}
	const args =
		process.platform === "darwin"
			? ["-c", "-R", sourcePath, targetPath]
			: ["-a", "--reflink=always", sourcePath, targetPath];
	const cloned = await runCopyCommand(args);
	if (!cloned) {
		await rm(targetPath, { recursive: true, force: true }).catch(() => {});
	}
	return cloned;
}

async function cloneDirectoryWithHardlinks(sourcePath: string, targetPath: string): Promise<boolean> {
	if (process.platform === "win32") {
		return false;
	}
	const cloned = await runCopyCommand(["-al", sourcePath, targetPath]);
	if (!cloned) {
		await rm(targetPath, { recursive: true, force: true }).catch(() => {});
	}
	return cloned;
}

async function copyPathPortable(sourcePath: string, targetPath: string): Promise<void> {
	await cp(sourcePath, targetPath, {
		recursive: true,
		dereference: false,
		verbatimSymlinks: true,
		force: true,
	});
}

async function measureDirectoryBytesWithDu(path: string): Promise<number | null> {
	if (process.platform === "win32") {
		return null;
	}
	try {
		const { stdout } = await execFileAsync("du", ["-sk", path], { timeout: DIRECTORY_SIZE_TIMEOUT_MS });
		const kilobytes = Number.parseInt(stdout.trim().split(/\s+/)[0] ?? "", 10);
		return Number.isFinite(kilobytes) ? kilobytes * 1024 : null;
	} catch {
		return null;
	}
}

async function cloneDirectory(
	clone: CloneDirectory,
	options: { sourcePath: string; targetPath: string },
): Promise<boolean> {
	try {
		return await clone(options.sourcePath, options.targetPath);
	} catch {
		await rm(options.targetPath, { recursive: true, force: true }).catch(() => {});
		return false;
	}
}

/**
 * Materialize one ignored path from the base checkout into a task worktree.
 *
 * Order of preference for directories: shared symlink (cheap, no duplication),
 * reflink clone, hardlink clone, bounded full copy. Anything that cannot be
 * materialized is reported as skipped with an actionable reason instead of
 * being dropped silently.
 */
export async function materializeIgnoredPath(options: MaterializeIgnoredPathOptions): Promise<MaterializationOutcome> {
	const createSymlink = options.createSymlink ?? symlink;
	const cloneReflink = options.cloneReflink ?? cloneDirectoryWithReflink;
	const cloneHardlink = options.cloneHardlink ?? cloneDirectoryWithHardlinks;
	const copyPath = options.copyPath ?? copyPathPortable;
	const measureDirectoryBytes = options.measureDirectoryBytes ?? measureDirectoryBytesWithDu;
	const maxCopyBytes = options.maxCopyBytes ?? DEFAULT_MAX_COPY_BYTES;
	const allowHardlink = options.allowHardlink ?? true;

	await mkdir(dirname(options.targetPath), { recursive: true });

	let symlinkError: string | null = null;
	if (!options.preferClone || !options.isDirectory) {
		try {
			await createSymlink(options.sourcePath, options.targetPath, options.isDirectory ? "dir" : "file");
			return { method: "symlink" };
		} catch (error) {
			symlinkError = getErrorMessage(error);
		}
	}

	if (!options.isDirectory) {
		try {
			await copyPath(options.sourcePath, options.targetPath);
			return { method: "copy" };
		} catch (error) {
			return {
				method: "skipped",
				reason: `symlink failed (${symlinkError ?? "clone preferred"}) and copy failed (${getErrorMessage(error)})`,
			};
		}
	}

	if (await cloneDirectory(cloneReflink, options)) {
		return { method: "reflink-copy" };
	}
	if (allowHardlink && (await cloneDirectory(cloneHardlink, options))) {
		return { method: "hardlink-copy" };
	}

	const sizeBytes = await measureDirectoryBytes(options.sourcePath);
	if (sizeBytes !== null && sizeBytes > maxCopyBytes) {
		return {
			method: "skipped",
			reason: `directory is ${formatBytes(sizeBytes)}, above the ${formatBytes(maxCopyBytes)} copy limit (${symlinkError ?? "clone preferred"})`,
		};
	}

	try {
		await copyPath(options.sourcePath, options.targetPath);
		return { method: "copy" };
	} catch (error) {
		return {
			method: "skipped",
			reason: `could not symlink or copy directory: ${getErrorMessage(error)}`,
		};
	}
}
