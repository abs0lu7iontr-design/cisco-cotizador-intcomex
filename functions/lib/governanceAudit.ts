import type { EdgeEnv } from './edgeAuth';
import { createServiceRecord } from './readServiceRecord';

export interface GovernanceEvent {
  actor: string;
  action: string;
  resource: string;
  result: 'allowed' | 'denied' | 'completed';
  count?: number;
  severity?: 'info' | 'warning' | 'critical';
  category?: 'access' | 'export' | 'fes' | 'arcop' | 'incident' | 'ai' | 'backup';
  detail?: string;
}

export async function recordGovernanceEvent(env: EdgeEnv, event: GovernanceEvent): Promise<boolean> {
  const id = crypto.randomUUID();
  const payload = {
    actor: event.actor,
    action: event.action,
    resource: event.resource,
    result: event.result,
    ...(typeof event.count === 'number' ? { count: event.count } : {}),
    severity: event.severity || (event.result === 'denied' ? 'warning' : 'info'),
    category: event.category || 'access',
    ...(event.detail ? { detail: event.detail.slice(0, 240) } : {}),
    occurredAt: new Date().toISOString(),
  };
  try {
    const status = await createServiceRecord(env, 'governance_audit_events', id, payload);
    if (status === 'created') return true;
  } catch {
    // The structured platform log lets Operations alert on gaps in the durable audit ledger.
  }
  console.error(JSON.stringify({
    event: 'governance-audit-unavailable',
    id,
    action: event.action,
    result: event.result,
    severity: payload.severity,
    category: payload.category,
  }));
  return false;
}
