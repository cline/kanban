// Holds live streamed chat messages for the chat surfaces currently on screen.
// Messages are retained only while a surface is subscribed to a task, so idle or
// background threads cannot grow the client memory footprint. Full history is
// loaded on demand by the chat session hook, which makes this a disposable live
// delta buffer rather than the source of truth.
import { useCallback, useSyncExternalStore } from "react";

import { upsertTaskChatMessage } from "@/runtime/task-chat-messages";
import type { RuntimeTaskChatMessage } from "@/runtime/types";

const MAX_RETAINED_MESSAGES_PER_TASK = 400;
const TRIM_SLACK_MESSAGES = 200;

const messagesByTaskId = new Map<string, RuntimeTaskChatMessage[]>();
const listenersByTaskId = new Map<string, Set<() => void>>();
let pendingNotifyTaskIds = new Set<string>();
let notifyScheduled = false;

function capRetainedMessages(messages: RuntimeTaskChatMessage[]): RuntimeTaskChatMessage[] {
	if (messages.length <= MAX_RETAINED_MESSAGES_PER_TASK + TRIM_SLACK_MESSAGES) {
		return messages;
	}
	return messages.slice(messages.length - MAX_RETAINED_MESSAGES_PER_TASK);
}

function flushPendingNotifications(): void {
	notifyScheduled = false;
	const taskIds = pendingNotifyTaskIds;
	pendingNotifyTaskIds = new Set();
	for (const taskId of taskIds) {
		const listeners = listenersByTaskId.get(taskId);
		if (!listeners) {
			continue;
		}
		for (const listener of listeners) {
			listener();
		}
	}
}

function scheduleNotify(taskId: string): void {
	pendingNotifyTaskIds.add(taskId);
	if (notifyScheduled) {
		return;
	}
	notifyScheduled = true;
	// Coalesce bursts of streamed deltas into a single React notification.
	queueMicrotask(flushPendingNotifications);
}

function subscribeToTask(taskId: string, listener: () => void): () => void {
	const listeners = listenersByTaskId.get(taskId) ?? new Set<() => void>();
	listeners.add(listener);
	listenersByTaskId.set(taskId, listeners);
	return () => {
		const current = listenersByTaskId.get(taskId);
		if (!current) {
			return;
		}
		current.delete(listener);
		if (current.size > 0) {
			return;
		}
		listenersByTaskId.delete(taskId);
		// Drop the buffer as soon as the last surface stops observing the task.
		messagesByTaskId.delete(taskId);
	};
}

export function getTaskChatMessages(taskId: string): RuntimeTaskChatMessage[] | null {
	return messagesByTaskId.get(taskId) ?? null;
}

export function ingestTaskChatMessage(taskId: string, message: RuntimeTaskChatMessage): void {
	const listeners = listenersByTaskId.get(taskId);
	if (!listeners || listeners.size === 0) {
		// No surface is showing this task; drop the delta and rely on the
		// on-demand history load when the user opens it again.
		return;
	}
	const currentMessages = messagesByTaskId.get(taskId) ?? [];
	const nextMessages = upsertTaskChatMessage(currentMessages, message);
	if (nextMessages === currentMessages) {
		return;
	}
	messagesByTaskId.set(taskId, capRetainedMessages(nextMessages));
	scheduleNotify(taskId);
}

export function clearTaskChatMessages(taskId: string): void {
	const listeners = listenersByTaskId.get(taskId);
	if (!listeners || listeners.size === 0) {
		messagesByTaskId.delete(taskId);
		return;
	}
	messagesByTaskId.set(taskId, []);
	scheduleNotify(taskId);
}

export function resetChatMessageStore(): void {
	messagesByTaskId.clear();
	pendingNotifyTaskIds = new Set();
	for (const taskId of listenersByTaskId.keys()) {
		scheduleNotify(taskId);
	}
}

export interface TaskChatStream {
	messages: RuntimeTaskChatMessage[] | null;
}

export function useTaskChatStream(taskId: string | null | undefined): TaskChatStream {
	const normalizedTaskId = taskId?.trim() ?? "";
	const subscribe = useCallback(
		(listener: () => void) => {
			if (!normalizedTaskId) {
				return () => {};
			}
			return subscribeToTask(normalizedTaskId, listener);
		},
		[normalizedTaskId],
	);
	const getSnapshot = useCallback(() => {
		if (!normalizedTaskId) {
			return null;
		}
		return getTaskChatMessages(normalizedTaskId);
	}, [normalizedTaskId]);
	const messages = useSyncExternalStore(subscribe, getSnapshot, () => null);
	return { messages };
}
