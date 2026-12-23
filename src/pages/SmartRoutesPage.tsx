import { useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { LiveEmptyState } from '../components/ui/LiveEmptyState';
import type { CongestionLevel, SmartRoute } from '../types/traffic';
import { congestionColorClass } from '../utils/formatters';

interface SmartRoutesPageProps {
  routes: SmartRoute[];
}

function strokeForCongestion(level: CongestionLevel): string {
  switch (level) {
    case 'Smooth':
      return '#16A34A';
    case 'Moderate':
      return '#0D9488';
    case 'Heavy':
      return '#F59E0B';
    case 'Congested':
      return '#DC2626';
  }
}

export function SmartRoutesPage({ routes }: SmartRoutesPageProps) {
  const [selectedId, setSelectedId] = useState(routes[0]?.id ?? '');
  const selected = routes.find((r) => r.id === selectedId) ?? routes[0];

  if (routes.length === 0) {
    return (
      <div className="space-y-6">
        <div>
          <h2 className="font-display text-lg font-bold text-slate-900">
            Smart corridor travel-time monitor
          </h2>
          <p className="mt-1 text-xs text-slate-500">
            Displays live corridor travel times and congestion status once authorized telemetry
            feeds are connected.
          </p>
        </div>
        <LiveEmptyState
          title="Live Backend Not Connected — Waiting for Corridor Feeds"
          description="No live corridor telemetry is currently connected. Configure an authorized traffic feed API to populate corridor travel times and alternate routes."
        />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-display text-lg font-bold text-slate-900">
          Smart corridor travel-time monitor
        </h2>
        <p className="mt-1 text-xs text-slate-500">
          Select a route to inspect congestion levels and alternate bypass recommendations.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
        <div className="panel-surface rounded-xl p-5 xl:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
            <span className="font-display text-sm font-bold text-slate-900">
              Regional corridor schematic
            </span>
            <div className="flex items-center gap-3 font-semibold">
              <span className="text-emerald-700">Smooth</span>
              <span className="text-teal-700">Moderate</span>
              <span className="text-amber-600">Heavy</span>
              <span className="text-red-700">Congested</span>
            </div>
          </div>

          <div className="mt-4 overflow-hidden rounded-xl border border-slate-200 bg-[#EEF3F8]">
            <svg viewBox="0 0 100 100" className="aspect-[16/10] w-full">
              {[20, 40, 60, 80].map((v) => (
                <g key={v}>
                  <line x1={v} y1={0} x2={v} y2={100} stroke="#CBD5E1" strokeWidth={0.3} strokeDasharray="1 1" />
                  <line x1={0} y1={v} x2={100} y2={v} stroke="#CBD5E1" strokeWidth={0.3} strokeDasharray="1 1" />
                </g>
              ))}

              <path
                d="M95,8 Q82,30 72,50 T55,95"
                fill="none"
                stroke="#2563EB"
                strokeOpacity={0.28}
                strokeWidth={0.9}
                strokeDasharray="1.8 1.4"
              />

              {routes.map((rt) => {
                const active = selected?.id === rt.id;
                const stroke = strokeForCongestion(rt.congestion);
                return (
                  <g
                    key={rt.id}
                    className="cursor-pointer"
                    onClick={() => setSelectedId(rt.id)}
                  >
                    <line
                      x1={rt.x1}
                      y1={rt.y1}
                      x2={rt.x2}
                      y2={rt.y2}
                      stroke={stroke}
                      strokeWidth={active ? 2.6 : 1.5}
                      strokeOpacity={active ? 1 : 0.72}
                      strokeLinecap="round"
                    />
                    <circle cx={rt.x1} cy={rt.y1} r={active ? 2 : 1.3} fill={stroke} stroke="#FFFFFF" strokeWidth={0.5} />
                    <circle cx={rt.x2} cy={rt.y2} r={active ? 2 : 1.3} fill={stroke} stroke="#FFFFFF" strokeWidth={0.5} />
                    <text
                      x={(rt.x1 + rt.x2) / 2}
                      y={(rt.y1 + rt.y2) / 2 - 2.8}
                      textAnchor="middle"
                      fill={active ? '#0F172A' : '#475569'}
                      fontSize={active ? 3.1 : 2.5}
                      fontWeight={active ? 700 : 500}
                    >
                      {rt.city}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>
        </div>

        <div className="panel-surface flex flex-col justify-between rounded-xl p-5 xl:col-span-5">
          {selected && (
            <div>
              <div className="flex items-center justify-between text-xs text-slate-500">
                <span className="font-medium">{selected.city}</span>
                <span className={`font-semibold ${congestionColorClass(selected.congestion)}`}>
                  {selected.congestion} · {selected.densityPercent}%
                </span>
              </div>
              <h3 className="mt-1 font-display text-lg font-bold text-slate-900">
                {selected.name}
              </h3>

              <dl className="mt-5 grid grid-cols-2 gap-4 border-t border-slate-200 pt-4 text-xs">
                <div>
                  <dt className="text-slate-500">Corridor distance</dt>
                  <dd className="mt-1 font-mono text-lg font-bold tabular-nums text-slate-900">
                    {selected.distanceKm} km
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500">Estimated travel time</dt>
                  <dd className="mt-1 font-mono text-lg font-bold tabular-nums text-blue-700">
                    {selected.currentTimeMin} min
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500">Baseline off-peak</dt>
                  <dd className="mt-1 font-mono text-sm font-semibold tabular-nums text-slate-700">
                    {selected.normalTimeMin} min
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500">Active advisories</dt>
                  <dd className="mt-1 font-mono text-sm font-semibold tabular-nums text-slate-700">
                    {selected.incidentsCount}
                  </dd>
                </div>
              </dl>

              <div className="mt-5 rounded-lg border border-teal-200 bg-teal-50/60 p-4 text-xs">
                <div className="font-medium text-teal-800">Suggested alternate corridor</div>
                <div className="mt-1 flex items-center gap-2 font-semibold text-slate-900">
                  <ArrowRight className="h-3.5 w-3.5 text-teal-600" aria-hidden="true" />
                  <span>{selected.recommendedAlternate}</span>
                </div>
                <div className="mt-1 text-slate-600">
                  {selected.savingsMin > 0
                    ? `Estimated time saved: ~${selected.savingsMin} min`
                    : 'Primary corridor currently shows lowest delay.'}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      <div className="panel-surface overflow-hidden rounded-xl">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[680px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-[#EEF3F8] text-slate-600">
                <th className="px-4 py-3 font-semibold">Corridor</th>
                <th className="px-4 py-3 font-semibold">City</th>
                <th className="px-4 py-3 text-right font-semibold">Distance</th>
                <th className="px-4 py-3 text-right font-semibold">Normal</th>
                <th className="px-4 py-3 text-right font-semibold">Current</th>
                <th className="px-4 py-3 font-semibold">Status</th>
                <th className="px-4 py-3 font-semibold">Alternate Route</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {routes.map((rt) => (
                <tr
                  key={rt.id}
                  onClick={() => setSelectedId(rt.id)}
                  className={`cursor-pointer hover:bg-[#F7F9FC] ${
                    selected?.id === rt.id ? 'bg-teal-50/70' : ''
                  }`}
                >
                  <td className="px-4 py-3 font-semibold text-slate-900">{rt.name}</td>
                  <td className="px-4 py-3 text-slate-600">{rt.city}</td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-600">
                    {rt.distanceKm} km
                  </td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-500">
                    {rt.normalTimeMin} min
                  </td>
                  <td className="px-4 py-3 text-right font-mono font-semibold tabular-nums text-slate-900">
                    {rt.currentTimeMin} min
                  </td>
                  <td className={`px-4 py-3 font-semibold ${congestionColorClass(rt.congestion)}`}>
                    {rt.congestion}
                  </td>
                  <td className="px-4 py-3 text-slate-600">{rt.recommendedAlternate}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
