import { useEffect, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  ArrowUpRight,
  Loader2,
  Send,
  Sparkles,
} from 'lucide-react';
import {
  askAiAdvisor,
  fetchAiStatus,
  generateAiBriefing,
  type AiBriefingPayload,
  type AiStatusResponse,
} from '../../services/api';
import { useTrafficSimulation } from '../../context/TrafficSimulationContext';
import { useSound } from '../../context/SoundContext';

const QUICK_PROMPTS = [
  'Which intersection needs priority right now?',
  'How should we protect emergency vehicles in peak rush?',
  'Compare adaptive vs fixed timing from current runs.',
];

export function AiTrafficBriefing({
  onNotify,
}: {
  onNotify?: (msg: string, tone?: 'info' | 'success') => void;
}) {
  const sim = useTrafficSimulation();
  const sound = useSound();
  const [status, setStatus] = useState<AiStatusResponse | null>(null);
  const [briefing, setBriefing] = useState<AiBriefingPayload | null>(null);
  const [briefingLoading, setBriefingLoading] = useState(false);
  const [briefingError, setBriefingError] = useState<string | null>(null);
  const [question, setQuestion] = useState('');
  const [answer, setAnswer] = useState<string | null>(null);
  const [askLoading, setAskLoading] = useState(false);
  const [askError, setAskError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void fetchAiStatus().then((res) => {
      if (active) setStatus(res);
    });
    return () => {
      active = false;
    };
  }, []);

  const buildContext = () => ({
    simTimeSec: Number(sim.metrics.simTimeSec.toFixed(1)),
    runState: sim.runState,
    signalMode: sim.signalMode,
    activeVehicles: sim.metrics.activeVehicles,
    queuedVehicles: sim.metrics.queuedVehicles,
    avgWaitSec: sim.metrics.avgWaitSec,
    throughputPerHour: sim.metrics.throughputPerHour,
    activeEmergencyCount: sim.metrics.activeEmergencyCount,
    adaptiveMeanWaitReductionPct: sim.adaptiveMeanWaitReductionPct,
    intersections: {
      INT_A: {
        nsPhase: sim.metrics.intersections.INT_A.nsPhase,
        ewPhase: sim.metrics.intersections.INT_A.ewPhase,
      },
      INT_B: {
        nsPhase: sim.metrics.intersections.INT_B.nsPhase,
        ewPhase: sim.metrics.intersections.INT_B.ewPhase,
      },
    },
  });

  const handleGenerateBriefing = async () => {
    setBriefingLoading(true);
    setBriefingError(null);
    sound.play('aiProcess');
    try {
      const res = await generateAiBriefing(buildContext());
      setBriefing(res.briefing);
      sound.play('success');
      onNotify?.('AI Traffic Briefing generated from live corridor metrics.', 'success');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to generate AI briefing.';
      setBriefingError(msg);
      sound.play('error');
    } finally {
      setBriefingLoading(false);
    }
  };

  const submitQuestion = async (text: string) => {
    const clean = text.trim();
    if (clean.length < 3) return;
    setAskLoading(true);
    setAskError(null);
    sound.play('aiProcess');
    try {
      const res = await askAiAdvisor(clean, buildContext());
      setAnswer(res.answer);
      sound.play('success');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to reach AI advisor.';
      setAskError(msg);
      sound.play('error');
    } finally {
      setAskLoading(false);
    }
  };

  const handleAskSubmit = (e: FormEvent) => {
    e.preventDefault();
    void submitQuestion(question);
  };

  const configured = status?.configured ?? false;

  return (
    <section className="panel-surface rounded-xl p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-gradient-to-br from-teal-600 to-blue-600 text-white shadow-xs">
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            </span>
            <h2 className="font-display text-base font-bold text-slate-900">
              AI Traffic Operations Advisor
            </h2>
          </div>
          <p className="mt-1 text-xs text-slate-500">
            Live executive briefings and corridor Q&amp;A grounded in your active simulation and
            signal comparison metrics.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void handleGenerateBriefing()}
          disabled={briefingLoading || !configured}
          className="inline-flex items-center gap-2 rounded-lg bg-gradient-to-r from-teal-600 to-blue-600 px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition-opacity hover:opacity-95 disabled:opacity-50 cursor-pointer whitespace-nowrap"
        >
          {briefingLoading ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
          ) : (
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
          )}
          <span>{briefingLoading ? 'Analyzing...' : 'Generate AI Briefing'}</span>
        </button>
      </div>

      {status && !configured && (
        <div className="mt-4 flex items-start gap-2.5 rounded-lg border border-blue-200 bg-blue-50/70 px-3.5 py-2.5 text-xs text-blue-900">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-blue-600" aria-hidden="true" />
          <div>
            <span className="font-semibold">Ready for your Gemini API key.</span> Once{' '}
            <strong>GEMINI_API_KEY</strong> is set in your environment, this advisor automatically
            unlocks live executive briefings, signal timing diagnostics, and operator Q&amp;A.
          </div>
        </div>
      )}

      {briefingError && (
        <div className="mt-3 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs text-rose-800">
          {briefingError}
        </div>
      )}

      {briefing && (
        <div className="mt-4 space-y-3 rounded-lg border border-teal-200/70 bg-gradient-to-br from-teal-50/50 via-white to-blue-50/40 p-4 text-xs">
          <div className="font-display text-sm font-bold text-slate-900">{briefing.headline}</div>
          <p className="leading-relaxed text-slate-700">{briefing.congestionAssessment}</p>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <div>
              <div className="font-semibold text-teal-800">Priority actions</div>
              <ul className="mt-1 space-y-1 text-slate-700">
                {(Array.isArray(briefing.topActions) ? briefing.topActions : []).slice(0, 3).map((act, i) => (
                  <li key={i} className="flex items-start gap-1.5">
                    <ArrowUpRight className="mt-0.5 h-3.5 w-3.5 shrink-0 text-teal-600" aria-hidden="true" />
                    <span>{act}</span>
                  </li>
                ))}
              </ul>
            </div>
            <div className="space-y-2">
              <div>
                <div className="font-semibold text-blue-800">Emergency readiness</div>
                <p className="mt-0.5 leading-relaxed text-slate-700">{briefing.emergencyReadiness}</p>
              </div>
              <div>
                <div className="font-semibold text-slate-800">Expected impact</div>
                <p className="mt-0.5 leading-relaxed text-slate-700">{briefing.expectedImpact}</p>
              </div>
            </div>
          </div>
        </div>
      )}

      <form onSubmit={handleAskSubmit} className="mt-4 flex flex-wrap items-center gap-2">
        <input
          type="text"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          disabled={!configured || askLoading}
          placeholder={
            configured
              ? 'Ask about congestion, signal timing, or emergency corridors...'
              : 'Set GEMINI_API_KEY in your environment to ask live questions...'
          }
          className="min-w-[220px] flex-1 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800 placeholder:text-slate-400 focus:border-teal-500 focus:outline-none disabled:bg-slate-50"
        />
        <button
          type="submit"
          disabled={!configured || askLoading || question.trim().length < 3}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition-colors hover:border-teal-500/50 hover:text-teal-700 disabled:opacity-50 cursor-pointer whitespace-nowrap"
        >
          {askLoading ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
          ) : (
            <Send className="h-3.5 w-3.5" aria-hidden="true" />
          )}
          <span>Ask Advisor</span>
        </button>
      </form>

      {configured && (
        <div className="mt-2.5 flex flex-wrap gap-1.5">
          {QUICK_PROMPTS.map((q) => (
            <button
              key={q}
              type="button"
              onClick={() => {
                setQuestion(q);
                void submitQuestion(q);
              }}
              className="rounded-md border border-slate-200 bg-[#F7F9FC] px-2.5 py-1 text-[11px] font-medium text-slate-600 transition-colors hover:border-teal-500/40 hover:bg-teal-50 hover:text-teal-800 cursor-pointer"
            >
              {q}
            </button>
          ))}
        </div>
      )}

      {askError && (
        <div className="mt-3 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs text-rose-800">
          {askError}
        </div>
      )}

      {answer && (
        <div className="mt-3 rounded-lg border border-slate-200 bg-[#F7F9FC] px-3.5 py-2.5 text-xs leading-relaxed text-slate-700">
          {answer}
        </div>
      )}
    </section>
  );
}
