interface ToggleSwitchProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: React.ReactNode;
}

/**
 * Animated squash-and-stretch pill toggle switch.
 */
export function ToggleSwitch({ checked, onChange, label }: ToggleSwitchProps) {
  return (
    <div
      role="switch"
      tabIndex={0}
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      onKeyDown={(e) => {
        if (e.key === ' ' || e.key === 'Enter') {
          e.preventDefault();
          onChange(!checked);
        }
      }}
      className="flex items-center justify-between p-3 rounded-xl bg-[#111] border border-white/10 hover:border-white/20 cursor-pointer transition select-none"
    >
      <span className="inline-flex items-center gap-2 text-sm text-white font-medium pr-3">
        {label}
      </span>
      <span className="toggle-track" data-checked={checked ? 'true' : 'false'}>
        <span className="toggle-thumb" />
      </span>
    </div>
  );
}
