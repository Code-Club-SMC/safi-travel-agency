import { cn } from '@/lib/utils';

// A few choices side by side, of which one is on. `options` is a list of { value, label }.
export function Segments({ label, options, value, onChange }) {
  return (
    <div role="group" aria-label={label} className="flex w-fit max-w-full flex-wrap gap-1 rounded-md bg-secondary p-1">
      {options.map((option) => (
        <button key={option.value} type="button" aria-pressed={option.value === value} onClick={() => onChange(option.value)} className={cn('rounded px-3 py-1.5 text-sm font-medium whitespace-nowrap transition-colors duration-200 outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50', option.value === value ? 'bg-white text-navy shadow-xs' : 'text-muted-foreground hover:text-navy')}>
          {option.label}
        </button>
      ))}
    </div>
  );
}
