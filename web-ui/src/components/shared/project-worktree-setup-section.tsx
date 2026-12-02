import { TerminalSquare } from "lucide-react";

import { cn } from "@/components/ui/cn";

export function ProjectWorktreeSetupSection({
	command,
	onChange,
	disabled,
}: {
	command: string;
	onChange: (command: string) => void;
	disabled: boolean;
}): React.ReactElement {
	return (
		<div className="rounded-lg border border-border bg-surface-0 px-4 py-3 mb-4">
			<div className="flex items-center gap-2 mb-2">
				<TerminalSquare size={14} className="text-text-secondary" />
				<h6 className="text-[12px] font-semibold uppercase tracking-wider text-text-secondary m-0">
					Worktree setup
				</h6>
			</div>
			<p className="text-text-secondary text-[13px] mt-0 mb-2">
				Command Kanban runs inside a freshly created task worktree before the agent starts. Dependency directories
				such as <code className="text-text-primary">node_modules</code> are shared from the base checkout instead
				when this is empty.
			</p>
			<input
				value={command}
				onChange={(event) => onChange(event.target.value)}
				disabled={disabled}
				placeholder="npm ci"
				aria-label="Worktree setup command"
				className={cn(
					"h-7 w-full rounded-md border border-border bg-surface-2 px-2 text-xs text-text-primary",
					"placeholder:text-text-tertiary focus:border-border-focus focus:outline-none",
					disabled ? "opacity-60" : undefined,
				)}
			/>
			<p className="text-text-tertiary text-[12px] mt-2 mb-0">
				Examples: <code>npm ci</code>, <code>pnpm install --prefer-offline</code>, <code>uv sync</code>,{" "}
				<code>cargo fetch</code>. Saved to the project config so everyone working on this repository shares it.
			</p>
		</div>
	);
}
