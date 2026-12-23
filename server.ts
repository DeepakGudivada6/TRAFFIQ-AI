import 'dotenv/config';
import express from 'express';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { registerGeminiRoutes } from './src/server/geminiRoutes.ts';
import { registerAuthRoutes } from './src/server/authRoutes.ts';
import {
  INITIAL_ALERTS,
  INITIAL_CAMERAS,
  INITIAL_EMERGENCIES,
  INITIAL_HOURLY_FLOW,
  INITIAL_OPERATORS,
  INITIAL_ROUTES,
  INITIAL_VIOLATIONS,
} from './src/data/demoData.ts';
import {
  DEMO_FINE_SCHEDULE_INR,
  DEMO_PRIVACY_DISCLAIMER,
  DEMO_VEHICLE_REGISTRY,
  INITIAL_DEMO_CHALLANS,
} from './src/data/demoVehicleRegistry.ts';
import type {
  CameraFeed,
  CongestionLevel,
  DemoChallanRecord,
  EmergencyCorridor,
  OverviewPayload,
  ViolationCategory,
  ViolationRecord,
  ViolationReviewStatus,
} from './src/types/traffic.ts';
import type { StoredSimulationSession } from './src/types/analytics.ts';
import {
  ANALYTICS_SCENARIO_CATALOG,
  runAndRecordAnalyticsSession,
} from './src/simulation/analyticsEngine.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const isProd = process.env.NODE_ENV === 'production';
const IS_DEMO_MODE =
  (process.env.APP_MODE ?? '').toLowerCase() === 'demo' ||
  (process.env.ENABLE_DEMO_DATA ?? '').toLowerCase() === 'true';
const MAX_CV_UPLOAD_BYTES = 100 * 1024 * 1024; // 100 MB
const SAMPLE_VIDEOS_DIR = path.resolve(__dirname, 'public', 'videos');
const SAFE_MP4_NAME_RE = /^[a-zA-Z0-9._-]+\.mp4$/i;

function isCvServiceUrlConfigured(): boolean {
  return Boolean((process.env.CV_SERVICE_URL ?? '').trim());
}

function getCvApiKeyHeaders(): Record<string, string> {
  const key = (process.env.CV_API_KEY ?? '').trim();
  return key ? { 'X-CV-API-Key': key } : {};
}

function getCvServiceBaseUrl(): string {
  const raw = (process.env.CV_SERVICE_URL ?? '').trim();
  if (!raw) return 'http://127.0.0.1:8001';
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return 'http://127.0.0.1:8001';
    }
    const cleanPath = parsed.pathname.replace(/\/+$/, '');
    return `${parsed.origin}${cleanPath}`;
  } catch {
    return 'http://127.0.0.1:8001';
  }
}

const SAFE_JOB_ID_RE = /^[a-f0-9]{12,32}$/;
const SAFE_PLATE_FILE_RE = /^plate_[0-9]{4,}\.jpg$/;

function rewriteCvResultUrls(payload: unknown): unknown {
  if (!payload || typeof payload !== 'object') return payload;
  const obj = payload as Record<string, unknown>;
  const processedVideo = obj.processedVideo as Record<string, unknown> | undefined;
  if (processedVideo && typeof processedVideo === 'object') {
    if (typeof processedVideo.url === 'string' && processedVideo.url.startsWith('/jobs/')) {
      processedVideo.url = `/api/cv${processedVideo.url}`;
    }
    if (typeof processedVideo.originalUrl === 'string' && processedVideo.originalUrl.startsWith('/jobs/')) {
      processedVideo.originalUrl = `/api/cv${processedVideo.originalUrl}`;
    }
  }
  const plateResults = obj.plateResults;
  if (Array.isArray(plateResults)) {
    for (const item of plateResults) {
      if (item && typeof item === 'object') {
        const rec = item as Record<string, unknown>;
        if (typeof rec.cropUrl === 'string' && rec.cropUrl.startsWith('/jobs/')) {
          rec.cropUrl = `/api/cv${rec.cropUrl}`;
        }
      }
    }
  }
  return obj;
}

const OFFICIAL_MODELS_FALLBACK = [
  {
    filename: 'yolo11n.pt',
    label: 'YOLO11n (Recommended · Fast, Accurate)',
    size: '~5.4 MB',
    url: 'https://github.com/ultralytics/assets/releases/download/v8.3.0/yolo11n.pt',
    cli: 'curl -L -o cv_service/models/yolo11n.pt https://github.com/ultralytics/assets/releases/download/v8.3.0/yolo11n.pt',
  },
  {
    filename: 'yolov8n.pt',
    label: 'YOLOv8n (Lightweight Baseline)',
    size: '~6.2 MB',
    url: 'https://github.com/ultralytics/assets/releases/download/v8.2.0/yolov8n.pt',
    cli: 'curl -L -o cv_service/models/yolov8n.pt https://github.com/ultralytics/assets/releases/download/v8.2.0/yolov8n.pt',
  },
  {
    filename: 'yolo11s.pt',
    label: 'YOLO11s (Higher Accuracy · Best on GPU/Fast CPU)',
    size: '~18.4 MB',
    url: 'https://github.com/ultralytics/assets/releases/download/v8.3.0/yolo11s.pt',
    cli: 'curl -L -o cv_service/models/yolo11s.pt https://github.com/ultralytics/assets/releases/download/v8.3.0/yolo11s.pt',
  },
];

function sanitizeCvFilename(raw: string): string {
  const base = path.basename(raw || 'uploaded.mp4').replace(/[^a-zA-Z0-9._-]+/g, '_').replace(/^[._]+/, '');
  const withExt = base.toLowerCase().endsWith('.mp4') ? base : `${base || 'video'}.mp4`;
  return withExt.slice(0, 100);
}

function isMp4MagicValid(buf: Buffer): boolean {
  return buf.length >= 12 && buf.subarray(4, 8).toString('ascii') === 'ftyp';
}

function clampParam(raw: unknown, fallback: number, min: number, max: number): number {
  const n = typeof raw === 'string' || typeof raw === 'number' ? Number(raw) : fallback;
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function resolveSafeSampleVideo(filename: string): string | null {
  if (!SAFE_MP4_NAME_RE.test(filename)) return null;
  const resolved = path.resolve(SAMPLE_VIDEOS_DIR, filename);
  if (!resolved.startsWith(SAMPLE_VIDEOS_DIR + path.sep)) return null;
  if (!fs.existsSync(resolved)) return null;
  try {
    const realRoot = fs.realpathSync(SAMPLE_VIDEOS_DIR);
    const realTarget = fs.realpathSync(resolved);
    if (!realTarget.startsWith(realRoot + path.sep)) return null;
    const stat = fs.statSync(realTarget);
    if (!stat.isFile() || stat.size > MAX_CV_UPLOAD_BYTES) return null;
    return realTarget;
  } catch {
    return null;
  }
}

async function forwardMp4ToCvService(
  videoBytes: Buffer,
  filename: string,
  params: { conf: number; lineY: number; sampleFps: number; maxFrames: number; enablePlates?: boolean },
  endpoint: '/analyze' | '/jobs' = '/analyze',
) {
  const baseUrl = getCvServiceBaseUrl();
  const form = new FormData();
  const safeName = sanitizeCvFilename(filename);
  form.append('video', new Blob([new Uint8Array(videoBytes)], { type: 'video/mp4' }), safeName);
  form.append('conf', String(params.conf));
  form.append('line_y', String(params.lineY));
  form.append('sample_fps', String(params.sampleFps));
  form.append('max_frames', String(params.maxFrames));
  form.append('enable_plates', params.enablePlates === false ? 'false' : 'true');

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), endpoint === '/jobs' ? 60_000 : 180_000);
  try {
    const upstream = await fetch(`${baseUrl}${endpoint}`, {
      method: 'POST',
      headers: getCvApiKeyHeaders(),
      body: form,
      signal: controller.signal,
    });
    const text = await upstream.text();
    let json: unknown = null;
    try {
      json = JSON.parse(text);
    } catch {
      json = { error: text || `CV backend returned HTTP ${upstream.status}` };
    }
    return { status: upstream.status, body: rewriteCvResultUrls(json) };
  } finally {
    clearTimeout(timer);
  }
}

// Default production state starts empty (no fictional violations, challans, or fabricated counts).
// Set APP_MODE=demo (or ENABLE_DEMO_DATA=true) only when you explicitly want seeded sample data.
let cameras: CameraFeed[] = IS_DEMO_MODE
  ? INITIAL_CAMERAS.map((c) => ({ ...c, breakdown: { ...c.breakdown } }))
  : [];
let alerts = IS_DEMO_MODE ? INITIAL_ALERTS.map((a) => ({ ...a })) : [];
let violations: ViolationRecord[] = IS_DEMO_MODE ? INITIAL_VIOLATIONS.map((v) => ({ ...v })) : [];
let demoChallans: DemoChallanRecord[] = IS_DEMO_MODE
  ? INITIAL_DEMO_CHALLANS.map((c) => ({ ...c }))
  : [];
