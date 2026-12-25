import type { EdgeEnv } from './edgeAuth';
import { createServiceRecord } from './readServiceRecord';

export interface GovernanceEvent {
  actor: string;
  action: string;
  resource: string;
  result: 'allowed' | 'denied' | 'completed';
  count?: number;
}

export async function recordGovernanceEvent(env: EdgeEnv, event: GovernanceEvent): Promise<boolean> {
  const id = crypto.randomUUID();
  try {
    const status = await createServiceRecord(env, 'governance_audit_events', id, { ...event, occurredAt: new Date().toISOString() });
    if (status === 'created') return true;
  } catch {
    // The structured platform log lets Operations alert on gaps in the durable audit ledger.
  }
  console.error(JSON.stringify({ event: 'governance-audit-unavailable', id, action: event.action, result: event.result }));
  return false;
}
