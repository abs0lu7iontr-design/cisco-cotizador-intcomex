// ============================================================================
// CLOUDFLARE PAGES FUNCTIONS: /api/mcp
// Authenticated Model Context Protocol (MCP) JSON-RPC 2.0 Server Endpoint
// Exposes Cisco Automated's commercial Opción A pricing engine, EOL 2026
// catalog verification, and commercial rules to AI assistants securely.
// ============================================================================

import { buildEdgeCorsHeaders, verifyEdgeCsrfOrigin } from '../../src/utils/edgeCors';
import {
  checkEdgeRateLimit,
  EdgeEnv,
  timingSafeEqualStr,
  verifyEdgeSessionToken,
} from '../lib/edgeAuth';
import {
  calculateLineItemCosts,
  convertUsdToCurrency,
  DEFAULT_CURRENCY_RATES,
  type CurrencyCode,
} from '../../src/core/calculations';
import { EOL_CATALOG_2026 } from '../../src/modules/configuriator/catalogRules';

const DEFAULT_COMMERCIAL_PARAMS = {
  internacionPct: 7,
  arancelPct: 6,
  margenPct: 5,
};

export interface McpToolDefinition {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

export const MCP_TOOLS: McpToolDefinition[] = [
  {
    name: 'calculate_cisco_price_option_a',
    description:
      'Calcula precio de venta Intcomex Chile bajo Política Comercial Opción A (ROS: Costo / (1 - Margen%), Internación 7% tangible, Arancel 6% en SKUs terminados en "=", redondeo Half-Up USD 2 / CLP 0 / UF 4 dec.).',
    inputSchema: {
      type: 'object',
      properties: {
        partNumber: { type: 'string', description: 'SKU Cisco (ej. C9200L-24P-4X-E o CAB-ACA=)' },
        description: { type: 'string', description: 'Descripción opcional del ítem' },
        qty: { type: 'number', description: 'Cantidad (>0)', default: 1 },
        unitNetPriceUsd: { type: 'number', description: 'Costo unitario neto Cisco en USD' },
        internacionPct: { type: 'number', description: '% Internación (default 7)', default: 7 },
        arancelPct: { type: 'number', description: '% Arancel accesorios "=" (default 6)', default: 6 },
        margenPct: { type: 'number', description: '% Margen ROS (0–99, default 5)', default: 5 },
        currency: { type: 'string', enum: ['USD', 'CLP', 'UF'], default: 'USD' },
      },
      required: ['partNumber', 'unitNetPriceUsd'],
    },
  },
  {
    name: 'validate_cisco_sku_eol',
    description:
      'Consulta el catálogo oficial EOL/EoS 2026 de Cisco Automated para verificar si un SKU está obsoleto y obtener su reemplazo vigente en CCW.',
    inputSchema: {
      type: 'object',
      properties: {
        sku: { type: 'string', description: 'Part Number Cisco a validar (ej. WS-C2960X-24PS-L)' },
      },
      required: ['sku'],
    },
  },
  {
    name: 'get_commercial_margin_rules',
    description:
      'Devuelve las reglas comerciales oficiales vigentes de Cisco Automated (Política Opción A, clasificación de intangibles, Arancel 6% y límites de validación).',
    inputSchema: {
      type: 'object',
      properties: {},
    },
  },
];

export function executeMcpTool(name: string, args: Record<string, any> = {}): {
  isError?: boolean;
  content: Array<{ type: 'text'; text: string }>;
} {
  if (name === 'calculate_cisco_price_option_a') {
    const partNumber = String(args.partNumber || '').trim();
    const qty = Math.max(1, Number(args.qty) || 1);
    const unitNetPriceUsd = Number(args.unitNetPriceUsd);
    if (!partNumber || !Number.isFinite(unitNetPriceUsd) || unitNetPriceUsd < 0) {
      return {
        isError: true,
        content: [{ type: 'text', text: 'Parámetros inválidos: requiere partNumber y unitNetPriceUsd >= 0.' }],
      };
    }
    const params = {
      internacionPct: Number.isFinite(Number(args.internacionPct))
        ? Number(args.internacionPct)
        : DEFAULT_COMMERCIAL_PARAMS.internacionPct,
      arancelPct: Number.isFinite(Number(args.arancelPct))
        ? Number(args.arancelPct)
        : DEFAULT_COMMERCIAL_PARAMS.arancelPct,
      margenPct: Number.isFinite(Number(args.margenPct))
        ? Number(args.margenPct)
        : DEFAULT_COMMERCIAL_PARAMS.margenPct,
    };
    const priced = calculateLineItemCosts(
      unitNetPriceUsd,
      qty,
      partNumber,
      String(args.description || partNumber),
      params,
      undefined,
      '1.0'
    );
    const currency: CurrencyCode =
      args.currency === 'CLP' || args.currency === 'UF' ? args.currency : 'USD';
    const unitConverted = convertUsdToCurrency(priced.precioVentaUnitario, currency, DEFAULT_CURRENCY_RATES);
    const extConverted = convertUsdToCurrency(priced.precioVentaExtendido, currency, DEFAULT_CURRENCY_RATES);

    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify(
            {
              partNumber,
              qty,
              ruleType: priced.isIntangible
                ? 'INTANGIBLE_EXEMPT'
                : priced.llevaArancel
                ? 'ACCESSORY_ARANCEL'
                : 'HARDWARE_STANDARD',
              policy: 'Opción A (ROS: PV = Costo / (1 - Margen%))',
              currency,
              unitCostFinalUsd: priced.costoTotalUnitario,
              unitSalePrice: unitConverted,
              extendedSalePrice: extConverted,
              unitSalePriceUsd: priced.precioVentaUnitario,
              extendedSalePriceUsd: priced.precioVentaExtendido,
            },
            null,
            2
          ),
        },
      ],
    };
  }

  if (name === 'validate_cisco_sku_eol') {
    const sku = String(args.sku || '').trim().toUpperCase();
    if (!sku) {
      return { isError: true, content: [{ type: 'text', text: 'Parámetro sku requerido.' }] };
    }
    const exact = (EOL_CATALOG_2026 as Record<string, any>)[sku];
    const prefixMatchKey = !exact
      ? Object.keys(EOL_CATALOG_2026).find((k) => sku.startsWith(k) || k.startsWith(sku))
      : undefined;
    const matched = exact || (prefixMatchKey ? (EOL_CATALOG_2026 as Record<string, any>)[prefixMatchKey] : null);

    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify(
            {
              sku,
              isEol: Boolean(matched),
              matchedKey: exact ? sku : prefixMatchKey || null,
              replacement: matched || null,
              catalogSource: 'Cisco Automated EOL Catalog 2026',
            },
            null,
            2
          ),
        },
      ],
    };
  }

  if (name === 'get_commercial_margin_rules') {
    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify(
            {
              policy: 'Opción A — Margen Bruto sobre Venta (ROS)',
              formula: 'PV = CostoFinal / (1 - Margen%)',
              validMarginRangePct: '0% a 99% (valores >= 100% rechazados)',
              defaultParameters: DEFAULT_COMMERCIAL_PARAMS,
              arancelRule: '6% adicional sobre hardware tangible cuyo SKU termina en "="',
              exemptCategories: 'Licencias, suscripciones cloud y servicios SmartNet exentos de internación y arancel (0%)',
              currencyRounding: { USD: 2, CLP: 0, UF: 4, mode: 'Half-Up' },
            },
            null,
            2
          ),
        },
      ],
    };
  }

  return {
    isError: true,
    content: [{ type: 'text', text: `Herramienta MCP desconocida: ${name}` }],
  };
}

