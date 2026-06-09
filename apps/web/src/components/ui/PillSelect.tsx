type PillOption<T extends string> = {
  value: T;
  label: string;
};

type PillSelectProps<T extends string> = {
  options: readonly PillOption<T>[];
  value: T;
  onChange: (value: T) => void;
  ariaLabel?: string;
};

/** Segmented control (segTabs do protótipo). Estado por aria-pressed (§9.3). */
export function PillSelect<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
}: PillSelectProps<T>) {
  return (
    <div className="ui-pillselect" role="group" aria-label={ariaLabel}>
      {options.map((opt) => (
        <button
          key={opt.value}
          type="button"
          className="ui-pillselect__opt"
          aria-pressed={opt.value === value}
          onClick={() => onChange(opt.value)}
        >
          {opt.label}
        </button>
      ))}
    </div>
  );
}
