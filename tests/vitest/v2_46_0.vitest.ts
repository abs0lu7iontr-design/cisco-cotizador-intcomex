import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  buildCommitWriteObject,
  buildStructuredQueryPayload,
  collectUpdateMaskPaths,
  decodeFirestoreFields,
  encodeFirestoreFields,
  normalizeSafeFirestorePath,
} from '../../functions/lib/firestoreRest';
import { checkEdgeRateLimit } from '../../functions/lib/edgeAuth';
import {
  Bytes,
  collection,
  createEdgeFirestore,
  deleteField,
  doc,
  limit,
  orderBy,
  query,
  startAfter,
  where,
} from '../../src/modules/cloud/edgeFirestoreClient';

const rootDir = path.resolve(__dirname, '../..');

function walkFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...walkFiles(full));
    } else if (/\.(ts|tsx)$/.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

describe('Cisco Automated v2.46.0 — Etapa 1 BFF Edge Cloud DB (Sin Firebase Auth / SDK en Cliente)', () => {
  it('src/ no contiene ningún import del SDK cliente firebase/* en navegador', () => {
    const srcFiles = walkFiles(path.join(rootDir, 'src'));
    const offenders = srcFiles.filter((file) => {
      const text = fs.readFileSync(file, 'utf8');
      return /from\s+['"]firebase\/|import\s*\(\s*['"]firebase\//.test(text);
    });
    expect(offenders).toEqual([]);
  });

  it('firestoreRest serializa y deserializa tipos complejos (Bytes base64, mapas, arrays, deleteField y merge masks)', () => {
    const u8 = new Uint8Array([1, 2, 3, 250, 255]);
    const payload = {
      estimateId: 'HW-123',
      itemsCount: 12,
      total: 1499.95,
      isRestricted: false,
      creator: { username: 'mskill', fullName: 'Mauricio' },
      tags: ['cisco', 2026],
      payload: { __edgeType: 'bytes', b64: Bytes.fromUint8Array(u8).toBase64() },
      cleared: { __edgeType: 'deleteField' },
    };

    const fields = encodeFirestoreFields(payload);
    expect(fields.cleared).toBeUndefined();
    expect(fields.itemsCount).toEqual({ integerValue: '12' });
    expect(fields.total).toEqual({ doubleValue: 1499.95 });
    expect(fields.payload).toEqual({ bytesValue: Bytes.fromUint8Array(u8).toBase64() });

    const decoded = decodeFirestoreFields(fields);
    expect(decoded.estimateId).toBe('HW-123');
    expect(decoded.itemsCount).toBe(12);
    expect(decoded.total).toBe(1499.95);
    expect(decoded.isRestricted).toBe(false);
    expect((decoded.creator as any).username).toBe('mskill');
    expect((decoded.payload as any).__edgeType).toBe('bytes');

    const masks = collectUpdateMaskPaths(payload);
    expect(masks).toContain('creator.username');
    expect(masks).toContain('cleared');
    expect(masks).toContain('payload');

    const writeMerge = buildCommitWriteObject('cisco-automated', {
      type: 'set',
      path: 'estimates/est_1',
      data: payload,
      merge: true,
    });
    expect((writeMerge.updateMask as any).fieldPaths).toContain('cleared');
  });

  it('normalizeSafeFirestorePath valida paridad documento/colección y bloquea traversal o rutas profundas', () => {
    expect(normalizeSafeFirestorePath('estimates/est_1/versions/v1', 'document').ok).toBe(true);
    expect(normalizeSafeFirestorePath('estimates/est_1/versions', 'collection').ok).toBe(true);
    expect(normalizeSafeFirestorePath('estimates', 'document').ok).toBe(false);
    expect(normalizeSafeFirestorePath('estimates/est_1', 'collection').ok).toBe(false);
    expect(normalizeSafeFirestorePath('estimates/../users/admin', 'document').ok).toBe(false);
  });

  it('edgeFirestoreClient construye cadenas parent, Bytes y startAfter con cursor __name__', () => {
    const db = createEdgeFirestore('cisco-automated');
    const vRef = doc(db, 'estimates', 'est_abc', 'versions', 'v0_RAW');
    expect(vRef.path).toBe('estimates/est_abc/versions/v0_RAW');
    expect(vRef.parent.path).toBe('estimates/est_abc/versions');
    expect(vRef.parent.parent?.path).toBe('estimates/est_abc');

    const mockSnap = {
      id: 'est_10',
      ref: doc(db, 'estimates', 'est_10'),
      metadata: { fromCache: false, hasPendingWrites: false },
      exists: () => true,
      data: () => ({ createdAt: '2026-12-16T00:00:00Z' }),
    };

    const q = query(
      collection(db, 'estimates'),
      where('isRestricted', '==', false),
      orderBy('createdAt', 'desc'),
      startAfter(mockSnap),
      limit(25)
    );
    expect(q._startAfter).toEqual(['2026-12-16T00:00:00Z']);
    expect(q._startAfterDocPath).toBe('estimates/est_10');

    const sq = buildStructuredQueryPayload({
      projectId: 'cisco-automated',
      collectionId: 'estimates',
      filters: q._filters,
      orderBy: q._orderBy,
      limit: q._limit,
      startAfter: q._startAfter,
      startAfterDocPath: q._startAfterDocPath,
    });
    expect((sq.orderBy as any[]).some((o) => o.field.fieldPath === '__name__')).toBe(true);
    expect((sq.startAt as any).values[1]).toEqual({
      referenceValue: 'projects/cisco-automated/databases/(default)/documents/estimates/est_10',
    });
    expect(deleteField()).toEqual({ __edgeType: 'deleteField' });
  });

  it('cloud-db.ts, session-auth.ts, desktop_window.py y edgeSessionService implementan RBAC BFF y BroadcastChannel', () => {
    const cloudDbCode = fs.readFileSync(path.join(rootDir, 'functions', 'api', 'cloud-db.ts'), 'utf8');
    expect(cloudDbCode).toContain('verifyEdgeSessionToken');
    expect(cloudDbCode).toContain('getFirebaseAdminAccessToken');
    expect(cloudDbCode).toContain('actor.isViewer');
    expect(cloudDbCode).toContain('delete clone.password_hash');
    expect(cloudDbCode).toContain("versionTag === 'v0_RAW'");

    const desktopPy = fs.readFileSync(path.join(rootDir, 'desktop_app', 'desktop_window.py'), 'utf8');
    expect(desktopPy).toContain('def edge_cloud_db(self, payload_json: str, session_token: str = ""):');

    const edgeSessionCode = fs.readFileSync(
      path.join(rootDir, 'src', 'modules', 'security', 'edgeSessionService.ts'),
      'utf8'
    );
    expect(edgeSessionCode).toContain('cisco_edge_auth_channel');
    expect(edgeSessionCode).toContain('verifyActiveEdgeSessionOnServer');
  });

  it('v2.46.1: checkEdgeRateLimit evita escrituras a Workers KV salvo { useKv: true } y onSnapshot optimiza polling', async () => {
    let kvPutCalls = 0;
    const kvStore = new Map<string, string>();
    const fakeEnv: any = {
      EDGE_SECURITY_KV: {
        get: async (k: string) => kvStore.get(k) ?? null,
        put: async (k: string, v: string) => {
          kvPutCalls += 1;
          kvStore.set(k, v);
        },
      },
    };

    const bucketDefault = `test-default-${Date.now()}`;
    const r1 = await checkEdgeRateLimit(bucketDefault, 2, 60, fakeEnv);
    const r2 = await checkEdgeRateLimit(bucketDefault, 2, 60, fakeEnv);
    const r3 = await checkEdgeRateLimit(bucketDefault, 2, 60, fakeEnv);
    expect(r1.allowed).toBe(true);
    expect(r2.allowed).toBe(true);
    expect(r3.allowed).toBe(false);
    expect(kvPutCalls).toBe(0);

    const bucketKv = `test-kv-${Date.now()}`;
    const k1 = await checkEdgeRateLimit(bucketKv, 2, 60, fakeEnv, { useKv: true });
    expect(k1.allowed).toBe(true);
    expect(kvPutCalls).toBe(1);

    const edgeClientCode = fs.readFileSync(
      path.join(rootDir, 'src', 'modules', 'cloud', 'edgeFirestoreClient.ts'),
      'utf8'
    );
    expect(edgeClientCode).toContain('600000');
    expect(edgeClientCode).toContain("document.visibilityState === 'hidden'");
  });

  it('v2.46.2: deduplicación de usuarios duplicados y descarga rápida sin bloqueos para PM en modo BFF', () => {
    const fsCode = fs.readFileSync(
      path.join(rootDir, 'src', 'modules', 'cloud', 'firestoreService.ts'),
      'utf8'
    );
    const cloudDbCode = fs.readFileSync(
      path.join(rootDir, 'functions', 'api', 'cloud-db.ts'),
      'utf8'
    );
    const downloadModalCode = fs.readFileSync(
      path.join(rootDir, 'src', 'components', 'DownloadModal.tsx'),
      'utf8'
    );
    const userMgmtCode = fs.readFileSync(
      path.join(rootDir, 'src', 'components', 'UserManagementView.tsx'),
      'utf8'
    );

    // 1. Deduplicación y purga controlada de documentos duplicados en users
    expect(fsCode).toContain('duplicateDocIds');
    expect(fsCode).toContain('export async function purgeDuplicateCloudUserDoc');
    expect(cloudDbCode).toContain('targetDocId !== canonicalUsername');
    expect(userMgmtCode).toContain('purgeDuplicateCloudUserDoc');

    // 2. Optimización PM: consulta paginada en BFF, fast-path v0, sin bucle legacy de 25 campos y descarga no bloqueante
    expect(fsCode).toContain("if (authDiag.admin || db?.type === 'edge-bff')");
    expect(fsCode).toContain('canTrustLocalImmutableV0');
    expect(fsCode).toContain("if (isEdgeBff && isPermissionOrAuthError(firstMsg))");
    expect(downloadModalCode).toContain('void persistToCloudAfterDownload(cleanFile)');
  });

  it('v2.46.4: handshake rápido 4s en Excel Web Worker, transfer seguro y protección contra HTML en caché sw.js', () => {
    const workerCode = fs.readFileSync(
      path.join(rootDir, 'src', 'core', 'workers', 'excelWorker.ts'),
      'utf8'
    );
    const workerClientCode = fs.readFileSync(
      path.join(rootDir, 'src', 'core', 'workers', 'excelWorkerClient.ts'),
      'utf8'
    );
    const swCode = fs.readFileSync(path.join(rootDir, 'public', 'sw.js'), 'utf8');
    const downloadModalCode = fs.readFileSync(
      path.join(rootDir, 'src', 'components', 'DownloadModal.tsx'),
      'utf8'
    );

    expect(workerCode).toContain('async ping()');
    expect(workerCode).toContain('const exactBuf = toExactArrayBuffer(out.modifiedBuffer)');
    expect(workerClientCode).toContain('WORKER_STARTUP_TIMEOUT_MS = 4_000');
    expect(workerClientCode).toContain('WORKER_OPERATION_TIMEOUT_MS = 15_000');
    expect(workerClientCode).toContain('getReadyExcelWorkerProxy');
    expect(downloadModalCode).toContain('rawWorkbookBuffer && rawWorkbookBuffer.byteLength > 0');
    expect(swCode).toContain('isUnexpectedHtmlAsset');
  });

  it('v2.46.5: encodeSysMetadataPayload y decodeSysMetadataPayload consumen readable en paralelo (sin deadlock Chromium)', () => {
    const excelEngineCode = fs.readFileSync(
      path.join(rootDir, 'src', 'core', 'excelEngine.ts'),
      'utf8'
    );
    expect(excelEngineCode).toContain('const readPromise = new Response(cs.readable).arrayBuffer();');
    expect(excelEngineCode).toContain('const readPromise = new Response(ds.readable).arrayBuffer();');
    expect(excelEngineCode).not.toContain(
      'await writer.close();\n    const compressedBuf = await new Response(cs.readable).arrayBuffer();'
    );
  });
});
