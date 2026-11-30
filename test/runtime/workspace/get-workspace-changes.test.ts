import { spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { getWorkspaceChanges } from "../../../src/workspace/get-workspace-changes";
import { createGitTestEnv } from "../../utilities/git-env";
import { createTempDir } from "../../utilities/temp-dir";

function git(cwd: string, args: string[]): void {
	const result = spawnSync("git", args, { cwd, stdio: "ignore", env: createGitTestEnv() });
	if (result.status !== 0) {
		throw new Error(`git ${args.join(" ")} failed in ${cwd}`);
	}
}

const BINARY_CONTENT = Buffer.from([0x80, 0x05, 0x00, 0x01, 0x02, 0x00, 0x7d, 0x94]);

describe("getWorkspaceChanges", () => {
	let repoPath: string;
	let cleanup: () => void;

	beforeEach(() => {
		const tempDir = createTempDir("kanban-workspace-changes-");
		repoPath = tempDir.path;
		cleanup = tempDir.cleanup;
		git(repoPath, ["init"]);
		writeFileSync(join(repoPath, "notes.txt"), "first line\n");
		writeFileSync(join(repoPath, "model.bin"), BINARY_CONTENT);
		git(repoPath, ["add", "."]);
		git(repoPath, ["commit", "-m", "initial"]);
	});

	afterEach(() => {
		cleanup();
	});

	it("returns content for text files and omits it for binary and large files", async () => {
		writeFileSync(join(repoPath, "notes.txt"), "first line\nsecond line\n");
		writeFileSync(join(repoPath, "model.bin"), Buffer.concat([BINARY_CONTENT, BINARY_CONTENT]));
		writeFileSync(join(repoPath, "new-model.pkl"), BINARY_CONTENT);
		writeFileSync(join(repoPath, "large.txt"), "x".repeat(1024 * 1024 + 1));

		const response = await getWorkspaceChanges(repoPath);
		const byPath = new Map(response.files.map((file) => [file.path, file]));

		expect([...byPath.keys()].sort()).toEqual(["large.txt", "model.bin", "new-model.pkl", "notes.txt"]);

		// getGitStdout trims, so the HEAD version has no trailing newline.
		expect(byPath.get("notes.txt")?.oldText).toBe("first line");
		expect(byPath.get("notes.txt")?.newText).toBe("first line\nsecond line\n");

		expect(byPath.get("model.bin")?.status).toBe("modified");
		expect(byPath.get("model.bin")?.oldText).toBeNull();
		expect(byPath.get("model.bin")?.newText).toBeNull();

		expect(byPath.get("new-model.pkl")?.status).toBe("untracked");
		expect(byPath.get("new-model.pkl")?.newText).toBeNull();

		expect(byPath.get("large.txt")?.status).toBe("untracked");
		expect(byPath.get("large.txt")?.newText).toBeNull();
	});
});
