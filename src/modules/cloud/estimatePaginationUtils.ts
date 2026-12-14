import type { CloudEstimateRecord } from './types';
import { compareDatesUnknownLast, extractYearMonth } from '../../utils/dateUtils';

/**
 * Required Firestore index specification for cursor pagination:
 * Collection: `estimates`
 * Fields: `createdAt` (DESCENDING), `__name__` (DESCENDING)
 */
export const ESTIMATES_FIRESTORE_INDEX_SPEC =
  'COLLECTION: estimates | FIELDS: createdAt DESC, __name__ DESC';

export interface EstimatePaginationCursor {
  createdAt: string;
  id: string;
}

export interface EstimateQueryOptions {
  pageSize?: number;
  cursor?: EstimatePaginationCursor | null;
  searchQuery?: string;
  filterCreator?: string;
  filterMonth?: string;
}

export interface EstimatePaginatedResult {
  success: boolean;
  items: CloudEstimateRecord[];
  allMatchedCount: number;
  totalLoadedRecords: number;
  nextCursor: EstimatePaginationCursor | null;
  hasMore: boolean;
  fromCacheOnly: boolean;
  indexSpec: string;
  error?: string;
}

/**
 * Deterministic comparator for CloudEstimateRecord:
 * 1. Valid `createdAt` descending, with unknown/empty dates always sorted last.
 * 2. Tie-breaker by `id` descending (and `estimateId` descending) so identical timestamps never shift across pages.
 */
export function compareEstimateRecordsDeterministic(
  a: Pick<CloudEstimateRecord, 'id' | 'estimateId' | 'createdAt'>,
  b: Pick<CloudEstimateRecord, 'id' | 'estimateId' | 'createdAt'>
): number {
  const cmpDate = compareDatesUnknownLast(a.createdAt, b.createdAt, 'desc');
  if (cmpDate !== 0) return cmpDate;
  const idA = String(a.id || a.estimateId || '');
  const idB = String(b.id || b.estimateId || '');
  // Locale-independent UTF-16 code-point tie-breaker matching Firestore `__name__ DESC`
  if (idB > idA) return 1;
  if (idB < idA) return -1;
  return 0;
}

/**
 * Pure cursor-based pagination and full-dataset filtering helper.
 * Applies search and filters across the ENTIRE dataset (including >300 historical records),
 * orders deterministically with ID tie-breaker, and returns the requested page slice + nextCursor.
 */
export function paginateAndFilterEstimates(
  records: CloudEstimateRecord[],
  options: EstimateQueryOptions = {}
): Omit<EstimatePaginatedResult, 'fromCacheOnly' | 'error'> {
  const pageSize = Math.max(1, Math.min(options.pageSize || 50, 500));
  const q = (options.searchQuery || '').trim().toLowerCase();
  const filterCreator = options.filterCreator || 'ALL';
  const filterMonth = options.filterMonth || 'ALL';

  const sorted = [...records].sort(compareEstimateRecordsDeterministic);

  const matched = sorted.filter((est) => {
    const matchesSearch =
      !q ||
      (est.estimateId || '').toLowerCase().includes(q) ||
      (est.dealId || '').toLowerCase().includes(q) ||
      (est.partnerName || '').toLowerCase().includes(q) ||
      (est.clientFinalName || '').toLowerCase().includes(q) ||
      (est.originalFileName || '').toLowerCase().includes(q) ||
      (est.creator?.username || '').toLowerCase().includes(q) ||
      (est.creator?.fullName || '').toLowerCase().includes(q);

    const matchesCreator =
      filterCreator === 'ALL' || est.creator?.username === filterCreator;

    const estMonth = extractYearMonth(est.createdAt);
    const matchesMonth = filterMonth === 'ALL' || estMonth === filterMonth;

    return matchesSearch && matchesCreator && matchesMonth;
  });

  let startIndex = 0;
  if (options.cursor && (options.cursor.id || options.cursor.createdAt !== undefined)) {
    const cursorIdx = matched.findIndex(
      (item) =>
        item.id === options.cursor!.id &&
        (item.createdAt || '') === (options.cursor!.createdAt || '')
    );
    if (cursorIdx >= 0) {
      startIndex = cursorIdx + 1;
    } else {
      // If exact cursor document was deleted/updated, advance to first item strictly after cursor in deterministic order
      const cursorProbe: Pick<CloudEstimateRecord, 'id' | 'estimateId' | 'createdAt'> = {
        id: options.cursor.id,
        estimateId: options.cursor.id,
        createdAt: options.cursor.createdAt,
      };
      const firstAfter = matched.findIndex(
        (item) => compareEstimateRecordsDeterministic(cursorProbe, item) < 0
      );
      startIndex = firstAfter >= 0 ? firstAfter : matched.length;
    }
  }

  const pageItems = matched.slice(startIndex, startIndex + pageSize);
  const hasMore = startIndex + pageSize < matched.length;
  const lastItem = pageItems.length > 0 ? pageItems[pageItems.length - 1] : null;
  const nextCursor: EstimatePaginationCursor | null =
    hasMore && lastItem
      ? { createdAt: lastItem.createdAt || '', id: lastItem.id || '' }
      : null;

  return {
    success: true,
    items: pageItems,
    allMatchedCount: matched.length,
    totalLoadedRecords: sorted.length,
    nextCursor,
    hasMore,
    indexSpec: ESTIMATES_FIRESTORE_INDEX_SPEC,
  };
}

