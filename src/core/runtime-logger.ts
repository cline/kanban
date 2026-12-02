// Central runtime warning channel.
// Modules outside the CLI must not call `console` directly; they report here and
// the CLI installs the sink that renders warnings to the runtime log.
export type RuntimeWarningSink = (message: string) => void;

const defaultSink: RuntimeWarningSink = (message) => {
	process.emitWarning(message, { code: "KANBAN_RUNTIME" });
};

let warningSink: RuntimeWarningSink = defaultSink;

export function setRuntimeWarningSink(nextSink: RuntimeWarningSink): void {
	warningSink = nextSink;
}

export function resetRuntimeWarningSink(): void {
	warningSink = defaultSink;
}

export function reportRuntimeWarning(message: string): void {
	warningSink(message);
}
