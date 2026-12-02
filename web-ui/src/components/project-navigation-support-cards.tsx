import * as Collapsible from "@radix-ui/react-collapsible";
import { ChevronDown, ChevronUp, ExternalLink, Info, Lightbulb, X } from "lucide-react";
import { useState } from "react";
import { Kbd } from "@/components/ui/kbd";
import type { FeaturebaseFeedbackState } from "@/hooks/use-featurebase-feedback-widget";
import type { ProjectNavigationSupportCardId } from "@/hooks/use-project-navigation-support-cards";
import { isMacPlatform, modifierKeyLabel } from "@/utils/platform";

const GITHUB_ISSUES_URL = "https://github.com/cline/kanban/issues";

const MOD = isMacPlatform ? "⌘" : modifierKeyLabel;
const ALT = isMacPlatform ? "⌥" : "Alt";

const ESSENTIAL_SHORTCUTS = [
	{ keys: ["C"], label: "New task" },
	{ keys: [MOD, "B"], label: "Start backlog tasks" },
	{ keys: [MOD, "Shift", "S"], label: "Settings" },
	{ keys: ["Click", MOD], label: "Hold to link tasks" },
	{ keys: [MOD, "G"], label: "Toggle git view" },
	{ keys: [MOD, "J"], label: "Toggle terminal" },
];

const MORE_SHORTCUTS = [
	{ keys: [MOD, "Shift", "A"], label: "Toggle plan / act" },
	{ keys: [ALT, "Shift", "Enter"], label: "Start and open task" },
	{ keys: [MOD, "M"], label: "Expand terminal" },
	{ keys: ["Esc"], label: "Close / back" },
];

const SUPPORT_CARD_LABELS: Record<ProjectNavigationSupportCardId, string> = {
	betaNotice: "beta notice",
	shortcuts: "shortcuts",
};

function ShortcutHint({ keys, label }: { keys: string[]; label: string }): React.ReactElement {
	return (
		<div className="flex justify-between items-center py-px">
			<span className="text-text-tertiary text-xs">{label}</span>
			<span className="inline-flex items-center gap-0.5">
				{keys.map((key, i) => (
					<Kbd key={`${key}-${i}`}>{key}</Kbd>
				))}
			</span>
		</div>
	);
}

export function ShortcutsCard({
	isDismissed,
	onDismiss,
}: {
	isDismissed: boolean;
	onDismiss: () => void;
}): React.ReactElement | null {
	const [expanded, setExpanded] = useState(false);

	if (isDismissed) {
		return null;
	}

	return (
		<div style={{ padding: "8px 12px" }}>
			<div style={{ padding: "0 8px" }}>
				<div className="flex items-center justify-between">
					<span className="text-[11px] font-medium text-text-tertiary">Shortcuts</span>
					<button
						type="button"
						onClick={onDismiss}
						aria-label="Dismiss keyboard shortcuts"
						className="cursor-pointer border-none bg-transparent p-0 text-text-tertiary hover:text-text-secondary"
					>
						<X size={12} />
					</button>
				</div>
				<div className="flex flex-col gap-0.5">
					{ESSENTIAL_SHORTCUTS.map((s) => (
						<ShortcutHint key={s.label} keys={s.keys} label={s.label} />
					))}
				</div>
				<Collapsible.Root open={expanded} onOpenChange={setExpanded}>
					<Collapsible.Content>
						<div className="flex flex-col gap-0.5">
							{MORE_SHORTCUTS.map((s) => (
								<ShortcutHint key={s.label} keys={s.keys} label={s.label} />
							))}
						</div>
					</Collapsible.Content>
					<Collapsible.Trigger asChild>
						<button
							type="button"
							className="flex items-center gap-1 mt-1.5 text-xs text-text-tertiary hover:text-text-secondary cursor-pointer bg-transparent border-none p-0"
						>
							{expanded ? <ChevronUp size={11} /> : <ChevronDown size={11} />}
							{expanded ? "Less" : "All shortcuts"}
						</button>
					</Collapsible.Trigger>
				</Collapsible.Root>
			</div>
		</div>
	);
}

export function ProjectSupportFooter({
	isDismissed,
	onDismiss,
	shouldShowFeaturebaseFeedback,
	featurebaseFeedbackState,
}: {
	isDismissed: boolean;
	onDismiss: () => void;
	shouldShowFeaturebaseFeedback: boolean;
	featurebaseFeedbackState?: FeaturebaseFeedbackState;
}): React.ReactElement | null {
	const isOpening = featurebaseFeedbackState?.authState === "loading";

	const handleAction = () => {
		if (shouldShowFeaturebaseFeedback) {
			void featurebaseFeedbackState?.openFeedbackWidget();
		} else {
			window.open(GITHUB_ISSUES_URL, "_blank");
		}
	};

	const actionLabel = shouldShowFeaturebaseFeedback ? (isOpening ? "Opening..." : "Send feedback") : "Report issue";

	if (isDismissed) {
		return null;
	}

	return (
		<div style={{ padding: "4px 12px 12px" }}>
			<div className="flex items-start gap-2 rounded-md border border-border bg-surface-2 px-3 py-2.5">
				<Info size={14} className="mt-px shrink-0 text-text-tertiary" />
				<div className="flex min-w-0 flex-1 flex-col gap-1.5">
					<p className="m-0 text-xs text-text-secondary">
						Kanban is in beta. Help us improve by sharing your experience.
					</p>
					<button
						type="button"
						className="m-0 flex cursor-pointer items-center gap-1 self-start border-none bg-transparent p-0 text-xs font-semibold text-text-secondary hover:text-text-primary active:text-text-tertiary disabled:cursor-default disabled:opacity-50"
						disabled={shouldShowFeaturebaseFeedback && isOpening}
						onClick={handleAction}
					>
						{actionLabel} {!isOpening && <ExternalLink size={11} />}
					</button>
				</div>
				<button
					type="button"
					onClick={onDismiss}
					aria-label="Dismiss beta notice"
					className="-mt-0.5 shrink-0 cursor-pointer border-none bg-transparent p-0 text-text-tertiary hover:text-text-secondary"
				>
					<X size={12} />
				</button>
			</div>
		</div>
	);
}

/**
 * Pinned to the bottom of the project sidebar once any support card is hidden, so a dismissed
 * notice or shortcuts list is never a one-way door.
 */
export function RestoreSupportCardsButton({
	hiddenCardIds,
	onRestore,
}: {
	hiddenCardIds: ProjectNavigationSupportCardId[];
	onRestore: () => void;
}): React.ReactElement | null {
	if (hiddenCardIds.length === 0) {
		return null;
	}

	const label = `Show ${hiddenCardIds.map((cardId) => SUPPORT_CARD_LABELS[cardId]).join(" & ")}`;

	return (
		<div className="shrink-0" style={{ padding: "0 12px 10px" }}>
			<button
				type="button"
				onClick={onRestore}
				aria-label="Show hidden sidebar cards"
				className="flex w-full cursor-pointer items-center gap-1 rounded-md border-none bg-transparent px-2 py-1 text-left text-[11px] text-text-tertiary hover:bg-surface-2 hover:text-text-secondary"
			>
				<Lightbulb size={11} className="shrink-0" />
				<span className="truncate">{label}</span>
			</button>
		</div>
	);
}
