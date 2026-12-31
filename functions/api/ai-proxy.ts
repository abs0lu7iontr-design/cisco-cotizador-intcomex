// ============================================================================
// CLOUDFLARE PAGES FUNCTIONS: /api/ai-proxy
// Authenticated Server-Side AI Proxy (Gemini / OpenRouter / Groq / DeepSeek).
// Keeps AI provider API keys exclusively in Cloudflare Pages environment secrets
// so zero paid/quota keys are ever bundled into client JavaScript.
// ============================================================================

import { buildEdgeCorsHeaders, verifyEdgeCsrfOrigin } from '../../src/utils/edgeCors';
import { checkEdgeRateLimit, EdgeEnv, readBoundedJson, verifyEdgeSessionToken } from '../lib/edgeAuth';
import { configuredAiModels, minimizeCommercialAiText } from '../../src/modules/configuriator/aiCommercialData';
import { recordGovernanceEvent } from '../lib/governanceAudit';
import { readSecurityPolicyStrict } from '../lib/securityPolicy';

type SupportedAiProvider = 'gemini' | 'openrouter' | 'groq' | 'deepseek';

const SAFE_MODEL_RE = /^[a-zA-Z0-9._:/-]{2,80}$/;

const EDGE_BOM_RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    clientName: { type: 'STRING' },
    projectName: { type: 'STRING' },
    items: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          rawMentionedSku: { type: 'STRING' },
          suggestedActiveSku: { type: 'STRING' },
          isEol2026: { type: 'BOOLEAN' },
          eolReason: { type: 'STRING' },
          deviceType: { type: 'STRING' },
          ports: { type: 'INTEGER' },
          isPoe: { type: 'BOOLEAN' },
          poeBudget: { type: 'STRING' },
          uplinkType: { type: 'STRING' },
          licenseTier: { type: 'STRING' },
          termYears: { type: 'INTEGER' },
          quantity: { type: 'INTEGER' },
          includeStacking: { type: 'BOOLEAN' },
          includeRedundantPsu: { type: 'BOOLEAN' },
          includeSmartNet: { type: 'BOOLEAN' },
          smartNetLevel: { type: 'STRING' },
          unitListPriceUsd: { type: 'NUMBER' },
          unitNetPriceUsd: { type: 'NUMBER' },
          discountPct: { type: 'NUMBER' },
          notes: { type: 'STRING' },
          isCompetitorBrand: { type: 'BOOLEAN' },
          competitorBrand: { type: 'STRING' },
          competitorModel: { type: 'STRING' },
          powerCordStandard: { type: 'STRING' },
          clientRequestedPowerCord: { type: 'BOOLEAN' },
          merakiLicenseMode: { type: 'STRING' },
          extraTransceivers: {
            type: 'ARRAY',
            items: {
              type: 'OBJECT',
              properties: {
                sku: { type: 'STRING' },
                qty: { type: 'INTEGER' },
              },
              required: ['sku', 'qty'],
            },
          },
          aiSubItems: {
            type: 'ARRAY',
            items: {
              type: 'OBJECT',
              properties: {
                partNumber: { type: 'STRING' },
                description: { type: 'STRING' },
                qtyMultiplier: { type: 'INTEGER' },
                category: { type: 'STRING' },
                durationMonths: { type: 'INTEGER' },
                unitListPriceUsd: { type: 'NUMBER' },
                unitNetPriceUsd: { type: 'NUMBER' },
                discountPct: { type: 'NUMBER' },
                initialTerm: { type: 'INTEGER' },
                billingModel: { type: 'STRING' },
              },
              required: ['partNumber'],
            },
          },
        },
        required: ['suggestedActiveSku', 'deviceType', 'quantity'],
      },
    },
  },
  required: ['items'],
} as const;

const PROVIDER_CONFIG: Record<
  SupportedAiProvider,
  { envKey: keyof EdgeEnv; endpoint: string }
> = {
  gemini: {
    envKey: 'GEMINI_API_KEY',
    endpoint: 'https://generativelanguage.googleapis.com/v1beta/models',
  },
  openrouter: {
    envKey: 'OPENROUTER_API_KEY',
    endpoint: 'https://openrouter.ai/api/v1/chat/completions',
  },
  groq: {
    envKey: 'GROQ_API_KEY',
    endpoint: 'https://api.groq.com/openai/v1/chat/completions',
  },
  deepseek: {
    envKey: 'DEEPSEEK_API_KEY',
    endpoint: 'https://api.deepseek.com/chat/completions',
  },
};

