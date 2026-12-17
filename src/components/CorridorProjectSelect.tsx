import { CheckCircle2 } from 'lucide-react';
import type { Project } from '../types';

interface LiveBackendBadgeProps {
  label?: string;
  compact?: boolean;
}

export function LiveBackendBadge({
  label = 'LIVE FASTAPI',
  compact = false,
}: LiveBackendBadgeProps) {
  return (
    <span
      className={`inline-flex items-center gap-1 font-mono font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded ${
        compact ? 'px-1.5 py-0.5 text-[10px]' : 'px-2 py-0.5 text-[11px]'
      }`}
    >
      <CheckCircle2 className="w-3 h-3 shrink-0" />
      <span>{label}</span>
    </span>
  );
}

interface CorridorProjectSelectProps {
  projects: Project[];
  backendProjectIds: string[];
  value: string;
  onChange: (projectId: string) => void;
}

export function CorridorProjectSelect({
  projects,
  backendProjectIds,
  value,
  onChange,
}: CorridorProjectSelectProps) {
  const hasAny = backendProjectIds.length > 0 || projects.length > 0;

  return (
    <select
      aria-label="Select Corridor Project"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="px-3 py-2 text-sm bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-emerald-700"
    >
      {!hasAny && <option value="">No projects available</option>}

      {backendProjectIds.length > 0 && (
        <optgroup label={`Live FastAPI Dataset (${backendProjectIds.length})`}>
          {backendProjectIds.slice(0, 100).map((id) => (
            <option key={`live_${id}`} value={id}>
              {id} — Live ML Dataset
            </option>
          ))}
        </optgroup>
      )}

      {projects.length > 0 && (
        <optgroup label="Local Demo Store">
          {projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.projectCode} — {p.primaryDistrict}
            </option>
          ))}
        </optgroup>
      )}
    </select>
  );
}
