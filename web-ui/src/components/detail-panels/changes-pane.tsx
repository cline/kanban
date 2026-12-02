import { Maximize2, Minimize2, PanelRightClose, PanelRightOpen, X } from "lucide-react";
import { useRef } from "react";

import { ChangesPaneEmpty, ChangesPaneLoading } from "@/components/detail-panels/changes-pane-states";
import { type DiffLineComment, DiffViewerPanel } from "@/components/detail-panels/diff-viewer-panel";
import { FileTreePanel } from "@/components/detail-panels/file-tree-panel";
import { Button } from "@/components/ui/button";
import { ResizeHandle } from "@/resize/resize-handle";
import { useRatioResizeHandler } from "@/resize/use-ratio-resize-handler";
import { useResizeDrag } from "@/resize/use-resize-drag";
import type { RuntimeWorkspaceChangesMode, RuntimeWorkspaceFileChange } from "@/runtime/types";

export const CHANGES_PANE_RAIL_WIDTH = 40;
const DIFF_MODE_ACTIVE_BACKGROUND = "color-mix(in srgb, var(--color-surface-3) 80%, var(--color-text-primary))";

function DiffModeButton({
	active,
	onClick,
	children,
}: {
	active: boolean;
	onClick: () => void;
	children: React.ReactNode;
}): React.ReactElement {
	return (
		<Button
			variant="ghost"
			size="sm"
			onClick={onClick}
			aria-pressed={active}
			className="h-5 rounded-sm text-xs"
			style={
				active
					? {
							backgroundColor: DIFF_MODE_ACTIVE_BACKGROUND,
							color: "var(--color-text-primary)",
						}
					: undefined
			}
		>
			{children}
		</Button>
	);
}