export const onRequestOptions: PagesFunction<EdgeEnv> = async (context) => {
  return new Response(null, {
    status: 204,
    headers: buildEdgeCorsHeaders(context.request, 'POST, OPTIONS'),
  });
};

export const onRequestPost: PagesFunction<EdgeEnv> = async (context) => {
  const corsHeaders = buildEdgeCorsHeaders(context.request, 'POST, OPTIONS');
  try {
    const env = (context.env || {}) as EdgeEnv;

    // Authorize via either MCP_API_KEY Bearer token OR authenticated Edge session
    const authHeader = (context.request.headers.get('Authorization') || '').trim();
    const expectedMcpKey = String(env.MCP_API_KEY || '').trim();
    let authorizedActor = '';

    if (expectedMcpKey && authHeader.startsWith('Bearer ')) {
      const provided = authHeader.slice(7).trim();
      if (timingSafeEqualStr(provided, expectedMcpKey)) {
        authorizedActor = 'mcp-api-key';
      }
    }

    if (!authorizedActor) {
      const csrf = verifyEdgeCsrfOrigin(context.request);
      if (!csrf.ok) {
        return Response.json(
          { jsonrpc: '2.0', id: null, error: { code: -32001, message: csrf.error || 'CSRF rejected' } },
          { status: 403, headers: corsHeaders }
        );
      }
      const session = await verifyEdgeSessionToken(context.request, env);
      if (!session.valid || !session.username) {
        return Response.json(
          { jsonrpc: '2.0', id: null, error: { code: -32001, message: 'Autenticación requerida (Sesión Edge o MCP_API_KEY).' } },
          { status: 401, headers: corsHeaders }
        );
      }
      authorizedActor = session.username;
    }

    const rate = await checkEdgeRateLimit(`mcp:${authorizedActor}`, 60, 300, env);
    if (!rate.allowed) {
      return Response.json(
        { jsonrpc: '2.0', id: null, error: { code: -32029, message: 'Rate limit exceeded.' } },
        { status: 429, headers: corsHeaders }
      );
    }

    const rpc: any = await context.request.json().catch(() => null);
    const id = rpc?.id ?? null;
    const method = String(rpc?.method || '');

    if (method === 'initialize') {
      return Response.json(
        {
          jsonrpc: '2.0',
          id,
          result: {
            protocolVersion: '2025-03-26',
            capabilities: { tools: {} },
            serverInfo: { name: 'cisco-automated-mcp', version: '2.37.0' },
          },
        },
        { status: 200, headers: corsHeaders }
      );
    }

    if (method === 'tools/list') {
      return Response.json(
        { jsonrpc: '2.0', id, result: { tools: MCP_TOOLS } },
        { status: 200, headers: corsHeaders }
      );
    }

    if (method === 'tools/call') {
      const toolName = String(rpc?.params?.name || '');
      const toolArgs = (rpc?.params?.arguments && typeof rpc.params.arguments === 'object')
        ? rpc.params.arguments
        : {};
      const result = executeMcpTool(toolName, toolArgs);
      return Response.json({ jsonrpc: '2.0', id, result }, { status: 200, headers: corsHeaders });
    }

    return Response.json(
      { jsonrpc: '2.0', id, error: { code: -32601, message: `Método MCP no soportado: ${method}` } },
      { status: 400, headers: corsHeaders }
    );
  } catch {
    return Response.json(
      { jsonrpc: '2.0', id: null, error: { code: -32603, message: 'Error interno en servidor MCP.' } },
      { status: 500, headers: corsHeaders }
    );
  }
};
