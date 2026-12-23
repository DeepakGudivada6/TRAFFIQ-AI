import { GoogleGenAI } from '@google/genai';
import type { Express, Request, Response } from 'express';

const GEMINI_MODEL = (process.env.GEMINI_MODEL ?? '').trim() || 'gemini-2.5-flash';

function getApiKey(): string {
  return (process.env.GEMINI_API_KEY ?? '').trim();
}

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = getApiKey();
  if (!apiKey) return null;
  return new GoogleGenAI({ apiKey });
}

function formatGeminiError(err: unknown): { status: number; message: string } {
  const raw = err instanceof Error ? err.message : String(err);
  if (/API_KEY_INVALID|PERMISSION_DENIED|\b403\b/i.test(raw)) {
    return {
      status: 403,
      message:
        'Your GEMINI_API_KEY could not access the Gemini service. Please verify it in your environment configuration.',
    };
  }
  if (/RESOURCE_EXHAUSTED|\b429\b/i.test(raw)) {
    return {
      status: 429,
      message:
        'Rate limit or quota reached for the current API key. Try again shortly or check your API quota.',
    };
  }
  if (/NOT_FOUND|\b404\b/i.test(raw)) {
    return {
      status: 404,
      message: `Configured model (${GEMINI_MODEL}) was not found for this endpoint. Set GEMINI_MODEL to an available model.`,
    };
  }
  return {
    status: 502,
    message: 'Unable to reach Gemini right now. Please try again in a moment.',
  };
}

function sanitizeText(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
}

function sanitizeContext(raw: unknown): Record<string, unknown> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const src = raw as Record<string, unknown>;
  try {
    const serialized = JSON.stringify(src);
    if (serialized.length <= 8000) {
      return JSON.parse(serialized) as Record<string, unknown>;
    }
    const trimmed: Record<string, unknown> = {};
    let used = 2;
    for (const [k, v] of Object.entries(src)) {
      const entry = JSON.stringify({ [k]: v });
      if (used + entry.length > 8000) continue;
      trimmed[k] = v;
      used += entry.length;
    }
    return trimmed;
  } catch {
    return {};
  }
}

export interface AiBriefingPayload {
  headline: string;
  congestionAssessment: string;
  topActions: string[];
  emergencyReadiness: string;
  expectedImpact: string;
}

