import {
  INITIAL_ALERTS,
  INITIAL_CAMERAS,
  INITIAL_EMERGENCIES,
  INITIAL_HOURLY_FLOW,
  INITIAL_OPERATORS,
  INITIAL_ROUTES,
  INITIAL_VIOLATIONS,
} from '../data/demoData';
import type {
  AdminOperator,
  CameraFeed,
  DemoChallanRecord,
  DemoVehicleRecord,
  EmergencyCorridor,
  HourlyFlowPoint,
  OverviewPayload,
  SignalPhase,
  SmartRoute,
  ViolationCategory,
  ViolationRecord,
  ViolationReviewStatus,
} from '../types/traffic';
import type { AnalyticsRunConfig, StoredSimulationSession } from '../types/analytics';
import { DEMO_VEHICLE_REGISTRY, INITIAL_DEMO_CHALLANS } from '../data/demoVehicleRegistry';

async function safeJson<T>(url: string, init?: RequestInit, fallback?: () => T): Promise<T> {
  try {
    const res = await fetch(url, {
      ...init,
      headers: {
        'Content-Type': 'application/json',
        ...(init?.headers ?? {}),
      },
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    return (await res.json()) as T;
  } catch (err) {
    if (fallback) {
      return fallback();
    }
    throw err;
  }
}

export function fetchOverview(): Promise<OverviewPayload> {
  return safeJson<OverviewPayload>('/api/overview', undefined, () => {
    const active = INITIAL_CAMERAS.filter((c) => c.status === 'Active');
    const avgDensity = Math.round(
      active.reduce((a, b) => a + b.densityPercent, 0) / Math.max(1, active.length),
    );
    return {
      dataSource: 'SIMULATED_DEMO',
      generatedAt: new Date().toISOString(),
      summary: {
        totalVehiclesPerHour: active.reduce((a, b) => a + b.vehicleCountHour, 0),
        activeCameras: active.length,
        totalCameras: INITIAL_CAMERAS.length,
        avgWaitTimeSec: Math.round(
          active.reduce((a, b) => a + b.avgWaitSec, 0) / Math.max(1, active.length),
        ),
        avgDensityPercent: avgDensity,
        activeAlertsCount: INITIAL_ALERTS.filter((a) => a.status !== 'Resolved').length,
        congestionStatus: avgDensity >= 80 ? 'Congested' : avgDensity >= 60 ? 'Heavy' : avgDensity >= 45 ? 'Moderate' : 'Smooth',
        adaptiveDelayReductionPct: 0,
      },
      breakdown: active.reduce(
        (acc, c) => ({
          cars: acc.cars + c.breakdown.cars,
          motorcycles: acc.motorcycles + c.breakdown.motorcycles,
          autoRickshaws: acc.autoRickshaws + c.breakdown.autoRickshaws,
          buses: acc.buses + c.breakdown.buses,
          trucks: acc.trucks + c.breakdown.trucks,
        }),
        { cars: 0, motorcycles: 0, autoRickshaws: 0, buses: 0, trucks: 0 },
      ),
      hourlyFlow: INITIAL_HOURLY_FLOW,
      alerts: INITIAL_ALERTS,
      featuredCameraId: INITIAL_CAMERAS[0].id,
      cameras: INITIAL_CAMERAS,
    };
  });
}

export async function fetchCameras(): Promise<CameraFeed[]> {
  const data = await safeJson<{ cameras: CameraFeed[] }>('/api/cameras', undefined, () => ({
    cameras: INITIAL_CAMERAS,
  }));
  return data.cameras;
}

export async function createCamera(payload: {
  name: string;
  city: string;
  intersection: string;
  corridor: string;
}): Promise<CameraFeed> {
  const data = await safeJson<{ camera: CameraFeed }>(
    '/api/cameras',
    { method: 'POST', body: JSON.stringify(payload) },
  );
  return data.camera;
}

export async function updateCamera(
  id: string,
  patch: Partial<Pick<CameraFeed, 'status' | 'signalMode' | 'signalPhase'>>,
): Promise<CameraFeed> {
  const data = await safeJson<{ camera: CameraFeed }>(`/api/cameras/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(patch),
  });
  return data.camera;
}

export async function fetchDemoRegistry(): Promise<DemoVehicleRecord[]> {
  const data = await safeJson<{ vehicles: DemoVehicleRecord[] }>(
    '/api/demo-registry',
    undefined,
    () => ({ vehicles: DEMO_VEHICLE_REGISTRY }),
  );
  return data.vehicles;
}

export async function fetchViolations(): Promise<ViolationRecord[]> {
  const data = await safeJson<{ violations: ViolationRecord[] }>('/api/violations', undefined, () => ({
    violations: INITIAL_VIOLATIONS,
  }));
  return data.violations;
}

export async function createViolationEvent(payload: {
  type: ViolationCategory;
  demoVehicleId: string;
  cameraId: string;
  signalStateAtEvent?: SignalPhase;
  confidenceScore?: number;
  riderCount?: number;
  notes?: string;
  evidenceRef?: string;
  evidenceImageUrl?: string | null;
  evidenceFrameIndex?: number;
}): Promise<ViolationRecord> {
  const res = await fetch('/api/violations', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = (await res.json()) as { violation?: ViolationRecord; error?: string };
  if (!res.ok || !data.violation) {
    throw new Error(data.error || `HTTP ${res.status}`);
  }
  return data.violation;
}

export async function updateViolationStatus(
  id: string,
  reviewStatus: ViolationReviewStatus,
  meta?: { reviewedBy?: string; reviewerRemarks?: string },
): Promise<ViolationRecord> {
  const res = await fetch(`/api/violations/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      reviewStatus,
      reviewedBy: meta?.reviewedBy,
      reviewerRemarks: meta?.reviewerRemarks,
    }),
  });
  const data = (await res.json()) as { violation?: ViolationRecord; error?: string };
  if (!res.ok || !data.violation) {
    throw new Error(data.error || `HTTP ${res.status}`);
  }
  return data.violation;
}

