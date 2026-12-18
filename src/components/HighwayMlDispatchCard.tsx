import { useState } from 'react';
import { ChevronDown, ChevronUp, Cpu, RefreshCw } from 'lucide-react';
import type { HighwayMlPredictionRecord } from '../types';
import { HIGHWAY_ML_FEATURE_LIST } from '../utils/highwayMlFeatures';
import { DemoDataBadge } from './DemoDataBadge';

interface HighwayMlDispatchCardProps {
  record: HighwayMlPredictionRecord | null;
  dispatching?: boolean;
  onManualSync?: () => Promise<void>;
}

const TRIGGER_LABELS: Record<HighwayMlPredictionRecord['triggerSource'], string> = {
  alignment_save: 'Auto-sent on Save Alignment',
  corridor_generate: 'Auto-sent on Corridor Generation',
  manual: 'Manual ML Sync',
};

export function HighwayMlDispatchCard({
  record,
  dispatching = false,
  onManualSync,
}: HighwayMlDispatchCardProps) {
  const [showFeatures, setShowFeatures] = useState(false);

  return (
    <section className="bg-white border border-slate-200 rounded-lg p-6 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-slate-200">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <Cpu className="w-4 h-4 text-emerald-800" />
            <h3 className="font-display text-base font-semibold text-slate-900">
              ML Model Feature Dispatch (21 Highway Features)
            </h3>
            {record?.isDemoData && <DemoDataBadge compact />}
          </div>
          <p className="text-xs text-slate-500 mt-0.5">
            Automatically packages and dispatches all 21 highway, parcel, objection, legal, survey, and compensation features whenever alignment or corridor geometry is saved.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {record && (
            <button
              type="button"
              onClick={() => setShowFeatures((v) => !v)}
              className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-300 hover:bg-slate-50 rounded-md"
            >
              {showFeatures ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
              <span>{showFeatures ? 'Hide 21 Features' : 'Inspect 21 Features'}</span>
            </button>
          )}
          {onManualSync && (
            <button
              type="button"
              disabled={dispatching}
              onClick={() => void onManualSync()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-emerald-800 hover:bg-emerald-900 disabled:opacity-50 rounded-md"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${dispatching ? 'animate-spin' : ''}`} />
              <span>{dispatching ? 'Sending...' : 'Sync 21 Features to ML'}</span>
            </button>
          )}
        </div>
      </div>

      {!record ? (
        <div className="p-4 text-xs text-slate-600 bg-slate-50 border border-dashed border-slate-200 rounded-md">
          No 21-feature payload has been sent for this project yet. Save the road alignment on the map or generate the corridor polygon to trigger automatic ML dispatch.
        </div>
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <div className="p-3 bg-slate-50 border border-slate-200 rounded-md">
              <span className="text-slate-500 block">Dispatch Trigger</span>
              <span className="font-medium text-slate-900">{TRIGGER_LABELS[record.triggerSource]}</span>
            </div>
            <div className="p-3 bg-slate-50 border border-slate-200 rounded-md">
              <span className="text-slate-500 block">ML Prediction Status</span>
              <span
                className={`font-mono font-semibold ${
                  record.delayStatus === 'Delayed' ? 'text-amber-700' : 'text-emerald-800'
                }`}
              >
                {record.delayStatus}
              </span>
            </div>
            <div className="p-3 bg-slate-50 border border-slate-200 rounded-md">
              <span className="text-slate-500 block">Predicted Delay</span>
              <span className="font-mono text-sm font-semibold text-slate-900 tabular-nums">
                {record.predictedDelayDays !== null ? `${record.predictedDelayDays} days` : '—'}
              </span>
            </div>
            <div className="p-3 bg-slate-50 border border-slate-200 rounded-md">
              <span className="text-slate-500 block">Target Adapter</span>
              <span className="font-mono font-medium text-slate-900">
                {record.provider === 'fastapi' ? 'FastAPI (/predict)' : 'demo_mock'}
              </span>
            </div>
          </div>

          <div className="p-3 bg-slate-50 border border-slate-200 rounded-md text-xs text-slate-600 flex flex-wrap items-center justify-between gap-2">
            <span>{record.notice}</span>
            <span className="font-mono text-[11px] text-slate-500">
              Sent {new Date(record.sentAt).toLocaleString()}
            </span>
          </div>

          {showFeatures && (
            <div className="overflow-x-auto border border-slate-200 rounded-md">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-medium">
                    <th className="py-2 px-3 w-10">#</th>
                    <th className="py-2 px-3">Feature Name</th>
                    <th className="py-2 px-3">Value Sent</th>
                    <th className="py-2 px-3">Description</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {HIGHWAY_ML_FEATURE_LIST.map((item, idx) => (
                    <tr key={item.key} className="hover:bg-slate-50">
                      <td className="py-2 px-3 font-mono text-slate-500">{idx + 1}</td>
                      <td className="py-2 px-3 font-mono font-medium text-slate-900">{item.key}</td>
                      <td className="py-2 px-3 font-mono text-emerald-900">
                        {String(record.features[item.key])}
                      </td>
                      <td className="py-2 px-3 text-slate-600">{item.description}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
