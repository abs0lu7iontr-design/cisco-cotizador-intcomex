export interface CommercialActor {
  username: string;
  isAdmin: boolean;
}

export const MANAGED_PORTFOLIO_COLLECTIONS = new Set([
  'bo_order_tracking', 'cisco_pipeline_deals', 'cisco_forecast_records',
]);

export const PRIVATE_COMMERCIAL_COLLECTIONS = new Set([
  'estimates', 'dsv_records', ...MANAGED_PORTFOLIO_COLLECTIONS,
]);

const normalizeUsername = (value: unknown): string => typeof value === 'string' ? value.trim().toLowerCase() : '';

export function commercialOwner(collection: string, data: Record<string, any> | null | undefined): string {
  if (MANAGED_PORTFOLIO_COLLECTIONS.has(collection)) return normalizeUsername(data?.governanceOwner);
  return [data?.creator?.username, data?.ownerUsername, data?.creatorUsername, data?.createdBy,
    data?.userId, data?.uid, data?.author?.username].map(normalizeUsername).find(Boolean) || '';
}

export function canReadCommercialRecord(collection: string, data: Record<string, any>, actor: CommercialActor): boolean {
  if (!PRIVATE_COMMERCIAL_COLLECTIONS.has(collection) || actor.isAdmin) return true;
  if (!actor.username) return false;
  if (commercialOwner(collection, data) === actor.username) return true;
  if (collection === 'estimates' && (data.isLocalOnly === true || data.storageScope === 'local_only' ||
      data.privacyLevel === 'local_only')) return false;
  const grants = MANAGED_PORTFOLIO_COLLECTIONS.has(collection) ? data.governanceReaders : data.allowedUsers;
  return Array.isArray(grants) && grants.some((name) => normalizeUsername(name) === actor.username);
}
