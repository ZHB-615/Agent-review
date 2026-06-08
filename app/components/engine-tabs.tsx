"use client";

type EngineId = "openclaw" | "hermes";
type EngineTabValue = EngineId | "all";

type EngineTabsProps =
  | {
  value: EngineTabValue;
  onChange: (engine: EngineTabValue) => void;
  counts?: Partial<Record<EngineTabValue, number>>;
  disabled?: Partial<Record<EngineTabValue, boolean>>;
  includeAll: true;
}
  | {
  value: EngineId;
  onChange: (engine: EngineId) => void;
  counts?: Partial<Record<EngineId, number>>;
  disabled?: Partial<Record<EngineId, boolean>>;
  includeAll?: false;
};

export function EngineTabs(props: EngineTabsProps) {
  const { value } = props;
  const includeAll = props.includeAll === true;
  const counts = props.counts as Partial<Record<EngineTabValue, number>> | undefined;
  const disabled = props.disabled as Partial<Record<EngineTabValue, boolean>> | undefined;
  const engines: EngineTabValue[] = includeAll ? ["all", "openclaw", "hermes"] : ["openclaw", "hermes"];

  return (
    <div className="flex flex-wrap gap-2">
      {engines.map((engine) => {
        const active = value === engine;
        const label = engine === "all" ? "All engines" : engine === "openclaw" ? "OpenClaw" : "Hermes";
        const count = counts?.[engine];
        return (
          <button
            key={engine}
            type="button"
            disabled={disabled?.[engine]}
            onClick={() => {
              if (includeAll) {
                props.onChange(engine);
              } else if (engine !== "all") {
                props.onChange(engine);
              }
            }}
            className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
              active
                ? "border-[var(--accent)] bg-[var(--accent)]/15 text-[var(--accent)]"
                : "border-[var(--border)] bg-[var(--bg)] text-[var(--text-muted)] hover:text-[var(--text)]"
            } disabled:cursor-not-allowed disabled:opacity-45`}
          >
            {label}
            {typeof count === "number" && <span className="ml-1 opacity-70">{count}</span>}
          </button>
        );
      })}
    </div>
  );
}
