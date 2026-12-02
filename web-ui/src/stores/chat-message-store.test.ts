import { beforeEach, describe, expect, it } from "vitest";

import type { RuntimeTaskChatMessage } from "@/runtime/types";
import {
	clearTaskChatMessages,
	getTaskChatMessages,
	ingestTaskChatMessage,
	resetChatMessageStore,
} from "@/stores/chat-message-store";

function createMessage(): RuntimeTaskChatMessage {
	return {
		id: "message-1",
		role: "assistant",
		content: "Hello",
		createdAt: 1,
	};
}

describe("chat message store", () => {
	beforeEach(() => {
		resetChatMessageStore();
	});

	it("drops deltas for tasks that no surface is observing", () => {
		ingestTaskChatMessage("task-1", createMessage());
		expect(getTaskChatMessages("task-1")).toBeNull();
	});

	it("does not retain a buffer when clearing an unobserved task", () => {
		clearTaskChatMessages("task-1");
		expect(getTaskChatMessages("task-1")).toBeNull();
	});

	it("reset removes retained buffers", () => {
		ingestTaskChatMessage("task-1", createMessage());
		resetChatMessageStore();
		expect(getTaskChatMessages("task-1")).toBeNull();
	});
});
