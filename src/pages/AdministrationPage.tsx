import { useState, type FormEvent } from 'react';
import { Plus } from 'lucide-react';
import type { AdminOperator, CameraFeed } from '../types/traffic';

interface AdministrationPageProps {
  cameras: CameraFeed[];
  operators: AdminOperator[];
  onAddCamera: (payload: {
    name: string;
    city: string;
    intersection: string;
    corridor: string;
  }) => Promise<void>;
  onUpdateCamera: (
    id: string,
    patch: Partial<Pick<CameraFeed, 'status' | 'signalMode'>>,
  ) => void;
}

export function AdministrationPage({
  cameras,
  operators,
  onAddCamera,
  onUpdateCamera,
}: AdministrationPageProps) {
  const [name, setName] = useState('');
  const [city, setCity] = useState('Vijayawada');
  const [intersection, setIntersection] = useState('');
  const [corridor, setCorridor] = useState('Urban Arterial');
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setSubmitting(true);
    try {
      await onAddCamera({
        name: name.trim(),
        city,
        intersection: intersection.trim() || name.trim(),
        corridor: corridor.trim() || 'Urban Arterial',
      });
      setName('');
      setIntersection('');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-display text-lg font-bold text-slate-900">
          Intersection &amp; camera registry
        </h2>
        <p className="mt-1 text-xs text-slate-500">
          Register camera nodes or update signal timing plans. Nodes show standby until connected
          to an authorized live feed.
        </p>
      </div>

      <form
        onSubmit={handleSubmit}
        className="panel-surface grid grid-cols-1 gap-3 rounded-xl p-5 md:grid-cols-12"
      >
        <input
          type="text"
          required
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Camera display name (e.g. Kanuru Crossings East)"
          className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 md:col-span-4"
        />
        <select
          value={city}
          onChange={(e) => setCity(e.target.value)}
          aria-label="City"
          className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800 md:col-span-2"
        >
          <option>Vijayawada</option>
          <option>Visakhapatnam</option>
          <option>Tirupati</option>
          <option>Guntur</option>
          <option>Kurnool</option>
          <option>Amaravati</option>
        </select>
        <input
          type="text"
          value={intersection}
          onChange={(e) => setIntersection(e.target.value)}
          placeholder="Intersection label"
          className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 md:col-span-2"
        />
        <input
          type="text"
          value={corridor}
          onChange={(e) => setCorridor(e.target.value)}
          placeholder="Corridor"
          className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 md:col-span-2"
        />
        <button
          type="submit"
          disabled={submitting || !name.trim()}
          className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-teal-600 px-3 py-2 text-xs font-semibold text-white hover:bg-teal-700 disabled:opacity-50 cursor-pointer md:col-span-2 whitespace-nowrap"
        >
          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Add Node</span>
        </button>
      </form>

      <div className="panel-surface overflow-hidden rounded-xl">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[700px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-[#EEF3F8] text-slate-600">
                <th className="px-4 py-3 font-semibold">Code</th>
                <th className="px-4 py-3 font-semibold">Camera & Intersection</th>
                <th className="px-4 py-3 font-semibold">City</th>
                <th className="px-4 py-3 font-semibold">Signal Plan</th>
                <th className="px-4 py-3 font-semibold">Status</th>
                <th className="px-4 py-3 text-right font-semibold">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {cameras.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                    No cameras registered yet. Add an intersection node above to begin.
                  </td>
                </tr>
              )}
              {cameras.map((cam) => (
                <tr key={cam.id} className="hover:bg-[#F7F9FC]">
                  <td className="px-4 py-3 font-mono font-semibold text-teal-700 whitespace-nowrap">
                    {cam.code}
                  </td>
                  <td className="px-4 py-3">
                    <div className="font-semibold text-slate-900">{cam.name}</div>
                    <div className="text-[11px] text-slate-500">{cam.intersection}</div>
                  </td>
                  <td className="px-4 py-3 text-slate-600 whitespace-nowrap">{cam.city}</td>
                  <td className="px-4 py-3 text-slate-700 whitespace-nowrap">{cam.signalMode}</td>
                  <td className="px-4 py-3 text-slate-700 whitespace-nowrap">{cam.status}</td>
                  <td className="px-4 py-3 text-right whitespace-nowrap">
                    <div className="inline-flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateCamera(cam.id, {
                            signalMode:
                              cam.signalMode === 'Adaptive Demo' ? 'Fixed Timing' : 'Adaptive Demo',
                          })
                        }
                        className="rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:border-blue-500/40 hover:text-blue-700 cursor-pointer"
                      >
                        Toggle Timing
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateCamera(cam.id, {
                            status: cam.status === 'Active' ? 'Standby' : 'Active',
                          })
                        }
                        className="rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:border-teal-500/40 hover:text-teal-700 cursor-pointer"
                      >
                        {cam.status === 'Active' ? 'Set Standby' : 'Activate'}
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="panel-surface overflow-hidden rounded-xl">
        <div className="border-b border-slate-200 px-5 py-3.5">
          <h3 className="font-display text-sm font-bold text-slate-900">
            Control-room roles &amp; operators
          </h3>
          <p className="text-[11px] text-slate-500">
            No external authentication directory or government accounts are connected.
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[560px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-[#EEF3F8] text-slate-600">
                <th className="px-4 py-2.5 font-semibold">Name</th>
                <th className="px-4 py-2.5 font-semibold">Role</th>
                <th className="px-4 py-2.5 font-semibold">Assigned City</th>
                <th className="px-4 py-2.5 font-semibold">Shift</th>
                <th className="px-4 py-2.5 font-semibold">Scope</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {operators.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-slate-500">
                    Waiting for live data — no operators configured yet.
                  </td>
                </tr>
              )}
              {operators.map((op) => (
                <tr key={op.id} className="hover:bg-[#F7F9FC]">
                  <td className="px-4 py-2.5 font-semibold text-slate-900">{op.name}</td>
                  <td className="px-4 py-2.5 text-slate-600">{op.role}</td>
                  <td className="px-4 py-2.5 text-slate-600">{op.assignedCity}</td>
                  <td className="px-4 py-2.5 text-slate-600">{op.shift}</td>
                  <td className="px-4 py-2.5 font-medium text-teal-700">{op.accessLevel}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
