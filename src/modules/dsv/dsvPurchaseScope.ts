import type { Dsv48LineItem } from './types';

export function createDsvPurchaseScope(input: {
  source: string;
  excludedRows?: ReadonlySet<number>;
  sourceRows: readonly { rowIdx: number; lineNumber: string }[];
  includedRows: readonly Pick<Dsv48LineItem, 'soLineNum' | 'ciscoStandardPartNumber' | 'productQuantity'>[];
}) {
  return {
    source: input.source,
    excludedSourceLines: input.sourceRows.filter((row) => input.excludedRows?.has(row.rowIdx))
      .map((row) => ({ row: row.rowIdx, line: row.lineNumber })),
    included: input.includedRows.map((row) => ({ line: row.soLineNum, sku: row.ciscoStandardPartNumber, quantity: row.productQuantity })),
  };
}