function ChangesPaneToolbar({
	mode,
	onModeChange,
	isExpanded,
	onToggleExpand,
	hideExpand,
	onHide,
}: {
	mode: RuntimeWorkspaceChangesMode;
	onModeChange: (mode: RuntimeWorkspaceChangesMode) => void;
	isExpanded: boolean;
	onToggleExpand: () => void;
	hideExpand?: boolean;
	onHide?: () => void;
}): React.ReactElement {
	return (
		<div className="flex items-center gap-1 border-b border-divider px-2 py-1">
			{isExpanded ? (
				<Button
					variant="ghost"
					size="sm"
					icon={<X size={14} />}
					onClick={onToggleExpand}
					className="h-5"
					aria-label="Collapse expanded diff view"
				/>
			) : null}
			<div className="inline-flex items-center gap-0.5 rounded-md p-0.5">
				<DiffModeButton active={mode === "working_copy"} onClick={() => onModeChange("working_copy")}>
					All Changes
				</DiffModeButton>
				<DiffModeButton active={mode === "last_turn"} onClick={() => onModeChange("last_turn")}>
					Last Turn
				</DiffModeButton>
			</div>
			<div className="ml-auto flex items-center gap-1">
				{!hideExpand ? (
					<Button
						variant="ghost"
						size="sm"
						icon={isExpanded ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
						onClick={onToggleExpand}
						className="h-5"
						aria-label={isExpanded ? "Collapse split diff view" : "Expand split diff view"}
					/>
				) : null}
				{onHide ? (
					<Button
						variant="ghost"
						size="sm"
						icon={<PanelRightClose size={14} />}
						onClick={onHide}
						className="h-5"
						title="Hide changes pane"
						aria-label="Hide changes pane"
					/>
				) : null}
			</div>
		</div>
	);
}

function ChangesPaneRail({ onShow }: { onShow: () => void }): React.ReactElement {
	return (
		<div className="flex min-h-0 min-w-0 flex-col items-center border-l border-divider bg-surface-0 pt-1">
			<Button
				variant="ghost"
				size="sm"
				icon={<PanelRightOpen size={16} />}
				onClick={onShow}
				title="Show changes pane"
				aria-label="Show changes pane"
			/>
		</div>
	);
}

interface ChangesPaneProps {
	layout: "desktop" | "mobile";
	isHidden: boolean;
	onHide: () => void;
	onShow: () => void;
	isExpanded: boolean;
	onToggleExpand: () => void;
	mode: RuntimeWorkspaceChangesMode;
	onModeChange: (mode: RuntimeWorkspaceChangesMode) => void;
	isRuntimeAvailable: boolean;
	isPending: boolean;
	hasNoChanges: boolean;
	emptyTitle: string;
	workspaceFiles: RuntimeWorkspaceFileChange[] | null;
	selectedPath: string | null;
	onSelectedPathChange: (path: string) => void;
	onAddToTerminal?: (formatted: string) => void;
	onSendToTerminal?: (formatted: string) => void;
	comments: Map<string, DiffLineComment>;
	onCommentsChange: (comments: Map<string, DiffLineComment>) => void;
	fileTreeRatio: number;
	onFileTreeRatioChange: (ratio: number) => void;
}

export function ChangesPane({
	layout,
	isHidden,
	onHide,
	onShow,
	isExpanded,
	onToggleExpand,
	mode,
	onModeChange,
	isRuntimeAvailable,
	isPending,
	hasNoChanges,
	emptyTitle,
	workspaceFiles,
	selectedPath,
	onSelectedPathChange,
	onAddToTerminal,
	onSendToTerminal,
	comments,
	onCommentsChange,
	fileTreeRatio,
	onFileTreeRatioChange,
}: ChangesPaneProps): React.ReactElement {
	const diffRowRef = useRef<HTMLDivElement | null>(null);
	const { startDrag } = useResizeDrag();
	const handleDiffResize = useRatioResizeHandler(diffRowRef, fileTreeRatio, onFileTreeRatioChange, startDrag, true);

	if (isHidden) {
		return layout === "desktop" ? <ChangesPaneRail onShow={onShow} /> : <></>;
	}

	const fileTreePercent = `${(fileTreeRatio * 100).toFixed(1)}%`;
	const contentPercent = `${((1 - fileTreeRatio) * 100).toFixed(1)}%`;
	const fileTreeFlex = layout === "desktop" ? `0 0 ${fileTreePercent}` : "1 1 0";
	const viewMode = layout === "desktop" && isExpanded ? "split" : "unified";

	return (
		<>
			{isRuntimeAvailable ? (
				<ChangesPaneToolbar
					mode={mode}
					onModeChange={onModeChange}
					isExpanded={isExpanded}
					onToggleExpand={onToggleExpand}
					hideExpand={layout === "mobile"}
					onHide={layout === "desktop" ? onHide : undefined}
				/>
			) : null}
			<div className="flex min-h-0 flex-1">
				{isPending ? (
					<ChangesPaneLoading fileTreeFlex={fileTreeFlex} />
				) : hasNoChanges ? (
					<ChangesPaneEmpty title={emptyTitle} />
				) : layout === "desktop" ? (
					<div ref={diffRowRef} className="flex min-w-0 flex-1">
						<div className="flex min-h-0 min-w-0" style={{ flex: `0 0 ${contentPercent}` }}>
							<DiffViewerPanel
								workspaceFiles={workspaceFiles}
								selectedPath={selectedPath}
								onSelectedPathChange={onSelectedPathChange}
								viewMode={viewMode}
								onAddToTerminal={onAddToTerminal}
								onSendToTerminal={onSendToTerminal}
								comments={comments}
								onCommentsChange={onCommentsChange}
							/>
						</div>
						<ResizeHandle
							orientation="vertical"
							ariaLabel="Resize detail diff panels"
							onMouseDown={handleDiffResize}
							className="z-10"
						/>
						<div className="flex min-h-0 min-w-0" style={{ flex: `0 0 ${fileTreePercent}` }}>
							<FileTreePanel
								workspaceFiles={workspaceFiles}
								selectedPath={selectedPath}
								onSelectPath={onSelectedPathChange}
								panelFlex="1 1 0"
							/>
						</div>
					</div>
				) : (
					<DiffViewerPanel
						workspaceFiles={workspaceFiles}
						selectedPath={selectedPath}
						onSelectedPathChange={onSelectedPathChange}
						viewMode="unified"
						onAddToTerminal={onAddToTerminal}
						onSendToTerminal={onSendToTerminal}
						comments={comments}
						onCommentsChange={onCommentsChange}
					/>
				)}
			</div>
		</>
	);
}