function getConfiguredEdgeProviders(env: EdgeEnv): SupportedAiProvider[] {
  const models = configuredAiModels(env.GOVERNANCE_AI_MODELS);
  return (Object.keys(PROVIDER_CONFIG) as SupportedAiProvider[]).filter((p) => {
    const raw = String(env[PROVIDER_CONFIG[p].envKey] || '').trim().replace(/^["']|["']$/g, '').trim();
    return raw.length > 0 && models.some((entry) => entry.startsWith(`${p}:`));
  });
}

export const onRequestOptions: PagesFunction<EdgeEnv> = async (context) => {
  return new Response(null, {
    status: 204,
    headers: buildEdgeCorsHeaders(context.request, 'GET, POST, OPTIONS'),
  });
};

export const onRequestGet: PagesFunction<EdgeEnv> = async (context) => {
  const corsHeaders = buildEdgeCorsHeaders(context.request, 'GET, POST, OPTIONS');
  try {
    const env = (context.env || {}) as EdgeEnv;
    const sessionCheck = await verifyEdgeSessionToken(context.request, env);
    if (!sessionCheck.valid) {
      return new Response(
        JSON.stringify({ success: false, error: sessionCheck.error || 'Sesión Edge requerida.' }),
        { status: 401, headers: { 'Content-Type': 'application/json', ...corsHeaders } }
      );
    }

    const statusRate = await checkEdgeRateLimit(`ai-proxy-status:${sessionCheck.username || 'anon'}`, 60, 300, env);
    if (!statusRate.allowed) {
      return new Response(
        JSON.stringify({ success: false, error: 'Límite de consultas de estado IA alcanzado.' }),
        { status: 429, headers: { 'Content-Type': 'application/json', ...corsHeaders } }
      );
    }

    const waitUntil = typeof context.waitUntil === 'function' ? context.waitUntil.bind(context) : undefined;
    const secPolicyRes = await readSecurityPolicyStrict(env, { waitUntil });
    const aiProxyEnabled = secPolicyRes.ok ? secPolicyRes.policy.aiProxyEnabled : false;
    const configuredProviders = getConfiguredEdgeProviders(env);
    const hasKeys = configuredProviders.length > 0;
    return new Response(
      JSON.stringify({
        success: true,
        configuredProviders,
        approvedModels: configuredAiModels(env.GOVERNANCE_AI_MODELS),
        aiProxyEnabled,
        hasAnyConfigured: hasKeys && aiProxyEnabled,
      }),
      { status: 200, headers: { 'Content-Type': 'application/json', ...corsHeaders } }
    );
  } catch {
    return new Response(
      JSON.stringify({ success: false, error: 'Error consultando proveedores IA Edge.' }),
      { status: 500, headers: { 'Content-Type': 'application/json', ...corsHeaders } }
    );
  }
};

export const onRequestPost: PagesFunction<EdgeEnv> = async (context) => {
  const corsHeaders = buildEdgeCorsHeaders(context.request, 'GET, POST, OPTIONS');
  try {
    const csrf = verifyEdgeCsrfOrigin(context.request);
    if (!csrf.ok) {
      return new Response(
        JSON.stringify({ success: false, error: csrf.error || 'Solicitud rechazada (CSRF).' }),
        { status: 403, headers: { 'Content-Type': 'application/json', ...corsHeaders } }
      );
    }
    const env = (context.env || {}) as EdgeEnv;
    const sessionCheck = await verifyEdgeSessionToken(context.request, env);
    if (!sessionCheck.valid) {
      return new Response(
        JSON.stringify({ success: false, error: sessionCheck.error || 'Sesión Edge requerida.' }),
        { status: 401, headers: { 'Content-Type': 'application/json', ...corsHeaders } }
      );
    }

    if (sessionCheck.role === 'viewer') {
      return new Response(
        JSON.stringify({ success: false, error: 'Rol sin permisos para invocar modelos IA del servidor.' }),
        { status: 403, headers: { 'Content-Type': 'application/json', ...corsHeaders } }
      );
    }

    const waitUntil = typeof context.waitUntil === 'function' ? context.waitUntil.bind(context) : undefined;
    const secPolicyRes = await readSecurityPolicyStrict(env, { waitUntil });
    if (!secPolicyRes.ok) {
      return new Response(
        JSON.stringify({ success: false, error: 'No se pudo consultar la política de seguridad del servidor.' }),
        { status: 503, headers: { 'Content-Type': 'application/json', ...corsHeaders } }
      );
    }
    if (!secPolicyRes.policy.aiProxyEnabled) {
      return new Response(
        JSON.stringify({ success: false, error: 'El proxy de IA Corporativa está deshabilitado temporalmente por el Administrador.' }),
        { status: 503, headers: { 'Content-Type': 'application/json', ...corsHeaders } }
      );
    }

    const aiRate = await checkEdgeRateLimit(`ai-proxy:${sessionCheck.username || 'anon'}`, 35, 300, env);
    if (!aiRate.allowed) {
      return new Response(
        JSON.stringify({ success: false, error: 'Límite de solicitudes IA alcanzado. Intenta nuevamente en unos minutos.' }),
        { status: 429, headers: { 'Content-Type': 'application/json', ...corsHeaders } }
      );
    }

    const parsed = await readBoundedJson(context.request, 24 * 1024);
    if (!parsed.ok) return Response.json({ success: false, error: parsed.error },
      { status: parsed.status, headers: corsHeaders });
    const body = parsed.data;
    const provider = String(body?.provider || 'gemini').trim().toLowerCase() as SupportedAiProvider;
    const model = String(body?.model || '').trim();
    const technicalText = typeof body?.technicalText === 'string' ? minimizeCommercialAiText(body.technicalText) : '';

    if (!Object.hasOwn(PROVIDER_CONFIG, provider)) {
      return new Response(
        JSON.stringify({ success: false, error: 'Proveedor IA no soportado.' }),
        { status: 400, headers: { 'Content-Type': 'application/json', ...corsHeaders } }
      );
    }

    if (!model || !SAFE_MODEL_RE.test(model) || !configuredAiModels(env.GOVERNANCE_AI_MODELS).includes(`${provider}:${model}`)) {
      return Response.json({ success: false, error: 'Modelo externo sin aprobación corporativa.' }, { status: 403, headers: corsHeaders });
    }
    if (body?.purpose !== 'bom-extraction' || !technicalText || Object.keys(body).some((field) =>
        !['purpose', 'provider', 'model', 'stream', 'technicalText'].includes(field))) {
      return new Response(
        JSON.stringify({ success: false, error: 'Solo se admite texto técnico minimizado para extracción de BOM.' }),
        { status: 400, headers: { 'Content-Type': 'application/json', ...corsHeaders } }
      );
    }

    const cfg = PROVIDER_CONFIG[provider];
    const apiKey = String(env[cfg.envKey] || '').trim().replace(/^["']|["']$/g, '').trim();
    if (!apiKey) {
      const configuredProviders = getConfiguredEdgeProviders(env);
      return new Response(
        JSON.stringify({
          success: false,
          notConfigured: true,
          configuredProviders,
          error: `Proveedor IA '${provider}' sin credenciales corporativas.`,
        }),
        { status: 503, headers: { 'Content-Type': 'application/json', ...corsHeaders } }
      );
    }

    const instruction = [
      'Eres un ingeniero preventa senior de Cisco e Intcomex Chile. Extrae requerimientos técnicos de Cisco/Meraki exclusivamente como JSON válido con la propiedad raíz "items".',
      'Cada elemento de "items" debe seguir exactamente el esquema ExtractedRequirementItem: rawMentionedSku (SKU o modelo mencionado originalmente), suggestedActiveSku (SKU oficial vigente CCW 2026), deviceType ("switch"|"access_point"|"router"|"firewall"|"industrial_switch"|"server_ucs"|"nexus_dc"|"collaboration"|"license_only"|"accessory"), quantity (entero >= 1), ports (8|16|24|48 si aplica), isPoe (boolean), poeBudget ("standard"|"full_poe"), uplinkType ("1G"|"10G"|"SFP+"|"Modular"), licenseTier ("Essentials"|"Advantage"), termYears (entero para licencias/DNA/Meraki/SmartNet), includeStacking (boolean), includeRedundantPsu (boolean), includeSmartNet (boolean), smartNetLevel ("8x5xNBD"|"24x7x4"), powerCordStandard ("italy_chile"|"rack_pdu"|"schuko_eu"|"nema_us"|"argentina_iram"), clientRequestedPowerCord (boolean), merakiLicenseMode ("subscription"|"coterm"), isEol2026 (boolean), eolReason, isCompetitorBrand (boolean), competitorBrand, competitorModel, extraTransceivers (arreglo de { sku, qty }), notes (resumen técnico breve), y aiSubItems (arreglo de { partNumber, description, qtyMultiplier, category, durationMonths }) para fuentes redundantes, módulos uplink, licencias obligatorias, cables stack, cables de poder y soportes SmartNet CON-SNT-*.',
      'Reglas técnicas: preserva exactamente sufijos de licencia (-E vs -A vs -M), conteo de puertos (24 vs 48), tipo PoE vs datos ("sin PoE" -> modelo T sin PoE e isPoe: false), nunca mezcles atributos de distintos ítems en la misma línea, y usa powerCordStandard: "italy_chile" (CAB-ACA para Catalyst / MA-PWR-CORD-IT para Meraki) o "rack_pdu" (CAB-C13-C14-2M si solicita rack PDU; no uses CAB-ACE salvo norma europea Schuko ni CAB-ACR salvo Argentina) en equipos que requieran cable de poder.',
      'Respeta estrictamente las instrucciones técnicas y omite cualquier dato comercial o personal que no esté en el texto.',
    ].join(' ');
    context.waitUntil?.(recordGovernanceEvent(env, { actor: sessionCheck.username || 'unknown', action: 'ai-bom-transfer',
      resource: `${provider}:${model}`, result: 'allowed', category: 'ai' }));
    if (provider === 'gemini') {
      const wantsStream = body?.stream === true;
      const geminiAction = wantsStream ? 'streamGenerateContent?alt=sse' : 'generateContent';
      const targetUrl = apiKey.startsWith('AQ.')
        ? `https://aiplatform.googleapis.com/v1/publishers/google/models/${encodeURIComponent(model)}:${geminiAction}`
        : `${cfg.endpoint}/${encodeURIComponent(model)}:${geminiAction}`;
      const callGemini = (includeSchema: boolean) =>
        fetch(targetUrl, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': apiKey,
          },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: instruction }] },
            contents: [{ role: 'user', parts: [{ text: technicalText }] }],
            generationConfig: {
              responseMimeType: 'application/json',
              ...(includeSchema ? { responseSchema: EDGE_BOM_RESPONSE_SCHEMA } : {}),
              temperature: 0.05,
              maxOutputTokens: 8192,
            },
          }),
          signal: AbortSignal.timeout(45_000),
        });
      let upstream = await callGemini(true);
      if (upstream.status === 400) {
        const errPreview = await upstream.clone().text().catch(() => '');
        if (!errPreview.includes('API_KEY_INVALID')) {
          upstream = await callGemini(false);
        }
      }
      if (upstream.status >= 500) {
        return new Response(
          JSON.stringify({ success: false, error: 'Servicio externo de IA no disponible temporalmente.' }),
          { status: upstream.status, headers: { 'Content-Type': 'application/json', ...corsHeaders } }
        );
      }
      const retryAfter = upstream.headers.get('Retry-After');
      const baseHeaders: Record<string, string> = {
        'Content-Type': 'application/json',
        'Cache-Control': 'no-store',
        ...corsHeaders,
      };
      if (retryAfter) baseHeaders['Retry-After'] = retryAfter;
      if (wantsStream && upstream.ok && upstream.body) {
        return new Response(upstream.body, {
          status: upstream.status,
          headers: {
            'Content-Type': 'text/event-stream; charset=utf-8',
            'Cache-Control': 'no-store, no-cache, no-transform',
            ...(retryAfter ? { 'Retry-After': retryAfter } : {}),
            ...corsHeaders,
          },
        });
      }
      const text = await upstream.text();
      return new Response(text, {
        status: upstream.status,
        headers: baseHeaders,
      });
    }

    const wantsOpenAiStream = body?.stream === true;
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    };
    if (provider === 'openrouter') {
      headers['HTTP-Referer'] = context.request.headers.get('Origin') || 'https://cisco-automated.pages.dev';
      headers['X-Title'] = 'Cisco Automated ConfigurIAtor';
    }

    const upstream = await fetch(cfg.endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify({ model, temperature: 0.1, max_tokens: 3500,
        response_format: { type: 'json_object' },
        messages: [{ role: 'system', content: instruction }, { role: 'user', content: technicalText }],
        ...(wantsOpenAiStream ? { stream: true } : {}),
      }),
      signal: AbortSignal.timeout(45_000),
    });
    if (upstream.status >= 500) {
      return new Response(
        JSON.stringify({ success: false, error: 'Servicio externo de IA no disponible temporalmente.' }),
        { status: upstream.status, headers: { 'Content-Type': 'application/json', ...corsHeaders } }
      );
    }
    const retryAfter = upstream.headers.get('Retry-After');
    if (wantsOpenAiStream && upstream.ok && upstream.body) {
      return new Response(upstream.body, {
        status: upstream.status,
        headers: {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-store, no-cache, no-transform',
          ...(retryAfter ? { 'Retry-After': retryAfter } : {}),
          ...corsHeaders,
        },
      });
    }
    const respHeaders: Record<string, string> = {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
      ...corsHeaders,
    };
    if (retryAfter) respHeaders['Retry-After'] = retryAfter;
    const text = await upstream.text();
    return new Response(text, {
      status: upstream.status,
      headers: respHeaders,
    });
  } catch {
    return new Response(
      JSON.stringify({ success: false, error: 'Error interno en proxy IA.' }),
      { status: 500, headers: { 'Content-Type': 'application/json', ...corsHeaders } }
    );
  }
};
