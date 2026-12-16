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
  convertQuoteLineTotal,
  convertUsdToCurrency,
  DEFAULT_CURRENCY_RATES,
  isValidCommercialMargin,
  type CurrencyCode,
} from '../../src/core/calculations';
import { EOL_CATALOG_2026 } from '../../src/modules/configuriator/catalogRules';
import { APP_VERSION } from '../../src/core/appVersion';

const DEFAULT_COMMERCIAL_PARAMS = {
  internacionPct: 7,
  arancelPct: 6,
  margenPct: 5,
};

const MAX_MCP_BODY_BYTES = 64 * 1024;

export interface McpToolDefinition {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

export const MCP_TOOLS: McpToolDefinition[] = [
  {
    name: 'calculate_cisco_price_option_a',
    description:
      'Calcula precio de venta Intcomex Chile bajo Política Comercial Opción A (ROS: Costo / (1 - Margen%), Internación 7% tangible, Arancel 6% en SKUs terminados en "=" o accesorios en línea madre, redondeo Half-Up USD 2 / CLP 0 / UF 4 dec.).',
    inputSchema: {
      type: 'object',
      properties: {
        partNumber: { type: 'string', description: 'SKU Cisco (ej. C9200L-24P-4X-E o CAB-ACA=)' },
        description: { type: 'string', description: 'Descripción opcional del ítem' },
        lineNumber: { type: 'string', description: 'Número de línea CCW (ej. "1.0" madre o "1.1" hijo; default "1.1")' },
        qty: { type: 'number', description: 'Cantidad entera (1 a 100000)', default: 1 },
        unitNetPriceUsd: { type: 'number', description: 'Costo unitario neto Cisco en USD (>= 0)' },
        internacionPct: { type: 'number', description: '% Internación (0 a 100, default 7)', default: 7 },
        arancelPct: { type: 'number', description: '% Arancel accesorios "=" (0 a 100, default 6)', default: 6 },
        margenPct: { type: 'number', description: '% Margen ROS (0 a 99, default 5)', default: 5 },
        currency: { type: 'string', enum: ['USD', 'CLP', 'UF'], default: 'USD' },
        usdToClp: { type: 'number', description: 'Tasa USD->CLP efectiva opcional (default 950)' },
        ufToClp: { type: 'number', description: 'Valor UF en CLP opcional (default 38500)' },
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
    const rawQty = args.qty === undefined ? 1 : Number(args.qty);
    const unitNetPriceUsd = Number(args.unitNetPriceUsd);

    if (!partNumber || !Number.isFinite(unitNetPriceUsd) || unitNetPriceUsd < 0 || unitNetPriceUsd > 1e9) {
      return {
        isError: true,
        content: [{ type: 'text', text: 'Parámetros inválidos: requiere partNumber y unitNetPriceUsd finito >= 0.' }],
      };
    }
    if (!Number.isFinite(rawQty) || !Number.isInteger(rawQty) || rawQty < 1 || rawQty > 100000) {
      return {
        isError: true,
        content: [{ type: 'text', text: 'Parámetro qty inválido: debe ser un entero entre 1 y 100000.' }],
      };
    }

    const internacionPct =
      args.internacionPct === undefined ? DEFAULT_COMMERCIAL_PARAMS.internacionPct : Number(args.internacionPct);
    const arancelPct =
      args.arancelPct === undefined ? DEFAULT_COMMERCIAL_PARAMS.arancelPct : Number(args.arancelPct);
    const margenPct =
      args.margenPct === undefined ? DEFAULT_COMMERCIAL_PARAMS.margenPct : Number(args.margenPct);

    if (!Number.isFinite(internacionPct) || internacionPct < 0 || internacionPct > 100) {
      return {
        isError: true,
        content: [{ type: 'text', text: 'internacionPct inválido: debe estar entre 0 y 100.' }],
      };
    }
    if (!Number.isFinite(arancelPct) || arancelPct < 0 || arancelPct > 100) {
      return {
        isError: true,
        content: [{ type: 'text', text: 'arancelPct inválido: debe estar entre 0 y 100.' }],
      };
    }
    if (!isValidCommercialMargin(margenPct)) {
      return {
        isError: true,
        content: [{ type: 'text', text: `margenPct inválido (${margenPct}%): se admite únicamente de 0% a 99%.` }],
      };
    }

    const lineNumber =
      typeof args.lineNumber === 'string' && args.lineNumber.trim()
        ? args.lineNumber.trim()
        : partNumber.endsWith('=')
          ? '1.0'
          : '1.1';

    const priced = calculateLineItemCosts(
      unitNetPriceUsd,
      rawQty,
      partNumber,
      String(args.description || partNumber),
      { internacionPct, arancelPct, margenPct },
      undefined,
      lineNumber
    );
    const currency: CurrencyCode =
      args.currency === 'CLP' || args.currency === 'UF' ? args.currency : 'USD';
    const rawUsdToClp = args.usdToClp !== undefined ? Number(args.usdToClp) : DEFAULT_CURRENCY_RATES.CLP;
    const rawUfToClp = args.ufToClp !== undefined ? Number(args.ufToClp) : DEFAULT_CURRENCY_RATES.UF;
    if (
      !Number.isFinite(rawUsdToClp) ||
      rawUsdToClp <= 0 ||
      rawUsdToClp > 1e7 ||
      !Number.isFinite(rawUfToClp) ||
      rawUfToClp <= 0 ||
      rawUfToClp > 1e7
    ) {
      return {
        isError: true,
        content: [{ type: 'text', text: 'Tasas usdToClp/ufToClp inválidas (deben ser números finitos > 0).' }],
      };
    }
    const rates = {
      USD: 1,
      CLP: rawUsdToClp,
      UF: rawUfToClp,
    };
    const unitConverted = convertUsdToCurrency(priced.precioVentaUnitario, currency, rates);
    const extConverted = convertQuoteLineTotal(
      {
        precioVentaUnitario: priced.precioVentaUnitario,
        precioVentaExtendido: priced.precioVentaExtendido,
        qty: rawQty,
      },
      currency,
      rates,
      false
    );

    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify(
            {
              partNumber,
              lineNumber,
              qty: rawQty,
              ruleType: priced.isIntangible
                ? 'INTANGIBLE_EXEMPT'
                : priced.llevaArancel
                  ? 'ACCESSORY_ARANCEL'
                  : 'HARDWARE_STANDARD',
              policy: 'Opción A (ROS: PV = Costo / (1 - Margen%))',
              currency,
              ratesUsed: rates,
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
    if (!sku || sku.length < 3) {
      return {
        isError: true,
        content: [{ type: 'text', text: 'Parámetro sku requerido (mínimo 3 caracteres).' }],
      };
    }
    const exact = (EOL_CATALOG_2026 as Record<string, any>)[sku];
    // Strict match: only allow prefix match when input SKU is >= 6 chars and matches full token prefix (no "C"/"WS" false positives)
    const prefixMatchKey =
      !exact && sku.length >= 6
        ? Object.keys(EOL_CATALOG_2026).find(
            (k) => (sku.startsWith(`${k}-`) || sku === `${k}-HW` || k.startsWith(`${sku}-`))
          )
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
              arancelRule: '6% adicional sobre hardware tangible cuyo SKU termina en "=" o accesorio en línea madre',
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
    const ip = context.request.headers.get('CF-Connecting-IP') || '0.0.0.0';

    // Authorize via either MCP_API_KEY Bearer token OR authenticated Edge session
    const authHeader = (context.request.headers.get('Authorization') || '').trim();
    const expectedMcpKey = String(env.MCP_API_KEY || '').trim();
    let rateBucket = '';

    if (expectedMcpKey && authHeader.startsWith('Bearer ')) {
      const provided = authHeader.slice(7).trim();
      if (timingSafeEqualStr(provided, expectedMcpKey)) {
        rateBucket = `mcp:api:${ip}`;
      }
    }

    if (!rateBucket) {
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
      if (session.role === 'viewer') {
        return Response.json(
          { jsonrpc: '2.0', id: null, error: { code: -32003, message: 'Forbidden: el rol viewer no puede invocar herramientas MCP.' } },
          { status: 403, headers: corsHeaders }
        );
      }
      rateBucket = `mcp:user:${session.username}`;
    }

    const rate = await checkEdgeRateLimit(rateBucket, 60, 300, env);
    if (!rate.allowed) {
      return Response.json(
        { jsonrpc: '2.0', id: null, error: { code: -32029, message: 'Rate limit exceeded.' } },
        { status: 429, headers: corsHeaders }
      );
    }

    const rawText = await context.request.text().catch(() => '');
    if (new TextEncoder().encode(rawText).byteLength > MAX_MCP_BODY_BYTES) {
      return Response.json(
        { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Payload MCP excede 64 KB.' } },
        { status: 413, headers: corsHeaders }
      );
    }

    let rpc: any = null;
    try {
      rpc = rawText ? JSON.parse(rawText) : null;
    } catch {
      return Response.json(
        { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'JSON-RPC malformado.' } },
        { status: 400, headers: corsHeaders }
      );
    }
    if (!rpc || typeof rpc !== 'object' || Array.isArray(rpc) || rpc.jsonrpc !== '2.0') {
      return Response.json(
        { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid JSON-RPC 2.0 request.' } },
        { status: 400, headers: corsHeaders }
      );
    }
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
            serverInfo: { name: 'cisco-automated-mcp', version: APP_VERSION },
          },
        },
        { status: 200, headers: corsHeaders }
      );
    }

    if (method === 'notifications/initialized' || method.startsWith('notifications/')) {
      return new Response(null, { status: 202, headers: corsHeaders });
    }

    if (method === 'ping') {
      return Response.json({ jsonrpc: '2.0', id, result: {} }, { status: 200, headers: corsHeaders });
    }

    if (method === 'tools/list') {
      return Response.json(
        { jsonrpc: '2.0', id, result: { tools: MCP_TOOLS } },
        { status: 200, headers: corsHeaders }
      );
    }

    if (method === 'tools/call') {
      const toolName = String(rpc?.params?.name || '');
      const toolArgs =
        rpc?.params?.arguments && typeof rpc.params.arguments === 'object' ? rpc.params.arguments : {};
      const result = executeMcpTool(toolName, toolArgs);
      return Response.json({ jsonrpc: '2.0', id, result }, { status: 200, headers: corsHeaders });
    }

    return Response.json(
      { jsonrpc: '2.0', id, error: { code: -32601, message: `Método MCP no soportado: ${method}` } },
      { status: 200, headers: corsHeaders }
    );
  } catch {
    return Response.json(
      { jsonrpc: '2.0', id: null, error: { code: -32603, message: 'Error interno en servidor MCP.' } },
      { status: 500, headers: corsHeaders }
    );
  }
};