let emergencies: EmergencyCorridor[] = IS_DEMO_MODE
  ? INITIAL_EMERGENCIES.map((e) => ({ ...e, corridorNodes: [...e.corridorNodes] }))
  : [];
const routes = IS_DEMO_MODE ? INITIAL_ROUTES.map((r) => ({ ...r })) : [];
const operators = IS_DEMO_MODE ? INITIAL_OPERATORS.map((o) => ({ ...o })) : [];

// Persistent local store for user-executed simulation session results
const ANALYTICS_DATA_DIR = path.resolve(__dirname, 'data');
const ANALYTICS_STORE_PATH = path.resolve(ANALYTICS_DATA_DIR, 'analytics_sessions.json');

function seedDefaultAnalyticsSessions(): StoredSimulationSession[] {
  const seeded = ANALYTICS_SCENARIO_CATALOG.map((cfg) => runAndRecordAnalyticsSession(cfg));
  try {
    fs.mkdirSync(ANALYTICS_DATA_DIR, { recursive: true });
    fs.writeFileSync(ANALYTICS_STORE_PATH, JSON.stringify(seeded, null, 2), 'utf8');
  } catch (err) {
    console.warn('Could not persist analytics_sessions.json:', err);
  }
  return seeded;
}

function loadAnalyticsSessions(): StoredSimulationSession[] {
  try {
    if (fs.existsSync(ANALYTICS_STORE_PATH)) {
      const raw = fs.readFileSync(ANALYTICS_STORE_PATH, 'utf8');
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        const filtered = IS_DEMO_MODE
          ? parsed
          : parsed.filter((s) => s && !s.isSeededBaseline);
        if (filtered.length > 0 && filtered[0]?.sessionId && filtered[0]?.adaptive) {
          return filtered as StoredSimulationSession[];
        }
      }
    }
  } catch (err) {
    console.warn('Failed reading analytics_sessions.json:', err);
  }
  return IS_DEMO_MODE ? seedDefaultAnalyticsSessions() : [];
}

function saveAnalyticsSessions(sessions: StoredSimulationSession[]): void {
  try {
    fs.mkdirSync(ANALYTICS_DATA_DIR, { recursive: true });
    fs.writeFileSync(ANALYTICS_STORE_PATH, JSON.stringify(sessions, null, 2), 'utf8');
  } catch (err) {
    console.warn('Failed writing analytics_sessions.json:', err);
  }
}

let analyticsSessions: StoredSimulationSession[] = loadAnalyticsSessions();

function deriveCongestion(density: number): CongestionLevel {
  if (density >= 80) return 'Congested';
  if (density >= 60) return 'Heavy';
  if (density >= 45) return 'Moderate';
  return 'Smooth';
}

function buildOverview(): OverviewPayload {
  const activeCameras = cameras.filter((c) => c.status === 'Active');
  const sumVehicles = activeCameras.reduce((acc, c) => acc + c.vehicleCountHour, 0);
  const avgWait = activeCameras.length
    ? Math.round(activeCameras.reduce((acc, c) => acc + c.avgWaitSec, 0) / activeCameras.length)
    : 0;
  const avgDensity = activeCameras.length
    ? Math.round(activeCameras.reduce((acc, c) => acc + c.densityPercent, 0) / activeCameras.length)
    : 0;

  const breakdown = activeCameras.reduce(
    (acc, c) => ({
      cars: acc.cars + c.breakdown.cars,
      motorcycles: acc.motorcycles + c.breakdown.motorcycles,
      autoRickshaws: acc.autoRickshaws + c.breakdown.autoRickshaws,
      buses: acc.buses + c.breakdown.buses,
      trucks: acc.trucks + c.breakdown.trucks,
    }),
    { cars: 0, motorcycles: 0, autoRickshaws: 0, buses: 0, trucks: 0 },
  );

  const openAlerts = alerts.filter((a) => a.status !== 'Resolved').length;

  const waitChanges = analyticsSessions
    .map((s) => s.comparison.find((m) => m.id === 'avg_vehicle_wait')?.pctChange)
    .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
  const adaptiveDelayReductionPct = waitChanges.length
    ? Number((waitChanges.reduce((a, b) => a + b, 0) / waitChanges.length).toFixed(1))
    : 0;

  return {
    dataSource: IS_DEMO_MODE ? 'SIMULATED_DEMO' : 'LIVE_BACKEND',
    mode: IS_DEMO_MODE ? 'DEMO' : 'LIVE',
    dataAvailable: activeCameras.length > 0,
    generatedAt: new Date().toISOString(),
    summary: {
      totalVehiclesPerHour: sumVehicles,
      activeCameras: activeCameras.length,
      totalCameras: cameras.length,
      avgWaitTimeSec: avgWait,
      avgDensityPercent: avgDensity,
      activeAlertsCount: openAlerts,
      congestionStatus: deriveCongestion(avgDensity),
      adaptiveDelayReductionPct,
    },
    breakdown,
    hourlyFlow: IS_DEMO_MODE ? INITIAL_HOURLY_FLOW : [],
    alerts,
    featuredCameraId: cameras[0]?.id ?? null,
    cameras,
  };
}

