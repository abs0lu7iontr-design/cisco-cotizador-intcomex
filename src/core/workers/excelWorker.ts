// ============================================================================
// CISCO AUTOMATED v2.37.0 - DEDICATED EXCEL WEB WORKER (COMLINK)
// Procesa archivos .xlsx y .xls (BIFF8/XML) fuera del hilo principal de React
// preservando 100% la Política Comercial Opción A y el motor oficial excelEngine.
// ============================================================================

import * as Comlink from 'comlink';
import type { EstimateExportGroupingOptions } from '../excelEngine';
import type { Dsv48LineItem } from '../../modules/dsv/types';
import type {
  CcwrHeaderInfo,
  CcwrLineItem,
  CcwrQuoteParameters,
  CcwrFinancialSummary,
} from '../../modules/ccwrQuote/ccwrTypes';
import type { ProposalExportMetadata } from '../../modules/estimate/nativeProposalExporter';
import type {
  HomologatedProposal,
  ProposalPrioritySortMode,
} from '../../modules/configuriator/catalogRules';
import type { CcwAssembledRow } from '../../modules/configuriator/ccwExcelGenerator';
import type { ExtractedRequirementResult } from '../../modules/configuriator/aiBomExtractor';
import type { EstimateHeaderInfo, EstimateLineItem, OverrideRuleType, ProcessedEstimateResult, QuoteParameters } from '../types';
import type { BuildWorkbookMeta, EndCustomerReportRow } from '../../modules/cloud/endCustomerReportExporter';

function toExactArrayBuffer(raw: ArrayBuffer | Uint8Array): ArrayBuffer {
  if (raw instanceof ArrayBuffer) return raw;
  return raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer;
}

