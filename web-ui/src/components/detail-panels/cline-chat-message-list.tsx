// Renders the chat transcript, virtualized with react-virtuoso in the browser.
// jsdom has no ResizeObserver, so tests and non-measurable environments fall back
// to a plain scroll container that preserves the pinned-to-bottom behaviour.
import { type ReactElement, type ReactNode, useCallback, useLayoutEffect, useRef, useState } from "react";
import { Virtuoso } from "react-virtuoso";

import { ClineChatMessageItem } from "@/components/detail-panels/cline-chat-message-item";
import type { ClineChatMessage } from "@/hooks/use-cline-chat-session";

const BOTTOM_LOCK_THRESHOLD_PX = 24;

interface ClineChatMessageListProps {
	messages: ClineChatMessage[];
	footer?: ReactNode;
	scrollKey?: string;
}

function isPinnedToBottom(container: HTMLDivElement): boolean {
	const remainingDistance = container.scrollHeight - container.scrollTop - container.clientHeight;
	return remainingDistance <= BOTTOM_LOCK_THRESHOLD_PX;
}

function ScrollableMessageList({ messages, footer, scrollKey }: ClineChatMessageListProps): ReactElement {
	const scrollContainerRef = useRef<HTMLDivElement | null>(null);
	const [isAutoScrollEnabled, setIsAutoScrollEnabled] = useState(true);

	const handleMessageListScroll = useCallback(() => {
		const container = scrollContainerRef.current;
		if (!container) {
			return;
		}
		const nextIsAutoScrollEnabled = isPinnedToBottom(container);
		setIsAutoScrollEnabled((currentValue) =>
			currentValue === nextIsAutoScrollEnabled ? currentValue : nextIsAutoScrollEnabled,
		);
	}, []);

	useLayoutEffect(() => {
		const container = scrollContainerRef.current;
		if (!container || !isAutoScrollEnabled) {
			return;
		}
		container.scrollTop = container.scrollHeight;
	}, [isAutoScrollEnabled, messages, scrollKey]);

	return (
		<div
			ref={scrollContainerRef}
			className="flex min-h-0 min-w-0 flex-1 flex-col gap-2 overflow-x-hidden overflow-y-auto px-2 py-3"
			onScroll={handleMessageListScroll}
		>
			{messages.map((message) => (
				<ClineChatMessageItem key={message.id} message={message} />
			))}
			{footer}
		</div>
	);
}

function VirtualizedMessageList({ messages, footer }: ClineChatMessageListProps): ReactElement {
	return (
		<div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
			<Virtuoso
				style={{ height: "100%" }}
				className="px-2 py-3"
				data={messages}
				computeItemKey={(_, message) => message.id}
				followOutput="smooth"
				itemContent={(_, message) => (
					<div className="pb-2">
						<ClineChatMessageItem message={message} />
					</div>
				)}
				components={{
					Footer: () => <div className="px-2 pb-3">{footer}</div>,
				}}
			/>
		</div>
	);
}

export function ClineChatMessageList(props: ClineChatMessageListProps): ReactElement {
	const canMeasure = typeof ResizeObserver !== "undefined";
	return canMeasure ? <VirtualizedMessageList {...props} /> : <ScrollableMessageList {...props} />;
}
