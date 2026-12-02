import { join } from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

import { materializeIgnoredPath } from "../../src/workspace/worktree-materializer";
import { createTempDir } from "../utilities/temp-dir";

function createErrnoError(code: string): NodeJS.ErrnoException {
	const error = new Error(code) as NodeJS.ErrnoException;
	error.code = code;
	return error;
}

const tempDirs: Array<() => void> = [];

function createTargetPath(): string {
	const { path, cleanup } = createTempDir("kanban-materialize-");
	tempDirs.push(cleanup);
	return join(path, "nested", "node_modules");
}

afterEach(() => {
	for (const cleanup of tempDirs.splice(0)) {
		cleanup();
	}
});

const failingSymlink = async () => {
	throw createErrnoError("EPERM");
};
const failingClone = async () => false;

describe("materializeIgnoredPath", () => {
	it("shares the source directory through a symlink when possible", async () => {
		const createSymlink = vi.fn(async () => {});

		await expect(
			materializeIgnoredPath({
				sourcePath: "/source/node_modules",
				targetPath: createTargetPath(),
				isDirectory: true,
				createSymlink,
			}),
		).resolves.toEqual({ method: "symlink" });
		expect(createSymlink).toHaveBeenCalledTimes(1);
	});

	it("clones with reflink when the shared symlink fails", async () => {
		const cloneReflink = vi.fn(async () => true);

		await expect(
			materializeIgnoredPath({
				sourcePath: "/source/node_modules",
				targetPath: createTargetPath(),
				isDirectory: true,
				createSymlink: failingSymlink,
				cloneReflink,
			}),
		).resolves.toEqual({ method: "reflink-copy" });
		expect(cloneReflink).toHaveBeenCalledTimes(1);
	});

	it("skips the symlink entirely when a clone is preferred", async () => {
		const createSymlink = vi.fn(async () => {});
		const cloneReflink = vi.fn(async () => true);

		await expect(
			materializeIgnoredPath({
				sourcePath: "/source/node_modules",
				targetPath: createTargetPath(),
				isDirectory: true,
				preferClone: true,
				createSymlink,
				cloneReflink,
			}),
		).resolves.toEqual({ method: "reflink-copy" });
		expect(createSymlink).not.toHaveBeenCalled();
	});

	it("falls back to hardlink clones only when allowed", async () => {
		const cloneHardlink = vi.fn(async () => true);

		await expect(
			materializeIgnoredPath({
				sourcePath: "/source/node_modules",
				targetPath: createTargetPath(),
				isDirectory: true,
				createSymlink: failingSymlink,
				cloneReflink: failingClone,
				cloneHardlink,
				measureDirectoryBytes: async () => 1024,
			}),
		).resolves.toEqual({ method: "hardlink-copy" });

		await expect(
			materializeIgnoredPath({
				sourcePath: "/source/node_modules",
				targetPath: createTargetPath(),
				isDirectory: true,
				allowHardlink: false,
				createSymlink: failingSymlink,
				cloneReflink: failingClone,
				cloneHardlink,
				copyPath: async () => {},
				measureDirectoryBytes: async () => 1024,
			}),
		).resolves.toEqual({ method: "copy" });
		expect(cloneHardlink).toHaveBeenCalledTimes(1);
	});

	it("reports an actionable reason when the directory is too large to copy", async () => {
		const copyPath = vi.fn(async () => {});

		await expect(
			materializeIgnoredPath({
				sourcePath: "/source/node_modules",
				targetPath: createTargetPath(),
				isDirectory: true,
				maxCopyBytes: 1024,
				createSymlink: failingSymlink,
				cloneReflink: failingClone,
				cloneHardlink: failingClone,
				copyPath,
				measureDirectoryBytes: async () => 4096,
			}),
		).resolves.toEqual({
			method: "skipped",
			reason: "directory is 4KB, above the 1KB copy limit (EPERM)",
		});
		expect(copyPath).not.toHaveBeenCalled();
	});

	it("copies files when the symlink fails", async () => {
		const createSymlink = vi.fn(async () => {
			throw createErrnoError("EIO");
		});
		const copyPath = vi.fn(async () => {});

		await expect(
			materializeIgnoredPath({
				sourcePath: "/source/.env",
				targetPath: createTargetPath(),
				isDirectory: false,
				createSymlink,
				copyPath,
			}),
		).resolves.toEqual({ method: "copy" });
		expect(copyPath).toHaveBeenCalledTimes(1);
	});

	it("reports the symlink failure when a file cannot be copied either", async () => {
		const outcome = await materializeIgnoredPath({
			sourcePath: "/source/.env",
			targetPath: createTargetPath(),
			isDirectory: false,
			createSymlink: failingSymlink,
			copyPath: async () => {
				throw new Error("ENOSPC");
			},
		});

		expect(outcome.method).toBe("skipped");
		expect(outcome.reason).toContain("EPERM");
		expect(outcome.reason).toContain("ENOSPC");
	});
});
