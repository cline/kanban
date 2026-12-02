// Shared helpers for working with streamed task chat messages.
// Kept dependency-free so the runtime state stream, the chat message store, and
// the chat session hook all use one equality/upsert/merge implementation.
import type { RuntimeTaskChatMessage } from "@/runtime/types";

function areChatMessageMetaEqual(
	left: RuntimeTaskChatMessage["meta"],
	right: RuntimeTaskChatMessage["meta"],
): boolean {
	if (left === right) {
		return true;
	}
	if (!left || !right) {
		return false;
	}
	return (
		left.toolName === right.toolName &&
		left.hookEventName === right.hookEventName &&
		left.toolCallId === right.toolCallId &&
		left.streamType === right.streamType &&
		left.messageKind === right.messageKind &&
		left.displayRole === right.displayRole &&
		left.reason === right.reason
	);
}

export function areTaskChatMessagesEqual(
	left: RuntimeTaskChatMessage,
	right: RuntimeTaskChatMessage,
): boolean {
	if (left === right) {
		return true;
	}
	if (left.id !== right.id || left.role !== right.role || left.createdAt !== right.createdAt) {
		return false;
	}
	return left.content === right.content && areChatMessageMetaEqual(left.meta, right.meta);
}

export function upsertTaskChatMessage(
	currentMessages: RuntimeTaskChatMessage[],
	nextMessage: RuntimeTaskChatMessage,
): RuntimeTaskChatMessage[] {
	const existingIndex = currentMessages.findIndex((message) => message.id === nextMessage.id);
	if (existingIndex < 0) {
		return [...currentMessages, nextMessage];
	}
	const existingMessage = currentMessages[existingIndex];
	if (!existingMessage || areTaskChatMessagesEqual(existingMessage, nextMessage)) {
		return currentMessages;
	}
	const nextMessages = [...currentMessages];
	nextMessages[existingIndex] = nextMessage;
	return nextMessages;
}

export function mergeTaskChatMessages(
	baseMessages: RuntimeTaskChatMessage[],
	additionalMessages: RuntimeTaskChatMessage[],
): RuntimeTaskChatMessage[] {
	if (additionalMessages.length === 0) {
		return baseMessages;
	}
	// Index the base once so merging a whole streamed buffer is O(n + m) rather
	// than O(n * m) from repeated findIndex scans.
	const indexById = new Map<string, number>();
	for (let index = 0; index < baseMessages.length; index += 1) {
		const message = baseMessages[index];
		if (message) {
			indexById.set(message.id, index);
		}
	}
	let mergedMessages = baseMessages;
	for (const message of additionalMessages) {
		const existingIndex = indexById.get(message.id);
		if (existingIndex === undefined) {
			if (mergedMessages === baseMessages) {
				mergedMessages = baseMessages.slice();
			}
			indexById.set(message.id, mergedMessages.length);
			mergedMessages.push(message);
			continue;
		}
		const existingMessage = mergedMessages[existingIndex];
		if (existingMessage && areTaskChatMessagesEqual(existingMessage, message)) {
			continue;
		}
		if (mergedMessages === baseMessages) {
			mergedMessages = baseMessages.slice();
		}
		mergedMessages[existingIndex] = message;
	}
	return mergedMessages;
}
