// ============================================================================
// CISCO AUTOMATED v2.1 - DSV EML WEB WORKER (COMLINK ASYNC BACKGROUND PARSER)
// ============================================================================

import * as Comlink from 'comlink';
import { parseCiscoEml, parseJorgeEml } from './emlParser';
import { ParsedCiscoEmlSchema, ParsedJorgeEmlSchema } from './schemas';

export const dsvEmlWorker = {
  processCiscoEmail: (rawEml: string, fileName: string) => {
    const rawParsed = parseCiscoEml(rawEml, fileName);
    const result = ParsedCiscoEmlSchema.safeParse(rawParsed);
    const payload = result.success ? result.data : rawParsed;
    const buf = (payload as any)?.bomAttachment?.buffer;
    return buf instanceof ArrayBuffer ? Comlink.transfer(payload, [buf]) : payload;
  },

  processJorgeEmail: (rawEml: string, fileName: string) => {
    const rawParsed = parseJorgeEml(rawEml, fileName);
    const result = ParsedJorgeEmlSchema.safeParse(rawParsed);
    const payload = result.success ? result.data : rawParsed;
    const buf = (payload as any)?.bomAttachment?.buffer;
    return buf instanceof ArrayBuffer ? Comlink.transfer(payload, [buf]) : payload;
  },
};

export type DsvEmlWorkerType = typeof dsvEmlWorker;

if (typeof self !== 'undefined') {
  Comlink.expose(dsvEmlWorker);
}