export async function fetchDemoChallans(): Promise<DemoChallanRecord[]> {
  const data = await safeJson<{ challans: DemoChallanRecord[] }>(
    '/api/challans',
    undefined,
    () => ({ challans: INITIAL_DEMO_CHALLANS }),
  );
  return data.challans;
}

export async function createDemoChallan(payload: {
  violationId: string;
  issuedByOfficer?: string;
  remarks?: string;
}): Promise<{ challan: DemoChallanRecord; violation?: ViolationRecord; existing?: boolean }> {
  // Never swallow HTTP 409 (human-review-required guard) into a fake client fallback.
  const res = await fetch('/api/challans', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = (await res.json()) as {
    challan?: DemoChallanRecord;
    violation?: ViolationRecord;
    existing?: boolean;
    error?: string;
  };
  if (!res.ok || !data.challan) {
    throw new Error(data.error || `HTTP ${res.status}`);
  }
  return { challan: data.challan, violation: data.violation, existing: data.existing };
}

export async function updateDemoChallanStatus(
  challanId: string,
  status: DemoChallanRecord['status'],
): Promise<DemoChallanRecord> {
  const res = await fetch(`/api/challans/${encodeURIComponent(challanId)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ status }),
  });
  const data = (await res.json()) as { challan?: DemoChallanRecord; error?: string };
  if (!res.ok || !data.challan) {
    throw new Error(data.error || `HTTP ${res.status}`);
  }
  return data.challan;
}

export async function fetchEmergencies(): Promise<EmergencyCorridor[]> {
  const data = await safeJson<{ emergencies: EmergencyCorridor[] }>(
    '/api/emergencies',
    undefined,
    () => ({ emergencies: INITIAL_EMERGENCIES }),
  );
  return data.emergencies;
}

export async function createEmergencyEvent(payload: {
  category: 'Ambulance' | 'Police' | 'Fire and Rescue';
  incidentTitle: string;
  origin: string;
  destination: string;
  city?: string;
  routeKey: string;
  corridorNodes: string[];
  baselineEtaMin: number;
  greenCorridorEtaMin: number;
  queueCountAhead?: number;
}): Promise<EmergencyCorridor> {
  const res = await fetch('/api/emergencies', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = (await res.json()) as { emergency?: EmergencyCorridor; error?: string };
  if (!res.ok || !data.emergency) {
    throw new Error(data.error || `HTTP ${res.status}`);
  }
  return data.emergency;
}

export async function updateEmergencyStatus(
  id: string,
  status: EmergencyCorridor['status'],
): Promise<EmergencyCorridor> {
  const data = await safeJson<{ emergency: EmergencyCorridor }>(
    `/api/emergencies/${encodeURIComponent(id)}/status`,
    { method: 'POST', body: JSON.stringify({ status }) },
  );
  return data.emergency;
}

export async function fetchRoutes(): Promise<SmartRoute[]> {
  const data = await safeJson<{ routes: SmartRoute[] }>('/api/routes', undefined, () => ({
    routes: INITIAL_ROUTES,
  }));
  return data.routes;
}

export async function fetchAnalytics(): Promise<{ hourlyFlow: HourlyFlowPoint[]; cameras: CameraFeed[] }> {
  return safeJson('/api/analytics', undefined, () => ({
    hourlyFlow: INITIAL_HOURLY_FLOW,
    cameras: INITIAL_CAMERAS,
  }));
}

export interface AnalyticsSessionsResponse {
  source: 'STORED_SIMULATION';
  sessions: StoredSimulationSession[];
  emergencySummary: {
    totalLoggedEvents: number;
    byCategory: Record<'Ambulance' | 'Police' | 'Fire and Rescue', number>;
    byStatus: {
      active: number;
      paused: number;
      completed: number;
      ended: number;
      standby: number;
    };
  };
}

export async function fetchAnalyticsSessions(): Promise<AnalyticsSessionsResponse> {
  const res = await fetch('/api/analytics/sessions');
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`);
  }
  return (await res.json()) as AnalyticsSessionsResponse;
}

