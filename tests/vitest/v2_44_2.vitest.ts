import { describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { isValidProcessedEstimateRecord } from '../../src/hooks/useEstimatesMirror';

const rootDir = path.resolve(__dirname, '../..');

describe('Cisco Automated v2.44.2 — Estabilidad Dashboard, Calculadora en Navbar & P0 Críticos', () => {
  it('isValidProcessedEstimateRecord excluye fantasmas 0-items/$0, ARCHIVED, PENDING_DELETE y detailStaging', () => {
    expect(
      isValidProcessedEstimateRecord({
        id: 'est_ghost_1',
        estimateId: 'NA',
        itemsCount: 0,
        items: [],
        currentAmount: 0,
        baselineV0Amount: 0,
      })
    ).toBe(false);

    expect(
      isValidProcessedEstimateRecord({
        id: 'est_staging_1',
        estimateId: '123',
        itemsCount: 5,
        currentAmount: 1000,
        detailStaging: true,
      } as any)
    ).toBe(false);

    expect(
      isValidProcessedEstimateRecord({
        id: 'est_pending_del',
        estimateId: '123',
        itemsCount: 5,
        currentAmount: 1000,
        lifecycleState: 'PENDING_DELETE',
      })
    ).toBe(false);

    expect(
      isValidProcessedEstimateRecord({
        id: 'est_real_1',
        estimateId: 'ABC123',
        itemsCount: 3,
        currentAmount: 1500,
        baselineV0Amount: 1200,
      })
    ).toBe(true);
  });

  it('Calculadora Rápida permanece junto a Quick Ingest en Navbar y removida de Sidebar, Dashboard, Drawer y Cotizador vacío', () => {
    const navbarCode = fs.readFileSync(path.join(rootDir, 'src', 'components', 'Navbar.tsx'), 'utf8');
    const sidebarCode = fs.readFileSync(path.join(rootDir, 'src', 'components', 'Sidebar.tsx'), 'utf8');
    const dashboardCode = fs.readFileSync(path.join(rootDir, 'src', 'components', 'DashboardView.tsx'), 'utf8');
    const drawerCode = fs.readFileSync(path.join(rootDir, 'src', 'components', 'mobile', 'MobileMenuDrawer.tsx'), 'utf8');
    const appCode = fs.readFileSync(path.join(rootDir, 'src', 'App.tsx'), 'utf8');

    expect(navbarCode).toContain('Quick Ingest');
    expect(navbarCode).toContain('Calc. Rápida');
    expect(sidebarCode).not.toContain("id: 'quick_calc'");
    expect(dashboardCode).not.toContain('btn-dashboard-quick-calc');
    expect(drawerCode).not.toContain("handleNav('quick_calc')");
    expect(appCode).not.toContain('Calculadora Rápida (Sin Excel)');
  });

  it('desktop_window.py importa threading y define APP_VERSION para puentes Edge', () => {
    const pyScript = `
import ast
with open('desktop_app/desktop_window.py', encoding='utf-8') as f:
    src = f.read()
tree = ast.parse(src)
imports = {alias.name for node in ast.walk(tree) if isinstance(node, ast.Import) for alias in node.names}
assert 'threading' in imports, imports
assigns = {t.id for node in tree.body if isinstance(node, ast.Assign) for t in node.targets if isinstance(t, ast.Name)}
assert 'APP_VERSION' in assigns, assigns
print('OK')
`;
    const out = execFileSync('python', ['-c', pyScript], { cwd: rootDir, encoding: 'utf8' });
    expect(out.trim()).toBe('OK');
  });

  it('excelEngine.ts protege healedPera con healedSandia; catalogRules.ts y aiBomExtractor.ts corrigen Fast Track Batch y Edge AI en Desktop', () => {
    const excelCode = fs.readFileSync(path.join(rootDir, 'src', 'core', 'excelEngine.ts'), 'utf8');
    expect(excelCode).toContain('if (healedSandia && snap.manzana > 0 && snap.mango && snap.mango > 1 && healedPera > snap.manzana * 1.05)');

    const catalogCode = fs.readFileSync(path.join(rootDir, 'src', 'modules', 'configuriator', 'catalogRules.ts'), 'utf8');
    expect(catalogCode).toContain('const { items: batchItems } = await getFastTrackItemsBatch(allCandidates);');

    const aiCode = fs.readFileSync(path.join(rootDir, 'src', 'modules', 'configuriator', 'aiBomExtractor.ts'), 'utf8');
    expect(aiCode).toContain("Boolean((window as any).pywebview?.api?.edge_ai_proxy)");
  });

  it('firestoreService.ts hidrata IDB antes de getLocalEstimatesCache, deduplica getCloudEstimates y valida detalle antes de escribir vault', () => {
    const fsCode = fs.readFileSync(path.join(rootDir, 'src', 'modules', 'cloud', 'firestoreService.ts'), 'utf8');
    expect(fsCode).toContain('estimatesCloudFetchInFlight');
    expect(fsCode).toContain('hydrateEstimatesMirrorFromIdb().catch');
    expect(fsCode).toContain('reconciledSessionAttemptedKeys');
    expect(fsCode).toContain('Guard D2-02:');
  });
});