const excelWorkerApi = {
  async ping(): Promise<true> {
    return true;
  },

  async generateExecutiveWorkbook(rows: EndCustomerReportRow[], meta: BuildWorkbookMeta): Promise<ArrayBuffer> {
    const { buildEndCustomerReportWorkbook } = await import('../../modules/cloud/endCustomerReportExporter');
    const bytes = toExactArrayBuffer(await buildEndCustomerReportWorkbook(rows, meta));
    return Comlink.transfer(bytes, [bytes]);
  },

  async parseEstimate(
    arrayBuffer: ArrayBuffer,
    params: QuoteParameters,
    fileName: string,
    overrides?: Record<number, OverrideRuleType>,
    promoNetPrices?: Record<number, number>,
    options?: { forceParams?: boolean; skipTypeCheck?: boolean }
  ): Promise<{ result: ProcessedEstimateResult }> {
    const { parseEstimateWorkbook } = await import('../excelEngine');
    const res = await parseEstimateWorkbook(arrayBuffer, params, fileName, overrides, promoNetPrices, options);
    // Avoid cloning multi-MB workbookBuffer back across worker thread boundary; client keeps its own copy
    return {
      result: {
        ...res.result,
        workbookBuffer: undefined,
      },
    };
  },

  async generateOptimized(
    arrayBuffer: ArrayBuffer,
    params: QuoteParameters,
    fileName: string,
    overrides?: Record<number, OverrideRuleType>,
    promoNetPrices?: Record<number, number>,
    preCalculatedResult?: ProcessedEstimateResult,
    exportOptions?: EstimateExportGroupingOptions
  ) {
    const { generateOptimizedWorkbook } = await import('../excelEngine');
    const out = await generateOptimizedWorkbook(
      arrayBuffer,
      params,
      fileName,
      overrides,
      promoNetPrices,
      preCalculatedResult,
      exportOptions
    );
    const exactBuf = toExactArrayBuffer(out.modifiedBuffer);
    return Comlink.transfer(
      {
        result: {
          ...out.result,
          workbookBuffer: undefined,
        },
        modifiedBuffer: exactBuf,
      },
      [exactBuf]
    );
  },

  async synthesizeOfficialWorkbook(
    result: ProcessedEstimateResult,
    params: QuoteParameters,
    overrides?: Record<number, OverrideRuleType>,
    exportOptions?: EstimateExportGroupingOptions
  ): Promise<ArrayBuffer> {
    const { synthesizeOfficialEstimateWorkbook } = await import('../excelEngine');
    const raw = await synthesizeOfficialEstimateWorkbook(result, params, overrides, exportOptions);
    const exact = toExactArrayBuffer(raw);
    return Comlink.transfer(exact, [exact]);
  },

  async generateErpTemplate(
    items: readonly EstimateLineItem[],
    headerInfo?: EstimateHeaderInfo,
    partnerName?: string,
    clientName?: string
  ): Promise<ArrayBuffer> {
    const { generateErpTemplateWorkbook } = await import('../erpExportHelper');
    const raw = await generateErpTemplateWorkbook(items, headerInfo, partnerName, clientName);
    const exact = toExactArrayBuffer(raw);
    return Comlink.transfer(exact, [exact]);
  },

  async generateCommercialPdf(
    result: ProcessedEstimateResult,
    params: QuoteParameters,
    meta?: ProposalExportMetadata
  ): Promise<{ bytes: Uint8Array; filename: string; pageCount: number }> {
    const { generateCommercialPdfBuffer } = await import('../../modules/estimate/nativeProposalExporter');
    const out = await generateCommercialPdfBuffer(result, params, meta);
    const exact = toExactArrayBuffer(out.bytes);
    const wrapped = new Uint8Array(exact);
    return Comlink.transfer({ bytes: wrapped, filename: out.filename, pageCount: out.pageCount }, [exact]);
  },

  async detectFileType(arrayBuffer: ArrayBuffer) {
    const { detectCiscoFileType } = await import('../fileTypeDetector');
    return detectCiscoFileType(arrayBuffer);
  },

  async parseDsvBom(arrayBuffer: ArrayBuffer, fileName: string) {
    const { parseRawDealBom } = await import('../../modules/dsv/dsvBomParser');
    return parseRawDealBom(arrayBuffer, fileName);
  },

  async generateCleanDsvWorkbook(dsvRows: Dsv48LineItem[], customFilename?: string) {
    const { generateCleanDsvWorkbook } = await import('../../modules/dsv/dsvEngine');
    const out = await generateCleanDsvWorkbook(dsvRows, customFilename);
    const exact = toExactArrayBuffer(out.buffer);
    return Comlink.transfer({ buffer: exact, fileName: out.fileName }, [exact]);
  },

  async parseCcwrQuote(arrayBuffer: ArrayBuffer, fileName: string) {
    const { parseCcwrWorkbook } = await import('../../modules/ccwrQuote/ccwrParser');
    return parseCcwrWorkbook(arrayBuffer, fileName);
  },

  async generateCcwrExcel(
    items: CcwrLineItem[],
    headerInfo: CcwrHeaderInfo,
    params: CcwrQuoteParameters,
    summary: CcwrFinancialSummary,
    onlyServicesWithCost: boolean
  ): Promise<ArrayBuffer> {
    const { generateCcwrQuoteExcel } = await import('../../modules/ccwrQuote/ccwrExcelExporter');
    const raw = await generateCcwrQuoteExcel(items, headerInfo, params, summary, onlyServicesWithCost);
    const exact = toExactArrayBuffer(raw);
    return Comlink.transfer(exact, [exact]);
  },

  async generateProposalsComparison(payload: {
    req: ExtractedRequirementResult;
    proposalsByItemIdx: Record<number, HomologatedProposal[]>;
    sortMode: ProposalPrioritySortMode;
    assembledRows: CcwAssembledRow[];
    pureGplMode?: boolean;
  }) {
    const { generateProposalsComparisonWorkbook: genComp } = await import(
      '../../modules/configuriator/ccwExcelGenerator'
    );
    const out = await genComp(payload);
    const exact = toExactArrayBuffer(out.buffer);
    return Comlink.transfer({ buffer: exact, filename: out.filename }, [exact]);
  },
};

export type ExcelWorkerApi = typeof excelWorkerApi;

Comlink.expose(excelWorkerApi);