export async function createAnalyticsSession(
  config: AnalyticsRunConfig,
): Promise<StoredSimulationSession> {
  const res = await fetch('/api/analytics/sessions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(config),
  });
  const data = (await res.json()) as { session?: StoredSimulationSession; error?: string };
  if (!res.ok || !data.session) {
    throw new Error(data.error || `HTTP ${res.status}`);
  }
  return data.session;
}

export async function deleteAnalyticsSession(sessionId: string): Promise<void> {
  const res = await fetch(`/api/analytics/sessions/${encodeURIComponent(sessionId)}`, {
    method: 'DELETE',
  });
  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(data.error || `HTTP ${res.status}`);
  }
}

export async function fetchOperators(): Promise<AdminOperator[]> {
  const data = await safeJson<{ operators: AdminOperator[] }>('/api/operators', undefined, () => ({
    operators: INITIAL_OPERATORS,
  }));
  return data.operators;
}

export async function resetDemoData(): Promise<void> {
  await safeJson('/api/reset', { method: 'POST' }, () => ({ ok: true }));
}

export interface AiStatusResponse {
  configured: boolean;
  model: string;
  capabilities: string[];
}

export interface AiBriefingPayload {
  headline: string;
  congestionAssessment: string;
  topActions: string[];
  emergencyReadiness: string;
  expectedImpact: string;
}

export async function fetchAiStatus(): Promise<AiStatusResponse> {
  return safeJson<AiStatusResponse>('/api/ai/status', undefined, () => ({
    configured: false,
    model: 'gemini-helium',
    capabilities: [
      'Executive Traffic Command Briefing',
      'Adaptive Signal Timing Recommendations',
      'Emergency Green-Corridor Strategy Q&A',
      'Live Corridor Bottleneck Diagnostics',
    ],
  }));
}

export async function generateAiBriefing(
  context: Record<string, unknown>,
): Promise<{ briefing: AiBriefingPayload; generatedAt: string; model: string }> {
  const res = await fetch('/api/ai/briefing', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ context }),
  });
  const data = (await res.json()) as {
    briefing?: AiBriefingPayload;
    generatedAt?: string;
    model?: string;
    error?: string;
  };
  if (!res.ok || !data.briefing) {
    throw new Error(data.error || `HTTP ${res.status}`);
  }
  return {
    briefing: data.briefing,
    generatedAt: data.generatedAt ?? new Date().toISOString(),
    model: data.model ?? 'gemini-helium',
  };
}

export async function askAiAdvisor(
  question: string,
  context: Record<string, unknown>,
): Promise<{ answer: string; generatedAt: string; model: string }> {
  const res = await fetch('/api/ai/ask', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ question, context }),
  });
  const data = (await res.json()) as {
    answer?: string;
    generatedAt?: string;
    model?: string;
    error?: string;
  };
  if (!res.ok || !data.answer) {
    throw new Error(data.error || `HTTP ${res.status}`);
  }
  return {
    answer: data.answer,
    generatedAt: data.generatedAt ?? new Date().toISOString(),
    model: data.model ?? 'gemini-helium',
  };
}