export function registerGeminiRoutes(
  app: Express,
  getLiveServerSnapshot: () => Record<string, unknown>,
) {
  app.get('/api/ai/status', (_req: Request, res: Response) => {
    const configured = Boolean(getApiKey());
    res.json({
      configured,
      model: GEMINI_MODEL,
      capabilities: [
        'Executive Traffic Command Briefing',
        'Adaptive Signal Timing Recommendations',
        'Emergency Green-Corridor Strategy Q&A',
        'Live Corridor Bottleneck Diagnostics',
      ],
    });
  });

  app.post('/api/ai/briefing', async (req: Request, res: Response) => {
    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        configured: false,
        error:
          'Gemini API key is not configured yet. Add your key in Settings > Secrets to generate live AI traffic briefings.',
      });
      return;
    }

    const clientContext = sanitizeContext(req.body?.context);
    const serverSnapshot = getLiveServerSnapshot();
    const combinedContext = JSON.stringify({
      serverSnapshot,
      clientSimulation: clientContext,
    });

    try {
      const interaction = await ai.interactions.create({
        model: GEMINI_MODEL,
        system_instruction:
          'You are the Chief Intelligent Transportation Systems (ITS) Advisor for TRAFFIQ AI, an Indian smart-city adaptive traffic management control center. ' +
          'Analyze ONLY the provided telemetry and return crisp, realistic, actionable engineering insights. ' +
          'If no live camera, violation, or emergency feeds are connected yet, state that honestly and focus on deployment readiness and simulation testing. ' +
          'Never invent camera IDs, real government agencies, CCTV connections, or unverified statistics. Keep every field concise (1-2 sharp sentences per string, 3 short action bullets).',
        input: `Generate a structured executive traffic briefing from this live corridor telemetry:\n${combinedContext}`,
        store: false,
        generation_config: {
          thinking_level: 'low',
        },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              headline: {
                type: 'string',
                description: 'One-line operational headline summarizing corridor status.',
              },
              congestionAssessment: {
                type: 'string',
                description: 'Concise assessment of current queues, density, and bottleneck locations.',
              },
              topActions: {
                type: 'array',
                items: { type: 'string' },
                description: 'Exactly 3 prioritized, concrete signal or corridor actions.',
              },
              emergencyReadiness: {
                type: 'string',
                description: 'Status and recommendation for Ambulance, Police, and Fire green corridors.',
              },
              expectedImpact: {
                type: 'string',
                description: 'Honest expected effect based strictly on the provided adaptive vs fixed data.',
              },
            },
            required: [
              'headline',
              'congestionAssessment',
              'topActions',
              'emergencyReadiness',
              'expectedImpact',
            ],
          },
        },
      });

      const rawJson = interaction.output_text?.trim();
      if (!rawJson) {
        res.status(502).json({ error: 'Gemini returned an empty briefing response.' });
        return;
      }

      const parsed = JSON.parse(rawJson) as Partial<AiBriefingPayload>;
      const briefing: AiBriefingPayload = {
        headline: typeof parsed.headline === 'string' ? parsed.headline : 'Traffic Briefing Ready',
        congestionAssessment:
          typeof parsed.congestionAssessment === 'string' ? parsed.congestionAssessment : '',
        topActions: Array.isArray(parsed.topActions)
          ? parsed.topActions.filter((item): item is string => typeof item === 'string').slice(0, 3)
          : [],
        emergencyReadiness:
          typeof parsed.emergencyReadiness === 'string' ? parsed.emergencyReadiness : '',
        expectedImpact: typeof parsed.expectedImpact === 'string' ? parsed.expectedImpact : '',
      };
      res.json({
        configured: true,
        model: GEMINI_MODEL,
        generatedAt: new Date().toISOString(),
        briefing,
      });
    } catch (err) {
      const mapped = formatGeminiError(err);
      res.status(mapped.status).json({ configured: true, error: mapped.message });
    }
  });

  app.post('/api/ai/ask', async (req: Request, res: Response) => {
    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        configured: false,
        error:
          'Gemini API key is not configured yet. Add your key in Settings > Secrets to ask the AI Traffic Advisor.',
      });
      return;
    }

    const question = sanitizeText(req.body?.question, 500);
    if (question.length < 3) {
      res.status(400).json({ error: 'Please enter a valid traffic question (at least 3 characters).' });
      return;
    }

    const clientContext = sanitizeContext(req.body?.context);
    const serverSnapshot = getLiveServerSnapshot();

    try {
      const interaction = await ai.interactions.create({
        model: GEMINI_MODEL,
        system_instruction:
          'You are the TRAFFIQ AI Operations Advisor for an Indian smart-city adaptive traffic control center. ' +
          'Answer the operator concisely in 2-5 crisp sentences grounded strictly in the provided metrics and standard traffic engineering principles (left-hand traffic, min/max green, all-red clearance, pedestrian interlocks, emergency preemption). ' +
          'Clearly acknowledge when live camera feeds or government databases (Vahan/Parivahan) are not connected and distinguish simulation engine data from live traffic feeds.',
        input: `Live corridor context:\n${JSON.stringify({ serverSnapshot, clientSimulation: clientContext })}\n\nOperator question: ${question}`,
        store: false,
        generation_config: {
          thinking_level: 'low',
        },
      });

      const answer = interaction.output_text?.trim();
      if (!answer) {
        res.status(502).json({ error: 'Gemini returned an empty answer.' });
        return;
      }

      res.json({
        configured: true,
        model: GEMINI_MODEL,
        generatedAt: new Date().toISOString(),
        answer,
      });
    } catch (err) {
      const mapped = formatGeminiError(err);
      res.status(mapped.status).json({ configured: true, error: mapped.message });
    }
  });
}
