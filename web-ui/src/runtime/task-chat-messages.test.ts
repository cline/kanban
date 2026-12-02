import { describe, expect, it } from "vitest";

import {
	areTaskChatMessagesEqual,
	mergeTaskChatMessages,
	upsertTaskChatMessage,
} from "@/runtime/task-chat-messages";
import type { RuntimeTaskChatMessage } from "@/runtime/types";

function createMessage(overrides: Partial<RuntimeTaskChatMessage> = {}): RuntimeTaskChatMessage {
	return {
		id: "message-1",
		role: "assistant",
		content: "Hello",
		createdAt: 1,
		...overrides,
	};
}

describe("task chat message helpers", () => {
	it("appends new messages", () => {
		const first = createMessage();
		const second = createMessage({ id: "message-2", content: "World" });
		expect(upsertTaskChatMessage([first], second)).toEqual([first, second]);
	});

	it("replaces a message when its content changes", () => {
		const original = createMessage();
		const updated = createMessage({ content: "Hello again" });
		const result = upsertTaskChatMessage([original], updated);
		expect(result).toEqual([updated]);
	});

	it("returns the same array when a message is unchanged", () => {
		const messages = [createMessage()];
		expect(upsertTaskChatMessage(messages, createMessage())).toBe(messages);
	});

	it("replaces a message when only its meta changes", () => {
		const original = createMessage({
			role: "tool",
			content: "Tool: Read",
			meta: { hookEventName: "tool_call_start", toolName: "Read", toolCallId: "call-1" },
		});
		const updated = createMessage({
			role: "tool",
			content: "Tool: Read",
			meta: { hookEventName: "tool_call_end", toolName: "Read", toolCallId: "call-1" },
		});
		expect(areTaskChatMessagesEqual(original, updated)).toBe(false);
		expect(upsertTaskChatMessage([original], updated)).toEqual([updated]);
	});

	it("treats messages as unequal when role or createdAt differ", () => {
		const base = createMessage();
		expect(areTaskChatMessagesEqual(base, createMessage({ role: "user" }))).toBe(false);
		expect(areTaskChatMessagesEqual(base, createMessage({ createdAt: 2 }))).toBe(false);
	});

	it("merges additional messages in order and detects equality", () => {
		const first = createMessage();
		const second = createMessage({ id: "message-2", content: "World" });
		const merged = mergeTaskChatMessages([], [first, second]);
		expect(merged).toEqual([first, second]);
		expect(areTaskChatMessagesEqual(merged[0] ?? first, first)).toBe(true);
	});
});
