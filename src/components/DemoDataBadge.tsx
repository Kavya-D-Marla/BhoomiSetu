import { FlaskConical } from 'lucide-react';

interface DemoDataBadgeProps {
  label?: string;
  compact?: boolean;
}

export function DemoDataBadge({ label = 'DEMO DATA', compact = false }: DemoDataBadgeProps) {
  return (
    <span
      className={`inline-flex items-center gap-1 font-mono font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded ${
        compact ? 'px-1.5 py-0.5 text-[10px]' : 'px-2 py-0.5 text-[11px]'
      }`}
    >
      <FlaskConical className="w-3 h-3 shrink-0" />
      <span>{label}</span>
    </span>
  );
}
