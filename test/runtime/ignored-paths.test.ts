import { describe, expect, it } from "vitest";

import {
	classifyIgnoredPath,
	getUniquePaths,
	isPathWithinRoot,
	shouldSkipIgnoredPath,
	toPlatformRelativePath,
} from "../../src/workspace/ignored-paths";

describe("classifyIgnoredPath", () => {
	it("treats dependency directories as shared", () => {
		expect(classifyIgnoredPath("node_modules")).toBe("dependency");
		expect(classifyIgnoredPath("apps/web/node_modules")).toBe("dependency");
		expect(classifyIgnoredPath("service/.venv")).toBe("dependency");
		expect(classifyIgnoredPath("ios/Pods")).toBe("dependency");
		expect(classifyIgnoredPath("vendor")).toBe("dependency");
	});

	it("treats build outputs as per-worktree", () => {
		expect(classifyIgnoredPath(".next")).toBe("build-output");
		expect(classifyIgnoredPath("dist")).toBe("build-output");
		expect(classifyIgnoredPath("crates/core/target")).toBe("build-output");
		expect(classifyIgnoredPath("coverage")).toBe("build-output");
	});

	it("treats everything else as a mirrored file", () => {
		expect(classifyIgnoredPath(".env")).toBe("file");
		expect(classifyIgnoredPath(".husky/_")).toBe("file");
	});
});

describe("getUniquePaths", () => {
	it("deduplicates and prunes nested paths", () => {
		expect(getUniquePaths(["node_modules/", "node_modules/lodash", "./dist", "dist/", ".env"])).toEqual([
			".env",
			"dist",
			"node_modules",
		]);
	});
});

describe("shouldSkipIgnoredPath", () => {
	it("skips git metadata and OS noise", () => {
		expect(shouldSkipIgnoredPath(".git/hooks/kanban")).toBe(true);
		expect(shouldSkipIgnoredPath("nested/.DS_Store")).toBe(true);
		expect(shouldSkipIgnoredPath("node_modules")).toBe(false);
	});
});

describe("path helpers", () => {
	it("normalizes separators and trailing slashes", () => {
		expect(toPlatformRelativePath(".\\foo\\bar\\")).toBe("foo/bar");
	});

	it("detects nested paths", () => {
		expect(isPathWithinRoot("node_modules/lodash", "node_modules")).toBe(true);
		expect(isPathWithinRoot("node_modules-extra", "node_modules")).toBe(false);
	});
});