function escapeCsvCell(val: string | number): string {
  let str = String(val);
  if (
    typeof val !== 'number' &&
    /^[=+\-@\t\r]/.test(str) &&
    !/^[+-]?\d+(\.\d+)?%?$/.test(str)
  ) {
    str = `'${str}`;
  }
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '3mb' }));

  async function fetchCvUpstream(
    url: string,
    init: RequestInit = {},
    timeoutMs = 15_000,
  ): Promise<globalThis.Response> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      return await fetch(url, { ...init, signal: controller.signal });
    } finally {
      clearTimeout(timer);
    }
  }

  async function readJsonSafe(
    upstream: globalThis.Response,
  ): Promise<unknown> {
    const text = await upstream.text();
    try {
      return JSON.parse(text);
    } catch {
      return { error: text || `CV backend returned HTTP ${upstream.status}` };
    }
  }

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      mode: IS_DEMO_MODE ? 'DEMO' : 'LIVE',
      cvServiceConfigured: isCvServiceUrlConfigured(),
      cctvConnected: false,
      governmentRegistryConnected: false,
      timestamp: new Date().toISOString(),
    });
  });

  registerAuthRoutes(app, IS_DEMO_MODE);

  app.get('/api/overview', (_req, res) => {
    res.json(buildOverview());
  });

  registerGeminiRoutes(app, () => {
    const ov = buildOverview();
    return {
      summary: ov.summary,
      breakdown: ov.breakdown,
      activeEmergencies: emergencies
        .filter((e) => e.status === 'Active Simulation')
        .map((e) => ({
          unitCode: e.unitCode,
          category: e.category ?? e.unitType,
          origin: e.origin,
          destination: e.destination,
          baselineEtaMin: e.baselineEtaMin,
          greenCorridorEtaMin: e.greenCorridorEtaMin,
        })),
      openAlerts: ov.alerts
        .filter((a) => a.status !== 'Resolved')
        .slice(0, 6)
        .map((a) => ({ title: a.title, location: a.location, severity: a.severity })),
      topCongestedCameras: cameras
        .filter((c) => c.status === 'Active')
        .sort((a, b) => b.densityPercent - a.densityPercent)
        .slice(0, 4)
        .map((c) => ({
          code: c.code,
          intersection: c.intersection,
          densityPercent: c.densityPercent,
          avgWaitSec: c.avgWaitSec,
          signalPhase: c.signalPhase,
          signalMode: c.signalMode,
        })),
      storedSessionCount: analyticsSessions.length,
    };
  });

  app.get('/api/cameras', (_req, res) => {
    res.json({ dataSource: IS_DEMO_MODE ? 'SIMULATED_DEMO' : 'LIVE_BACKEND', cameras });
  });

  app.post('/api/cameras', (req, res) => {
    const body = req.body ?? {};
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    const city = typeof body.city === 'string' ? body.city.trim() : 'Vijayawada';
    const intersection =
      typeof body.intersection === 'string' ? body.intersection.trim() : name;
    const corridor = typeof body.corridor === 'string' ? body.corridor.trim() : 'Urban Arterial';

    if (!name || name.length > 80) {
      res.status(400).json({ error: 'Please provide a valid camera name (1-80 characters).' });
      return;
    }

    const codePrefix = city.slice(0, 3).toUpperCase().replace(/[^A-Z]/g, 'X');
    const newCam: CameraFeed = {
      id: `cam-custom-${Date.now()}`,
      name,
      code: `${codePrefix}-SM-${String(cameras.length + 1).padStart(2, '0')}`,
      city,
      intersection: intersection || name,
      corridor,
      status: IS_DEMO_MODE ? 'Active' : 'Standby',
      densityPercent: 0,
      congestion: 'Smooth',
      avgWaitSec: 0,
      vehicleCountHour: 0,
      signalPhase: 'RED',
      signalRemainingSec: 0,
      signalMode: 'Adaptive Demo',
      resolution: '—',
      fps: 0,
      imageKey: 'benz_circle',
      breakdown: {
        cars: 0,
        motorcycles: 0,
        autoRickshaws: 0,
        buses: 0,
        trucks: 0,
      },
      demoBoxes: [],
      lastUpdated: 'Waiting for live feed',
      dataSource: IS_DEMO_MODE ? 'SIMULATED_DEMO' : 'AWAITING_FEED',
    };

    cameras = [...cameras, newCam];
    res.status(201).json({ camera: newCam, dataSource: newCam.dataSource });
  });

  app.patch('/api/cameras/:id', (req, res) => {
    const id = req.params.id;
    const idx = cameras.findIndex((c) => c.id === id);
    if (idx === -1) {
      res.status(404).json({ error: 'Camera not found.' });
      return;
    }

    const body = req.body ?? {};
    const current = cameras[idx];
    const nextStatus =
      body.status === 'Active' || body.status === 'Maintenance' || body.status === 'Standby'
        ? body.status
        : current.status;
    const nextSignalMode =
      body.signalMode === 'Adaptive Demo' || body.signalMode === 'Fixed Timing'
        ? body.signalMode
        : current.signalMode;
    const nextPhase =
      body.signalPhase === 'GREEN' || body.signalPhase === 'AMBER' || body.signalPhase === 'RED'
        ? body.signalPhase
        : current.signalPhase;

    cameras[idx] = {
      ...current,
      status: nextStatus,
      signalMode: nextSignalMode,
      signalPhase: nextPhase,
      lastUpdated: 'Updated just now (simulated)',
    };

    res.json({ camera: cameras[idx], dataSource: 'SIMULATED_DEMO' });
  });

  app.get('/api/demo-registry', (_req, res) => {
    res.json({
      dataSource: IS_DEMO_MODE ? 'DEMO_DATA' : 'LIVE_BACKEND',
      disclaimer: DEMO_PRIVACY_DISCLAIMER,
      vehicles: IS_DEMO_MODE ? DEMO_VEHICLE_REGISTRY : [],
    });
  });

  app.get('/api/violations', (_req, res) => {
    res.json({
      dataSource: IS_DEMO_MODE ? 'DEMO_DATA' : 'LIVE_BACKEND',
      disclaimer: DEMO_PRIVACY_DISCLAIMER,
      violations,
    });
  });

  const ALLOWED_VIO_CATEGORIES = new Set<ViolationCategory>([
    'Red Signal Jump',
    'Stop Line Breach',
    'Missing Helmet',
    'Possible Triple-Riding',
    'Wrong-Way Movement',
    'Wrong Lane',
    'Overspeed Alert',
  ]);
  const ALLOWED_REVIEW_STATUSES = new Set<ViolationReviewStatus>([
    'Pending Review',
    'Needs Evidence',
    'Verified Demo',
    'Dismissed',
  ]);

  app.post('/api/violations', (req, res) => {
    const body = req.body ?? {};
    const type = typeof body.type === 'string' && ALLOWED_VIO_CATEGORIES.has(body.type as ViolationCategory)
      ? (body.type as ViolationCategory)
      : null;
    if (!type) {
      res.status(400).json({ error: 'Invalid violation category.' });
      return;
    }

    const demoVehicleId =
      typeof body.demoVehicleId === 'string' && /^DEMO-[A-Z0-9-]+$/i.test(body.demoVehicleId.trim())
        ? body.demoVehicleId.trim().toUpperCase().slice(0, 24)
        : typeof body.demoVehicleId === 'string' && body.demoVehicleId.trim().length >= 3
          ? body.demoVehicleId.trim().toUpperCase().slice(0, 24)
          : IS_DEMO_MODE
            ? DEMO_VEHICLE_REGISTRY[0].demoRegId
            : '';
    if (!demoVehicleId) {
      res.status(400).json({ error: 'Vehicle identifier is required.' });
      return;
    }
    const regMatch = IS_DEMO_MODE
      ? DEMO_VEHICLE_REGISTRY.find((r) => r.demoRegId === demoVehicleId)
      : undefined;
    const camMatch = cameras.find((c) => c.id === body.cameraId) ?? cameras[0];
    const now = new Date();
    const seq = violations.length + 151;
    const dateStr = now.toISOString().slice(0, 10);
    const timeStr = now.toTimeString().slice(0, 8);
    const conf =
      typeof body.confidenceScore === 'number' && Number.isFinite(body.confidenceScore)
        ? Math.max(0.1, Math.min(0.99, Number(body.confidenceScore.toFixed(2))))
        : 0.75;
    const sigState =
      body.signalStateAtEvent === 'RED' || body.signalStateAtEvent === 'AMBER' || body.signalStateAtEvent === 'GREEN'
        ? body.signalStateAtEvent
        : camMatch?.signalPhase ?? 'RED';
    const sev =
      type === 'Red Signal Jump' || type === 'Wrong-Way Movement' || type === 'Overspeed Alert'
        ? 'High'
        : type === 'Missing Helmet' || type === 'Possible Triple-Riding'
          ? 'Medium'
          : 'Low';

    const safeEvidenceUrl =
      typeof body.evidenceImageUrl === 'string' && body.evidenceImageUrl.startsWith('data:image/jpeg;base64,')
        ? body.evidenceImageUrl.slice(0, 2_000_000)
        : null;

    const record: ViolationRecord = {
      id: `vio-${Date.now()}`,
      referenceCode: `DEMO-V-2026-0${seq}`,
      demoVehicleId,
      vehicleClass: regMatch?.vehicleClass ?? (typeof body.vehicleClass === 'string' ? body.vehicleClass : 'Car'),
      type,
      cameraId: camMatch?.id ?? 'cam-vja-01',
      cameraCode: camMatch?.code ?? 'DEMO-CAM',
      location: camMatch?.intersection ?? 'Demo Intersection',
      city: camMatch?.city ?? 'Vijayawada',
      date: dateStr,
      timestamp: timeStr,
      severity: sev,
      // SAFETY/ETHICS RULE: Every newly recorded AI-assisted event ALWAYS starts Pending Review
      reviewStatus: 'Pending Review',
      suggestedFineInr: DEMO_FINE_SCHEDULE_INR[type],
      notes:
        typeof body.notes === 'string' && body.notes.trim()
          ? body.notes.trim().slice(0, 320)
          : 'DEMO DATA: Logged for manual officer review. No automated penalty applied.',
      evidenceRef:
        typeof body.evidenceRef === 'string' && body.evidenceRef.trim()
          ? body.evidenceRef.trim().slice(0, 48)
          : `EVD-${camMatch?.code ?? 'DEMO'}-F${String(Math.floor(Math.random() * 9000) + 100)}`,
      evidenceFrameIndex:
        typeof body.evidenceFrameIndex === 'number' ? Math.max(0, Math.round(body.evidenceFrameIndex)) : undefined,
      evidenceImageUrl: safeEvidenceUrl,
      evidenceType: safeEvidenceUrl ? 'LOCAL_CV_FRAME' : 'SNAPSHOT_DEMO',
      signalStateAtEvent: sigState,
      confidenceScore: conf,
      riderCount:
        typeof body.riderCount === 'number' ? Math.max(1, Math.min(6, Math.round(body.riderCount))) : undefined,
      helmetStatus:
        type === 'Missing Helmet'
          ? 'Possible Missing (Review)'
          : type === 'Possible Triple-Riding'
            ? 'Model Not Installed'
            : 'Not Applicable',
      requiresHumanReview: true,
      dataSource: safeEvidenceUrl ? 'LOCAL_CV_REVIEW' : 'DEMO_DATA',
    };

    violations = [record, ...violations];
    res.status(201).json({ violation: record, dataSource: record.dataSource });
  });

  app.patch('/api/violations/:id', (req, res) => {
    const idx = violations.findIndex((v) => v.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Violation record not found.' });
      return;
    }
    const nextStatus = req.body?.reviewStatus;
    if (typeof nextStatus !== 'string' || !ALLOWED_REVIEW_STATUSES.has(nextStatus as ViolationReviewStatus)) {
      res.status(400).json({ error: 'Invalid review status.' });
      return;
    }
    const reviewedBy =
      typeof req.body?.reviewedBy === 'string' && req.body.reviewedBy.trim()
        ? req.body.reviewedBy.trim().slice(0, 80)
        : 'Demo Traffic Officer (Authorized Reviewer)';
    const reviewerRemarks =
      typeof req.body?.reviewerRemarks === 'string'
        ? req.body.reviewerRemarks.trim().slice(0, 320)
        : violations[idx].reviewerRemarks;

    violations[idx] = {
      ...violations[idx],
      reviewStatus: nextStatus as ViolationReviewStatus,
      reviewedBy,
      reviewedAt: `${new Date().toISOString().slice(0, 10)} ${new Date().toTimeString().slice(0, 8)} IST`,
      reviewerRemarks,
    };
    res.json({ violation: violations[idx], dataSource: 'DEMO_DATA' });
  });

  app.get('/api/challans', (_req, res) => {
    res.json({
      dataSource: IS_DEMO_MODE ? 'DEMO_DATA' : 'LIVE_BACKEND',
      disclaimer: DEMO_PRIVACY_DISCLAIMER,
      challans: demoChallans,
    });
  });

  app.post('/api/challans', (req, res) => {
    const violationId = typeof req.body?.violationId === 'string' ? req.body.violationId : '';
    const vIdx = violations.findIndex((v) => v.id === violationId);
    if (vIdx === -1) {
      res.status(404).json({ error: 'Referenced violation record not found.' });
      return;
    }
    const v = violations[vIdx];

    // MANDATORY HUMAN-IN-THE-LOOP GUARD: Refuse to generate a demo challan for unreviewed/uncertain events
    if (v.reviewStatus !== 'Verified Demo') {
      res.status(409).json({
        error:
          'Human review required: A demonstration challan draft can only be created after an authorized officer verifies the event ("Verified Demo").',
      });
      return;
    }

    const existing = demoChallans.find((c) => c.violationId === v.id);
    if (existing) {
      res.json({ challan: existing, existing: true, dataSource: 'DEMO_DATA' });
      return;
    }

    const issuedByOfficer =
      typeof req.body?.issuedByOfficer === 'string' && req.body.issuedByOfficer.trim()
        ? req.body.issuedByOfficer.trim().slice(0, 80)
        : v.reviewedBy ?? 'Demo Traffic Officer (Authorized Reviewer)';
    const remarks =
      typeof req.body?.remarks === 'string' && req.body.remarks.trim()
        ? req.body.remarks.trim().slice(0, 320)
        : v.reviewerRemarks ?? 'DEMO-ONLY draft created after manual officer verification.';

    const seq = demoChallans.length + 1;
    const challan: DemoChallanRecord = {
      challanId: `DEMO-CHL-2026-${String(seq).padStart(4, '0')}`,
      violationId: v.id,
      referenceCode: v.referenceCode,
      demoRegId: v.demoVehicleId,
      vehicleClass: v.vehicleClass,
      violationCategory: v.type,
      date: v.date,
      time: v.timestamp,
      cameraId: v.cameraId,
      location: v.location,
      city: v.city,
      demoFineInr: v.suggestedFineInr,
      evidenceRef: v.evidenceRef,
      reviewStatus: 'Verified Demo',
      status: 'DEMO_DRAFT',
      issuedByOfficer,
      issuedAt: `${new Date().toISOString().slice(0, 10)} ${new Date().toTimeString().slice(0, 8)} IST`,
      remarks,
      dataSource: 'DEMO_DATA',
    };

    demoChallans = [challan, ...demoChallans];
    violations[vIdx] = { ...v, challanId: challan.challanId };
    res.status(201).json({ challan, violation: violations[vIdx], dataSource: 'DEMO_DATA' });
  });

  app.patch('/api/challans/:id', (req, res) => {
    const idx = demoChallans.findIndex((c) => c.challanId === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Demo challan record not found.' });
      return;
    }
    const nextStatus = req.body?.status;
    if (nextStatus !== 'DEMO_DRAFT' && nextStatus !== 'DEMO_ISSUED' && nextStatus !== 'DEMO_CANCELLED') {
      res.status(400).json({ error: 'Invalid demo challan status.' });
      return;
    }
    if (demoChallans[idx].status === 'DEMO_CANCELLED' && nextStatus === 'DEMO_ISSUED') {
      res.status(409).json({ error: 'Cancelled demo challans cannot be re-issued.' });
      return;
    }
    demoChallans[idx] = { ...demoChallans[idx], status: nextStatus };
    res.json({ challan: demoChallans[idx], dataSource: 'DEMO_DATA' });
  });

  app.get('/api/emergencies', (_req, res) => {
    res.json({ dataSource: IS_DEMO_MODE ? 'DEMO_DATA' : 'LIVE_BACKEND', emergencies });
  });

  app.post('/api/emergencies', (req, res) => {
    const body = req.body ?? {};
    const category =
      body.category === 'Police' || body.category === 'Fire and Rescue' || body.category === 'Ambulance'
        ? body.category
        : 'Ambulance';
    const prefix = category === 'Police' ? 'POL' : category === 'Fire and Rescue' ? 'FIRE' : 'AMB';
    const seq = emergencies.length + 1;
    const origin =
      typeof body.origin === 'string' && body.origin.trim()
        ? body.origin.trim().slice(0, 80)
        : 'Benz Circle West Entry';
    const destination =
      typeof body.destination === 'string' && body.destination.trim()
        ? body.destination.trim().slice(0, 80)
        : 'Govt. General Hospital Zone';
    const incidentTitle =
      typeof body.incidentTitle === 'string' && body.incidentTitle.trim()
        ? body.incidentTitle.trim().slice(0, 120)
        : `${category} Priority Simulation Drill (Fictional)`;
    const corridorNodes = Array.isArray(body.corridorNodes) && body.corridorNodes.length > 0
      ? body.corridorNodes.slice(0, 6).map((n: unknown) => String(n).slice(0, 60))
      : ['INT-A Benz Circle', 'Central Link A→B', 'INT-B MG Road Link'];
    const baselineEtaMin =
      typeof body.baselineEtaMin === 'number' && Number.isFinite(body.baselineEtaMin)
        ? Math.max(2, Math.min(45, Number(body.baselineEtaMin.toFixed(1))))
        : 11.4;
    const greenCorridorEtaMin =
      typeof body.greenCorridorEtaMin === 'number' && Number.isFinite(body.greenCorridorEtaMin)
        ? Math.max(1, Math.min(baselineEtaMin, Number(body.greenCorridorEtaMin.toFixed(1))))
        : Number((baselineEtaMin * 0.56).toFixed(1));
    const nowTime = new Date().toTimeString().slice(0, 8);

    const record: EmergencyCorridor = {
      id: `emg-${Date.now()}`,
      unitCode: `DEMO-${prefix}-${100 + seq}S`,
      unitType: category,
      category,
      incidentTitle,
      origin,
      destination,
      currentLocation: origin,
      city: typeof body.city === 'string' && body.city.trim() ? body.city.trim().slice(0, 40) : 'Vijayawada',
      intersectionsCount: Math.max(1, Math.min(6, corridorNodes.length)),
      baselineEtaMin,
      greenCorridorEtaMin,
      status: 'Active Simulation',
      signalStatus: 'Priority Armed · Yellow/All-Red Protected',
      queueCountAhead: typeof body.queueCountAhead === 'number' ? Math.max(0, Math.round(body.queueCountAhead)) : 0,
      routeKey: typeof body.routeKey === 'string' ? body.routeKey.slice(0, 32) : 'west_to_east',
      corridorNodes,
      activatedAt: `${nowTime} IST (DEMO)`,
      dataSource: 'DEMO_DATA',
    };

    emergencies = [record, ...emergencies];
    res.status(201).json({ emergency: record, dataSource: 'DEMO_DATA' });
  });

  app.post('/api/emergencies/:id/status', (req, res) => {
    const idx = emergencies.findIndex((e) => e.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Emergency corridor record not found.' });
      return;
    }
    const status = req.body?.status;
    if (
      status !== 'Standby' &&
      status !== 'Active Simulation' &&
      status !== 'Paused' &&
      status !== 'Completed' &&
      status !== 'Ended'
    ) {
      res.status(400).json({ error: 'Invalid emergency event status.' });
      return;
    }
    const nowTime = `${new Date().toTimeString().slice(0, 8)} IST (DEMO)`;
    const current = emergencies[idx];
    const nextSignalStatus =
      status === 'Active Simulation'
        ? 'Priority Armed · Yellow/All-Red Protected'
        : status === 'Paused'
          ? 'Priority Paused · Normal Cycling Active'
          : status === 'Completed' || status === 'Ended'
            ? 'Cleared · Normal Adaptive Resumed'
            : 'Standby · Safe Interlocks Armed';

    emergencies[idx] = {
      ...current,
      status,
      signalStatus: nextSignalStatus,
      activatedAt: status === 'Active Simulation' ? current.activatedAt ?? nowTime : current.activatedAt,
      pausedAt: status === 'Paused' ? nowTime : current.pausedAt,
      endedAt: status === 'Completed' || status === 'Ended' ? nowTime : current.endedAt,
      currentLocation:
        status === 'Completed'
          ? current.destination
          : status === 'Ended'
            ? 'Terminated (Officer Demo)'
            : status === 'Standby'
              ? current.origin
              : current.currentLocation ?? current.origin,
    };
    res.json({ emergency: emergencies[idx], dataSource: 'DEMO_DATA' });
  });

  app.get('/api/routes', (_req, res) => {
    res.json({ dataSource: IS_DEMO_MODE ? 'SIMULATED_DEMO' : 'LIVE_BACKEND', routes });
  });

  app.get('/api/analytics', (_req, res) => {
    res.json({
      dataSource: IS_DEMO_MODE ? 'SIMULATED_DEMO' : 'LIVE_BACKEND',
      hourlyFlow: IS_DEMO_MODE ? INITIAL_HOURLY_FLOW : [],
      cameras,
      storedSessionCount: analyticsSessions.length,
    });
  });

  app.get('/api/analytics/sessions', (_req, res) => {
    res.json({
      source: 'STORED_SIMULATION',
      sessions: analyticsSessions,
      emergencySummary: {
        totalLoggedEvents: emergencies.length,
        byCategory: {
          Ambulance: emergencies.filter((e) => (e.category ?? e.unitType) === 'Ambulance').length,
          Police: emergencies.filter((e) => (e.category ?? e.unitType) === 'Police').length,
          'Fire and Rescue': emergencies.filter((e) => (e.category ?? e.unitType) === 'Fire and Rescue' || e.unitType === 'Fire Tender').length,
        },
        byStatus: {
          active: emergencies.filter((e) => e.status === 'Active Simulation').length,
          paused: emergencies.filter((e) => e.status === 'Paused').length,
          completed: emergencies.filter((e) => e.status === 'Completed').length,
          ended: emergencies.filter((e) => e.status === 'Ended').length,
          standby: emergencies.filter((e) => e.status === 'Standby').length,
        },
      },
    });
  });

  app.post('/api/analytics/sessions', (req, res) => {
    const body = req.body ?? {};
    // Accept either a pre-computed session from the client engine or run server-side from config
    if (body.session && typeof body.session === 'object' && typeof body.session.sessionId === 'string' && body.session.fixed && body.session.adaptive) {
      const s = body.session as StoredSimulationSession;
      if (!/^SIM-[A-Z0-9_-]{4,80}$/i.test(s.sessionId)) {
        res.status(400).json({ error: 'Invalid sessionId format.' });
        return;
      }
      const next: StoredSimulationSession = {
        ...s,
        source: 'STORED_SIMULATION',
        isSeededBaseline: false,
      };
      analyticsSessions = [next, ...analyticsSessions.filter((x) => x.sessionId !== next.sessionId)].slice(0, 40);
      saveAnalyticsSessions(analyticsSessions);
      res.status(201).json({ session: next, totalSessions: analyticsSessions.length });
      return;
    }

    const scenarioId = typeof body.scenarioId === 'string' && body.scenarioId.trim()
      ? body.scenarioId.trim().slice(0, 40)
      : 'custom';
    const scenarioLabel = typeof body.scenarioLabel === 'string' && body.scenarioLabel.trim()
      ? body.scenarioLabel.trim().slice(0, 80)
      : 'Custom Simulation Run';
    const seed = clampParam(body.seed, 202620, 1, 999999999);
    const durationSec = clampParam(body.durationSec, 180, 60, 600);
    const vehicleArrivalRatePerMin = clampParam(body.vehicleArrivalRatePerMin, 8, 2, 30);
    const pedestrianArrivalRatePerMin = clampParam(body.pedestrianArrivalRatePerMin, 10, 0, 35);
    const nsArrivalMultiplier = clampParam(body.nsArrivalMultiplier, 1.0, 0.2, 3.0);
    const ewArrivalMultiplier = clampParam(body.ewArrivalMultiplier, 1.0, 0.2, 3.0);
    const densityMultiplier = clampParam(body.densityMultiplier, 1.0, 0.4, 2.0);
    const includeEmergencyDrill = Boolean(body.includeEmergencyDrill);
    const emergencyCategory =
      body.emergencyCategory === 'Police' || body.emergencyCategory === 'Fire and Rescue' || body.emergencyCategory === 'Ambulance'
        ? body.emergencyCategory
        : 'Ambulance';

    const created = runAndRecordAnalyticsSession({
      scenarioId,
      scenarioLabel,
      description: typeof body.description === 'string' ? body.description.slice(0, 200) : undefined,
      seed: Math.round(seed),
      durationSec: Math.round(durationSec),
      vehicleArrivalRatePerMin,
      pedestrianArrivalRatePerMin,
      nsArrivalMultiplier,
      ewArrivalMultiplier,
      densityMultiplier,
      includeEmergencyDrill,
      emergencyCategory,
      isSeededBaseline: false,
    });
    analyticsSessions = [created, ...analyticsSessions].slice(0, 40);
    saveAnalyticsSessions(analyticsSessions);
    res.status(201).json({ session: created, totalSessions: analyticsSessions.length });
  });

  app.delete('/api/analytics/sessions/:id', (req, res) => {
    const id = req.params.id;
    const target = analyticsSessions.find((s) => s.sessionId === id);
    if (!target) {
      res.status(404).json({ error: 'Stored simulation session not found.' });
      return;
    }
    if (target.isSeededBaseline) {
      res.status(409).json({ error: 'Seeded baseline sessions cannot be deleted individually.' });
      return;
    }
    analyticsSessions = analyticsSessions.filter((s) => s.sessionId !== id);
    saveAnalyticsSessions(analyticsSessions);
    res.json({ ok: true, deletedId: id });
  });

  app.get('/api/analytics/export-csv', (req, res) => {
    const sessionId = typeof req.query.sessionId === 'string' ? req.query.sessionId : '';
    const session = analyticsSessions.find((s) => s.sessionId === sessionId) ?? analyticsSessions[0];
    if (!session) {
      res.status(404).json({ error: 'No stored simulation sessions available.' });
      return;
    }
    const rows: string[] = [
      'Section,Metric / Timestamp,Fixed-Time Value,Adaptive Value,Raw Diff (Adaptive-Fixed),Pct Change (Positive=Improved),Outcome,Unit,Notes',
      `Metadata,Session ID,${escapeCsvCell(session.sessionId)},,,,,,Source: STORED_SIMULATION`,
      `Metadata,Scenario,${escapeCsvCell(session.scenarioLabel)},,,,,,Seed: ${session.seed} | Duration: ${session.durationSec}s`,
      `Metadata,Date (UTC),${escapeCsvCell(session.createdAtIso)},,,,,,${escapeCsvCell(session.roadGeometry)}`,
      ...session.comparison.map((m) =>
        [
          'Comparison',
          m.label,
          m.fixedValue,
          m.adaptiveValue,
          m.rawDiff,
          m.pctChange === null ? 'N/A' : `${m.pctChange}%`,
          m.outcome,
          m.unit,
          m.definition,
        ]
          .map(escapeCsvCell)
          .join(','),
      ),
      ...(['INT_A', 'INT_B'] as const).map((id) =>
        [
          'Intersection Density',
          session.adaptive.intersections[id].name,
          `${session.fixed.intersections[id].avgDensityPct}%`,
          `${session.adaptive.intersections[id].avgDensityPct}%`,
          (session.adaptive.intersections[id].avgDensityPct - session.fixed.intersections[id].avgDensityPct).toFixed(1),
          '',
          '',
          '% density',
          `Avg Queue F:${session.fixed.intersections[id].avgQueueVeh} / A:${session.adaptive.intersections[id].avgQueueVeh}`,
        ]
          .map(escapeCsvCell)
          .join(','),
      ),
      ...[
        ['NS Green (s)', session.fixed.signalPhaseDistribution.nsGreenSec, session.adaptive.signalPhaseDistribution.nsGreenSec],
        ['EW Green (s)', session.fixed.signalPhaseDistribution.ewGreenSec, session.adaptive.signalPhaseDistribution.ewGreenSec],
        ['Ped Walk (s)', session.fixed.signalPhaseDistribution.pedWalkSec, session.adaptive.signalPhaseDistribution.pedWalkSec],
        ['Yellow / Clearance (s)', session.fixed.signalPhaseDistribution.clearanceAmberSec, session.adaptive.signalPhaseDistribution.clearanceAmberSec],
        ['All-Red Safety (s)', session.fixed.signalPhaseDistribution.allRedSec, session.adaptive.signalPhaseDistribution.allRedSec],
      ].map(([label, fv, av]) =>
        ['Signal Phase Distribution', label, fv, av, (Number(av) - Number(fv)).toFixed(1), '', '', 'sec', 'Both intersections combined']
          .map(escapeCsvCell)
          .join(','),
      ),
      ...session.timeSeries.map((pt) =>
        [
          'Time Series',
          `${pt.timeSec}s`,
          `wait=${pt.fixedAvgWaitSec}s | q=${pt.fixedQueueLength} | thr=${pt.fixedThroughputPerHr}/h | cong=${pt.fixedCongestionPct}%`,
          `wait=${pt.adaptiveAvgWaitSec}s | q=${pt.adaptiveQueueLength} | thr=${pt.adaptiveThroughputPerHr}/h | cong=${pt.adaptiveCongestionPct}%`,
          '',
          '',
          '',
          'sample',
          `INT-A q=${pt.adaptiveIntAQueue} INT-B q=${pt.adaptiveIntBQueue}`,
        ]
          .map(escapeCsvCell)
          .join(','),
      ),
    ];
    const safeFile = session.sessionId.replace(/[^a-zA-Z0-9_-]/g, '_');
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="traffiq-${safeFile}.csv"`);
    res.send(rows.join('\n'));
  });

  app.get('/api/operators', (_req, res) => {
    res.json({ dataSource: IS_DEMO_MODE ? 'SIMULATED_DEMO' : 'LIVE_BACKEND', operators });
  });

  app.post('/api/reset', (_req, res) => {
    cameras = IS_DEMO_MODE
      ? INITIAL_CAMERAS.map((c) => ({ ...c, breakdown: { ...c.breakdown } }))
      : [];
    alerts = IS_DEMO_MODE ? INITIAL_ALERTS.map((a) => ({ ...a })) : [];
    violations = IS_DEMO_MODE ? INITIAL_VIOLATIONS.map((v) => ({ ...v })) : [];
    demoChallans = IS_DEMO_MODE ? INITIAL_DEMO_CHALLANS.map((c) => ({ ...c })) : [];
    emergencies = IS_DEMO_MODE
      ? INITIAL_EMERGENCIES.map((e) => ({ ...e, corridorNodes: [...e.corridorNodes] }))
      : [];
    analyticsSessions = IS_DEMO_MODE ? seedDefaultAnalyticsSessions() : [];
    if (!IS_DEMO_MODE) {
      saveAnalyticsSessions([]);
    }
    res.json({ ok: true, mode: IS_DEMO_MODE ? 'DEMO' : 'LIVE' });
  });

  app.get('/api/reports/export', (req, res) => {
    const rawType = typeof req.query.type === 'string' ? req.query.type : 'overview';
    const type =
      rawType === 'violations' || rawType === 'analytics' || rawType === 'overview'
        ? rawType
        : 'overview';
    const format = typeof req.query.format === 'string' ? req.query.format : 'csv';

    if (format === 'json') {
      const payload =
        type === 'violations'
          ? { dataSource: IS_DEMO_MODE ? 'SIMULATED_DEMO' : 'LIVE_BACKEND', generatedAt: new Date().toISOString(), violations }
          : type === 'analytics'
            ? {
                dataSource: IS_DEMO_MODE ? 'SIMULATED_DEMO' : 'LIVE_BACKEND',
                generatedAt: new Date().toISOString(),
                hourlyFlow: IS_DEMO_MODE ? INITIAL_HOURLY_FLOW : [],
              }
            : buildOverview();
      res.setHeader('Content-Type', 'application/json');
      res.setHeader('Content-Disposition', `attachment; filename="traffiq-${type}-demo.json"`);
      res.send(JSON.stringify(payload, null, 2));
      return;
    }

    let csvRows: string[] = [];
    if (type === 'violations') {
      csvRows = [
        'Reference,Demo Vehicle ID,Class,Type,Camera Code,Location,City,Date,Timestamp,Severity,Status,Evidence Ref,Confidence,Suggested Fine INR,Data Source',
        ...violations.map((v) =>
          [
            v.referenceCode,
            v.demoVehicleId,
            v.vehicleClass,
            v.type,
            v.cameraCode ?? v.cameraId,
            v.location,
            v.city,
            v.date,
            v.timestamp,
            v.severity,
            v.reviewStatus,
            v.evidenceRef,
            typeof v.confidenceScore === 'number' ? Math.round(v.confidenceScore * 100) + '%' : 'N/A',
            v.suggestedFineInr,
            v.dataSource,
          ]
            .map(escapeCsvCell)
            .join(','),
        ),
      ];
    } else if (type === 'analytics') {
      const exportFlow = IS_DEMO_MODE ? INITIAL_HOURLY_FLOW : [];
      csvRows = [
        'Hour,Cars,Motorcycles,Auto-Rickshaws,Buses,Trucks,Total,Fixed Delay Sec,Adaptive Demo Delay Sec,Note',
        ...exportFlow.map((h) =>
          [
            h.hour,
            h.cars,
            h.motorcycles,
            h.autoRickshaws,
            h.buses,
            h.trucks,
            h.total,
            h.avgDelaySec,
            h.adaptiveDelaySec,
            IS_DEMO_MODE ? 'SIMULATED_DEMO' : 'LIVE_BACKEND',
          ]
            .map(escapeCsvCell)
            .join(','),
        ),
      ];
    } else {
      csvRows = [
        'Code,Camera Name,City,Intersection,Status,Density %,Congestion,Avg Wait Sec,Vehicles/Hr,Signal Phase,Signal Mode,Note',
        ...cameras.map((c) =>
          [
            c.code,
            c.name,
            c.city,
            c.intersection,
            c.status,
            c.densityPercent,
            c.congestion,
            c.avgWaitSec,
            c.vehicleCountHour,
            c.signalPhase,
            c.signalMode,
            'SIMULATED_DEMO',
          ]
            .map(escapeCsvCell)
            .join(','),
        ),
      ];
    }

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="traffiq-${type}-demo.csv"`);
    res.send(csvRows.join('\n'));
  });

  // -------------------------------------------------------------------------
  // Computer Vision Service Bridge (/api/cv/*)
  // Connects strictly to the configured Python OpenCV + YOLO backend.
  // Never fabricates detections when the service or weights are unavailable.
  // -------------------------------------------------------------------------
  app.get('/api/cv/health', async (_req, res) => {
    const baseUrl = getCvServiceBaseUrl();
    const serviceConfigured = isCvServiceUrlConfigured();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2500);
    try {
      const upstream = await fetch(`${baseUrl}/health`, {
        headers: getCvApiKeyHeaders(),
        signal: controller.signal,
      });
      if (!upstream.ok) {
        throw new Error(`HTTP ${upstream.status}`);
      }
      const data = (await upstream.json()) as Record<string, unknown>;
      res.json({ ...data, serviceOnline: true, serviceConfigured });
    } catch {
      res.status(503).json({
        ok: false,
        serviceOnline: false,
        serviceConfigured,
        statusLabel: 'Live Backend Not Connected',
      });
    } finally {
      clearTimeout(timer);
    }
  });

  app.get('/api/cv/status', async (_req, res) => {
    const baseUrl = getCvServiceBaseUrl();
    const serviceConfigured = isCvServiceUrlConfigured();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), serviceConfigured ? 3000 : 1200);
    try {
      const upstream = await fetch(`${baseUrl}/status`, {
        headers: getCvApiKeyHeaders(),
        signal: controller.signal,
      });
      if (!upstream.ok) {
        throw new Error(`HTTP ${upstream.status}`);
      }
      const data = (await upstream.json()) as { ready?: boolean };
      res.json({
        ...data,
        serviceOnline: true,
        demoMode: false,
        serviceUrl: baseUrl,
        serviceConfigured,
        statusLabel: data.ready ? 'Connected & Ready' : 'Model Not Installed',
      });
    } catch {
      res.json({
        serviceOnline: false,
        ready: false,
        demoMode: false,
        serviceConfigured,
        statusLabel: 'Live Backend Not Connected',
        serviceUrl: baseUrl,
        pythonVersion: null,
        os: null,
        opencvInstalled: false,
        opencvVersion: null,
        ultralyticsInstalled: false,
        ultralyticsVersion: null,
        torchInstalled: false,
        torchVersion: null,
        trackerAvailable: false,
        ffmpegAvailable: false,
        plateModelAvailable: false,
        plateModelFilename: 'license_plate_detector.pt',
        ocrAvailable: false,
        ocrEngine: 'none',
        device: 'cpu',
        cudaAvailable: false,
        gpuName: null,
        gpuMemoryGb: null,
        modelWeightsFound: false,
        modelFilename: 'yolo11n.pt',
        modelsDir: 'cv_service/models',
        missingComponents: [
          'CV backend is unreachable (Live Backend Not Connected)',
        ],
        supportedClasses: ['Car', 'Motorcycle', 'Bus', 'Truck'],
        officialModels: OFFICIAL_MODELS_FALLBACK,
      });
    } finally {
      clearTimeout(timer);
    }
  });

  app.get('/api/cv/sample-videos', (_req, res) => {
    try {
      if (!fs.existsSync(SAMPLE_VIDEOS_DIR)) {
        res.json({ directory: 'public/videos', videos: [] });
        return;
      }
      const entries = fs.readdirSync(SAMPLE_VIDEOS_DIR);
      const videos = entries
        .filter((name) => SAFE_MP4_NAME_RE.test(name))
        .map((name) => {
          const resolved = resolveSafeSampleVideo(name);
          if (!resolved) return null;
          const stat = fs.statSync(resolved);
          return {
            filename: name,
            sizeBytes: stat.size,
            sizeMb: Number((stat.size / (1024 * 1024)).toFixed(2)),
            url: `/videos/${encodeURIComponent(name)}`,
          };
        })
        .filter(Boolean);
      res.json({ directory: 'public/videos', videos });
    } catch {
      res.json({ directory: 'public/videos', videos: [] });
    }
  });

  // --- Async Job Endpoints (recommended for real video analysis) ---
  app.post(
    '/api/cv/jobs',
    express.raw({ type: ['video/mp4', 'application/octet-stream'], limit: '100mb' }),
    async (req, res) => {
      const body = req.body;
      if (!Buffer.isBuffer(body) || body.length < 1024) {
        res.status(400).json({ error: 'Uploaded file is empty or not a valid MP4 binary payload.' });
        return;
      }
      if (body.length > MAX_CV_UPLOAD_BYTES) {
        res.status(413).json({ error: 'File exceeds the 100 MB maximum allowed size.' });
        return;
      }
      if (!isMp4MagicValid(body)) {
        res.status(400).json({
          error: 'Invalid MP4 file signature. Please upload a valid .mp4 video file (ISO BMFF/H.264).',
        });
        return;
      }

      const rawName = typeof req.headers['x-video-filename'] === 'string'
        ? req.headers['x-video-filename']
        : 'uploaded.mp4';
      const safeName = sanitizeCvFilename(rawName);
      const enablePlatesParam = String(req.query.enablePlates ?? 'true').toLowerCase() !== 'false';
      const params = {
        conf: clampParam(req.query.conf, 0.3, 0.1, 0.95),
        lineY: clampParam(req.query.lineY, 0.62, 0.15, 0.85),
        sampleFps: clampParam(req.query.sampleFps, 3, 0.5, 10),
        maxFrames: Math.round(clampParam(req.query.maxFrames, 180, 10, 600)),
        enablePlates: enablePlatesParam,
      };

      try {
        const result = await forwardMp4ToCvService(body, safeName, params, '/jobs');
        res.status(result.status).json(result.body);
      } catch {
        res.status(503).json({
          error: 'Live Backend Not Connected. Unable to reach the FastAPI CV service to start analysis.',
          statusLabel: 'Live Backend Not Connected',
          serviceOffline: true,
        });
      }
    },
  );

  app.post('/api/cv/jobs/sample', async (req, res) => {
    const filename = typeof req.body?.filename === 'string' ? req.body.filename : '';
    const resolved = resolveSafeSampleVideo(filename);
    if (!resolved) {
      res.status(404).json({ error: 'Sample MP4 video not found in public/videos/.' });
      return;
    }
    const bytes = fs.readFileSync(resolved);
    if (!isMp4MagicValid(bytes)) {
      res.status(400).json({ error: 'Sample file is not a valid MP4 video container.' });
      return;
    }
    const params = {
      conf: clampParam(req.body?.conf, 0.3, 0.1, 0.95),
      lineY: clampParam(req.body?.lineY, 0.62, 0.15, 0.85),
      sampleFps: clampParam(req.body?.sampleFps, 3, 0.5, 10),
      maxFrames: Math.round(clampParam(req.body?.maxFrames, 180, 10, 600)),
      enablePlates: req.body?.enablePlates !== false,
    };
    try {
      const result = await forwardMp4ToCvService(bytes, path.basename(resolved), params, '/jobs');
      res.status(result.status).json(result.body);
    } catch {
      res.status(503).json({
        error: 'Live Backend Not Connected. Unable to reach the FastAPI CV service.',
        statusLabel: 'Live Backend Not Connected',
        serviceOffline: true,
      });
    }
  });

  app.get('/api/cv/jobs', async (_req, res) => {
    const baseUrl = getCvServiceBaseUrl();
    try {
      const upstream = await fetchCvUpstream(`${baseUrl}/jobs`, { headers: getCvApiKeyHeaders() });
      const data = await readJsonSafe(upstream);
      res.status(upstream.status).json(data);
    } catch {
      res.status(503).json({
        error: 'Live Backend Not Connected',
        jobs: [],
        serviceOffline: true,
      });
    }
  });

  app.get('/api/cv/jobs/:jobId', async (req, res) => {
    const { jobId } = req.params;
    if (!SAFE_JOB_ID_RE.test(jobId)) {
      res.status(400).json({ error: 'Invalid job ID.' });
      return;
    }
    const baseUrl = getCvServiceBaseUrl();
    try {
      const upstream = await fetchCvUpstream(`${baseUrl}/jobs/${jobId}`, { headers: getCvApiKeyHeaders() });
      const data = await readJsonSafe(upstream);
      res.status(upstream.status).json(data);
    } catch {
      res.status(503).json({ error: 'Live Backend Not Connected', serviceOffline: true });
    }
  });

  app.get('/api/cv/jobs/:jobId/result', async (req, res) => {
    const { jobId } = req.params;
    if (!SAFE_JOB_ID_RE.test(jobId)) {
      res.status(400).json({ error: 'Invalid job ID.' });
      return;
    }
    const baseUrl = getCvServiceBaseUrl();
    try {
      const upstream = await fetchCvUpstream(`${baseUrl}/jobs/${jobId}/result`, { headers: getCvApiKeyHeaders() }, 30_000);
      const data = await readJsonSafe(upstream);
      res.status(upstream.status).json(rewriteCvResultUrls(data));
    } catch {
      res.status(503).json({ error: 'Live Backend Not Connected', serviceOffline: true });
    }
  });

  async function proxyVideoStream(req: express.Request, res: express.Response, variant: 'processed' | 'original') {
    const { jobId } = req.params;
    if (!SAFE_JOB_ID_RE.test(jobId)) {
      res.status(400).json({ error: 'Invalid job ID.' });
      return;
    }
    const baseUrl = getCvServiceBaseUrl();
    const headers: Record<string, string> = { ...getCvApiKeyHeaders() };
    if (typeof req.headers.range === 'string') {
      headers.Range = req.headers.range;
    }
    try {
      const upstream = await fetchCvUpstream(
        `${baseUrl}/jobs/${jobId}/video/${variant}`,
        { headers },
        60_000,
      );
      res.status(upstream.status);
      for (const h of ['content-type', 'content-length', 'content-range', 'accept-ranges', 'content-disposition']) {
        const val = upstream.headers.get(h);
        if (val) res.setHeader(h, val);
      }
      if (!upstream.body) {
        res.end();
        return;
      }
      const { Readable } = await import('stream');
      const nodeStream = Readable.fromWeb(upstream.body as unknown as import('stream/web').ReadableStream);
      const cleanup = () => {
        if (!nodeStream.destroyed) nodeStream.destroy();
      };
      req.on('close', cleanup);
      nodeStream.on('error', () => {
        cleanup();
        if (!res.headersSent) {
          res.status(502).json({ error: 'Video stream interrupted.' });
        } else {
          res.end();
        }
      });
      nodeStream.pipe(res);
    } catch {
      if (!res.headersSent) {
        res.status(503).json({ error: 'Live Backend Not Connected', serviceOffline: true });
      }
    }
  }

  app.get('/api/cv/jobs/:jobId/video/processed', (req, res) => {
    void proxyVideoStream(req, res, 'processed');
  });

  app.get('/api/cv/jobs/:jobId/video/original', (req, res) => {
    void proxyVideoStream(req, res, 'original');
  });

  app.get('/api/cv/jobs/:jobId/plates/:plateFile', async (req, res) => {
    const { jobId, plateFile } = req.params;
    if (!SAFE_JOB_ID_RE.test(jobId) || !SAFE_PLATE_FILE_RE.test(plateFile)) {
      res.status(400).json({ error: 'Invalid plate crop identifier.' });
      return;
    }
    const baseUrl = getCvServiceBaseUrl();
    try {
      const upstream = await fetchCvUpstream(
        `${baseUrl}/jobs/${jobId}/plates/${plateFile}`,
        { headers: getCvApiKeyHeaders() },
      );
      if (!upstream.ok) {
        res.status(upstream.status).json({ error: 'Plate crop not available.' });
        return;
      }
      res.setHeader('Content-Type', upstream.headers.get('content-type') || 'image/jpeg');
      res.setHeader('Cache-Control', 'private, max-age=300');
      const arr = await upstream.arrayBuffer();
      res.send(Buffer.from(arr));
    } catch {
      res.status(503).json({ error: 'Live Backend Not Connected', serviceOffline: true });
    }
  });

  app.post('/api/cv/jobs/:jobId/cancel', async (req, res) => {
    const { jobId } = req.params;
    if (!SAFE_JOB_ID_RE.test(jobId)) {
      res.status(400).json({ error: 'Invalid job ID.' });
      return;
    }
    const baseUrl = getCvServiceBaseUrl();
    try {
      const upstream = await fetchCvUpstream(`${baseUrl}/jobs/${jobId}/cancel`, {
        method: 'POST',
        headers: getCvApiKeyHeaders(),
      });
      const data = await readJsonSafe(upstream);
      res.status(upstream.status).json(data);
    } catch {
      res.status(503).json({ error: 'Live Backend Not Connected', serviceOffline: true });
    }
  });

  app.delete('/api/cv/jobs/:jobId', async (req, res) => {
    const { jobId } = req.params;
    if (!SAFE_JOB_ID_RE.test(jobId)) {
      res.status(400).json({ error: 'Invalid job ID.' });
      return;
    }
    const baseUrl = getCvServiceBaseUrl();
    try {
      const upstream = await fetchCvUpstream(`${baseUrl}/jobs/${jobId}`, {
        method: 'DELETE',
        headers: getCvApiKeyHeaders(),
      });
      const data = await readJsonSafe(upstream);
      res.status(upstream.status).json(data);
    } catch {
      res.status(503).json({ error: 'Live Backend Not Connected', serviceOffline: true });
    }
  });

  app.get('/api/cv/jobs/:jobId/export', async (req, res) => {
    const { jobId } = req.params;
    if (!SAFE_JOB_ID_RE.test(jobId)) {
      res.status(400).json({ error: 'Invalid job ID.' });
      return;
    }
    const fmt = req.query.format === 'csv' ? 'csv' : 'json';
    const baseUrl = getCvServiceBaseUrl();
    try {
      const upstream = await fetchCvUpstream(
        `${baseUrl}/jobs/${jobId}/export?format=${fmt}`,
        { headers: getCvApiKeyHeaders() },
        30_000,
      );
      if (!upstream.ok) {
        const text = await upstream.text();
        res.status(upstream.status).json({ error: text || 'Export failed.' });
        return;
      }
      const ctype = upstream.headers.get('content-type');
      const disp = upstream.headers.get('content-disposition');
      if (ctype) res.setHeader('Content-Type', ctype);
      if (disp) res.setHeader('Content-Disposition', disp);
      res.send(await upstream.text());
    } catch {
      res.status(503).json({ error: 'Live Backend Not Connected', serviceOffline: true });
    }
  });

  // --- Synchronous Legacy Endpoints (Preserved) ---
  app.post(
    '/api/cv/analyze',
    express.raw({ type: ['video/mp4', 'application/octet-stream'], limit: '100mb' }),
    async (req, res) => {
      const body = req.body;
      if (!Buffer.isBuffer(body) || body.length < 1024) {
        res.status(400).json({ error: 'Uploaded file is empty or not a valid MP4 binary payload.' });
        return;
      }
      if (body.length > MAX_CV_UPLOAD_BYTES) {
        res.status(413).json({ error: 'File exceeds the 100 MB maximum allowed size.' });
        return;
      }
      if (!isMp4MagicValid(body)) {
        res.status(400).json({
          error: 'Invalid MP4 file signature. Please upload a valid .mp4 video file (ISO BMFF/H.264).',
        });
        return;
      }

      const rawName = typeof req.headers['x-video-filename'] === 'string'
        ? req.headers['x-video-filename']
        : 'uploaded.mp4';
      const safeName = sanitizeCvFilename(rawName);
      const params = {
        conf: clampParam(req.query.conf, 0.3, 0.1, 0.95),
        lineY: clampParam(req.query.lineY, 0.62, 0.15, 0.85),
        sampleFps: clampParam(req.query.sampleFps, 3, 0.5, 10),
        maxFrames: Math.round(clampParam(req.query.maxFrames, 180, 10, 600)),
        enablePlates: String(req.query.enablePlates ?? 'true').toLowerCase() !== 'false',
      };

      try {
        const result = await forwardMp4ToCvService(body, safeName, params, '/analyze');
        res.status(result.status).json(result.body);
      } catch {
        res.status(503).json({
          error: 'Live Backend Not Connected. Start the FastAPI CV service (cv_service/server.py) or configure CV_SERVICE_URL.',
          statusLabel: 'Live Backend Not Connected',
          demoMode: false,
          serviceOffline: true,
        });
      }
    },
  );

  app.post('/api/cv/analyze-sample', async (req, res) => {
    const filename = typeof req.body?.filename === 'string' ? req.body.filename : '';
    const resolved = resolveSafeSampleVideo(filename);
    if (!resolved) {
      res.status(404).json({ error: 'Sample MP4 video not found in public/videos/.' });
      return;
    }
    const bytes = fs.readFileSync(resolved);
    if (!isMp4MagicValid(bytes)) {
      res.status(400).json({ error: 'Sample file is not a valid MP4 video container.' });
      return;
    }

    const params = {
      conf: clampParam(req.body?.conf, 0.3, 0.1, 0.95),
      lineY: clampParam(req.body?.lineY, 0.62, 0.15, 0.85),
      sampleFps: clampParam(req.body?.sampleFps, 3, 0.5, 10),
      maxFrames: Math.round(clampParam(req.body?.maxFrames, 180, 10, 600)),
      enablePlates: req.body?.enablePlates !== false,
    };

    try {
      const result = await forwardMp4ToCvService(bytes, path.basename(resolved), params, '/analyze');
      res.status(result.status).json(result.body);
    } catch {
      res.status(503).json({
        error: 'Live Backend Not Connected. Start the FastAPI CV service (cv_service/server.py) or configure CV_SERVICE_URL.',
        statusLabel: 'Live Backend Not Connected',
        demoMode: false,
        serviceOffline: true,
      });
    }
  });

  app.post(
    '/api/cv/analyze-violations',
    express.raw({ type: ['video/mp4', 'application/octet-stream'], limit: '100mb' }),
    async (req, res) => {
      const body = req.body;
      if (!Buffer.isBuffer(body) || body.length < 1024) {
        res.status(400).json({ error: 'Uploaded file is empty or not a valid MP4 binary payload.' });
        return;
      }
      if (body.length > MAX_CV_UPLOAD_BYTES) {
        res.status(413).json({ error: 'File exceeds the 100 MB maximum allowed size.' });
        return;
      }
      if (!isMp4MagicValid(body)) {
        res.status(400).json({
          error: 'Invalid MP4 file signature. Please upload a valid .mp4 video file (ISO BMFF/H.264).',
        });
        return;
      }

      const baseUrl = getCvServiceBaseUrl();
      const form = new FormData();
      const rawName = typeof req.headers['x-video-filename'] === 'string'
        ? req.headers['x-video-filename']
        : 'violation_clip.mp4';
      form.append('video', new Blob([new Uint8Array(body)], { type: 'video/mp4' }), sanitizeCvFilename(rawName));
      form.append('conf', String(clampParam(req.query.conf, 0.35, 0.1, 0.95)));
      form.append('stop_line_y', String(clampParam(req.query.stopLineY, 0.62, 0.15, 0.85)));
      form.append('signal_state', req.query.signalState === 'GREEN' || req.query.signalState === 'AMBER' ? req.query.signalState : 'RED');
      form.append('expected_direction', req.query.expectedDir === 'up' ? 'up' : 'down');
      form.append('camera_id', typeof req.query.cameraId === 'string' ? req.query.cameraId.slice(0, 32) : 'DEMO-CAM-01');
      form.append('sample_fps', String(clampParam(req.query.sampleFps, 3, 0.5, 10)));
      form.append('max_frames', String(Math.round(clampParam(req.query.maxFrames, 150, 10, 450))));

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 180_000);
      try {
        const upstream = await fetch(`${baseUrl}/analyze-violations`, {
          method: 'POST',
          headers: getCvApiKeyHeaders(),
          body: form,
          signal: controller.signal,
        });
        const text = await upstream.text();
        let json: unknown = null;
        try {
          json = JSON.parse(text);
        } catch {
          json = { error: text || `CV backend returned HTTP ${upstream.status}` };
        }
        res.status(upstream.status).json(json);
      } catch {
        res.status(503).json({
          error: 'Live Backend Not Connected. Existing data remains unchanged.',
          statusLabel: 'Live Backend Not Connected',
          demoMode: false,
          serviceOffline: true,
        });
      } finally {
        clearTimeout(timer);
      }
    },
  );

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('/api/*', (_req, res) => {
        res.status(404).json({ error: 'API endpoint not found.' });
      });
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    const cvMode = isCvServiceUrlConfigured()
      ? `optional CV_SERVICE_URL=${getCvServiceBaseUrl()}`
      : 'CV_SERVICE_URL optional/unset';
    console.log(
      `TRAFFIQ AI server listening on http://localhost:${PORT} (mode=${IS_DEMO_MODE ? 'DEMO' : 'LIVE'} · ${cvMode})`,
    );
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
