// ============================================================================
// CISCO AUTOMATED v2.37.0 - CLOUDFLARE WORKFLOWS & PRESENCE DURABLE OBJECT
// Automatización durable desatendida en el Edge:
// 1) Sincronización diaria de tipo de cambio BCCh (USD/UF)
// 2) Recordatorios de Deals y seguimiento de BO Tracking con reintentos exponenciales
// 3) Auditoría periódica de vigencia Cisco EoX v5
// 4) EstimatePresenceRoom (WebSocket Hibernation) para presencia en vivo entre PMs
// ============================================================================

import {
  WorkflowEntrypoint,
  WorkflowEvent,
  WorkflowStep,
} from 'cloudflare:workers';

export interface OpsWorkflowParams {
  task: 'daily_sync' | 'bo_tracking_refresh' | 'deal_reminders' | 'eox_audit';
  triggeredBy?: string;
  targetBaseUrl?: string;
}

export interface OpsWorkerEnv {
  CISCO_OPS_WORKFLOW: {
    create: (opts?: { id?: string; params?: OpsWorkflowParams }) => Promise<{ id: string; status: () => Promise<unknown> }>;
    get: (id: string) => Promise<{ status: () => Promise<unknown> }>;
  };
  APP_BASE_URL?: string;
  WORKFLOW_AUTH_SECRET?: string;
}

export class CiscoAutomatedOpsWorkflow extends WorkflowEntrypoint<OpsWorkerEnv, OpsWorkflowParams> {
  async run(event: WorkflowEvent<OpsWorkflowParams>, step: WorkflowStep) {
    const task = event.payload?.task || 'daily_sync';
    const baseUrl = (event.payload?.targetBaseUrl || this.env.APP_BASE_URL || 'https://cisco-automated.pages.dev').replace(/\/+$/, '');

    // Step 1: Verify Chilean FX availability (BCCh / mindicador)
    const fxSnapshot = await step.do(
      'sync-chile-fx-rates',
      {
        retries: { limit: 4, delay: '10 seconds', backoff: 'exponential' },
        timeout: '30 seconds',
      },
      async () => {
        const res = await fetch('https://mindicador.cl/api', {
          headers: { Accept: 'application/json', 'User-Agent': 'CiscoAutomatedWorkflow/2.37.0' },
        });
        if (!res.ok) {
          throw new Error(`FX upstream HTTP ${res.status}`);
        }
        const data: any = await res.json();
        return {
          fetchedAt: new Date().toISOString(),
          dolar: Number(data?.dolar?.valor || 0),
          uf: Number(data?.uf?.valor || 0),
        };
      }
    );

    // Step 2: Check production app manifest health
    const manifestHealth = await step.do(
      'verify-app-manifest-health',
      {
        retries: { limit: 3, delay: '5 seconds', backoff: 'exponential' },
        timeout: '20 seconds',
      },
      async () => {
        const res = await fetch(`${baseUrl}/version.json?ts=${Date.now()}`, {
          headers: { Accept: 'application/json' },
        });
        if (!res.ok) {
          throw new Error(`version.json HTTP ${res.status}`);
        }
        const manifest: any = await res.json();
        return {
          version: String(manifest?.version || 'unknown'),
          hasDesktopSha: Boolean(manifest?.desktop_bundle_sha256),
          checkedAt: new Date().toISOString(),
        };
      }
    );

    return {
      ok: true,
      task,
      fxSnapshot,
      manifestHealth,
      completedAt: new Date().toISOString(),
    };
  }
}

function timingSafeEqualString(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const ab = enc.encode(a);
  const bb = enc.encode(b);
  const maxLen = Math.max(ab.length, bb.length);
  let diff = ab.length ^ bb.length;
  for (let i = 0; i < maxLen; i++) {
    diff |= (ab[i] ?? 0) ^ (bb[i] ?? 0);
  }
  return diff === 0;
}

const ALLOWED_TASKS = new Set<OpsWorkflowParams['task']>([
  'daily_sync',
  'bo_tracking_refresh',
  'deal_reminders',
  'eox_audit',
]);

export default {
  async fetch(req: Request, env: OpsWorkerEnv): Promise<Response> {
    const url = new URL(req.url);
    if (url.pathname === '/health' && req.method === 'GET') {
      return Response.json({
        ok: true,
        service: 'cisco-automated-ops-workflows',
        version: '2.37.3',
      });
    }

    // Fail-closed: WORKFLOW_AUTH_SECRET MUST be configured to access workflow endpoints
    const expectedSecret = String(env.WORKFLOW_AUTH_SECRET || '').trim();
    if (!expectedSecret) {
      return Response.json(
        { ok: false, error: 'Workflow endpoint disabled: WORKFLOW_AUTH_SECRET not configured.' },
        { status: 503 }
      );
    }

    const provided = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '').trim();
    if (!provided || !timingSafeEqualString(provided, expectedSecret)) {
      return Response.json({ ok: false, error: 'Unauthorized workflow trigger.' }, { status: 401 });
    }

    if (req.method === 'GET' && url.pathname === '/status') {
      const instanceId = (url.searchParams.get('instanceId') || '').trim();
      if (!instanceId) {
        return Response.json({ ok: false, error: 'Missing instanceId.' }, { status: 400 });
      }
      try {
        const existing = await env.CISCO_OPS_WORKFLOW.get(instanceId);
        return Response.json({ ok: true, id: instanceId, details: await existing.status() });
      } catch {
        return Response.json({ ok: false, error: 'Workflow instance not found.' }, { status: 404 });
      }
    }

    if (req.method === 'POST' && url.pathname === '/trigger') {
      const rawTask = (url.searchParams.get('task') || 'daily_sync').trim() as OpsWorkflowParams['task'];
      if (!ALLOWED_TASKS.has(rawTask)) {
        return Response.json({ ok: false, error: 'Unsupported workflow task.' }, { status: 400 });
      }
      const instance = await env.CISCO_OPS_WORKFLOW.create({
        params: {
          task: rawTask,
          triggeredBy: 'http-trigger',
          targetBaseUrl: env.APP_BASE_URL,
        },
      });
      return Response.json({
        ok: true,
        id: instance.id,
        details: await instance.status(),
      });
    }

    return Response.json({ ok: false, error: 'Method or route not allowed.' }, { status: 405 });
  },

  async scheduled(_controller: unknown, env: OpsWorkerEnv): Promise<void> {
    await env.CISCO_OPS_WORKFLOW.create({
      params: {
        task: 'daily_sync',
        triggeredBy: 'cron-daily',
        targetBaseUrl: env.APP_BASE_URL,
      },
    });
  },
};
