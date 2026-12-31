import { getPendingOfflineActions, persistOfflineQueueItem, removeQueuedActionsById, type OfflineActionType } from '../../core/storage/offlineSyncQueue';

type PortfolioRecord = { id: string; updatedAt?: string; isSeed?: boolean };
type QueueConfig<T extends PortfolioRecord> = {
  save: OfflineActionType;
  bulk: OfflineActionType;
  delete: OfflineActionType;
  payloadKey: string;
  bulkKey: string;
  push: (records: T[]) => Promise<{ uploaded: number; failed: T[]; error?: string }>;
  pushDelete: (id: string) => Promise<{ success: boolean; error?: string }>;
};

export async function reconcilePortfolioQueue<T extends PortfolioRecord>(
  remote: T[], local: T[], remoteComplete: boolean, tombstones: Set<string>, config: QueueConfig<T>, isCurrent: () => boolean,
) {
  const records = new Map([...(!remoteComplete ? local : []), ...remote].filter((record) => !tombstones.has(record.id)).map((record) => [record.id, record]));
  const remoteById = new Map(remote.map((record) => [record.id, record]));
  let uploadedCount = 0;
  let failedCount = 0;
  let error: string | undefined;
  const queue = await getPendingOfflineActions();
  for (const item of queue) {
    if (!isCurrent()) break;
    if (item.action === config.delete) {
      const id = typeof item.payload === 'string' ? item.payload : item.payload?.id;
      if (!id) continue;
      records.delete(id);
      const result = await config.pushDelete(id);
      if (result.success) await removeQueuedActionsById([item.id]);
      else { failedCount++; error = result.error; }
      continue;
    }
    if (item.action !== config.save && item.action !== config.bulk) continue;
    const input: T[] = item.action === config.save ? [item.payload?.[config.payloadKey] || item.payload]
      : Array.isArray(item.payload) ? item.payload : item.payload?.[config.bulkKey] || [];
    const candidates = input.filter((record) => {
      if (!record?.id || tombstones.has(record.id) || record.isSeed) return false;
      const current = remoteById.get(record.id);
      return !current?.updatedAt || !record.updatedAt || current.updatedAt < record.updatedAt;
    });
    const result = await config.push(candidates);
    uploadedCount += result.uploaded;
    failedCount += result.failed.length;
    if (result.error) error = result.error;
    for (const record of candidates) records.set(record.id, record);
    if (!result.failed.length) await removeQueuedActionsById([item.id]);
    else if (item.action === config.bulk && result.failed.length < input.length) {
      const payload = Array.isArray(item.payload) ? result.failed : { ...item.payload, [config.bulkKey]: result.failed };
      await persistOfflineQueueItem({ ...item, payload });
    }
  }
  return { records: [...records.values()], uploadedCount, failedCount, error };
}
