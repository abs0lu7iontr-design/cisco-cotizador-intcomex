import test from 'node:test';
import assert from 'node:assert/strict';

import {
  extractBOMRequirementsFromInput,
  normalizeSpacedCiscoSkus,
  postProcessExtractedResult,
} from '../src/modules/configuriator/aiBomExtractor';
import {
  generateHomologatedProposalsForItem,
} from '../src/modules/configuriator/catalogRules';

test('normalizeSpacedCiscoSkus preserves Data-only T and expands spaced Cisco SKUs accurately', () => {
  assert.equal(normalizeSpacedCiscoSkus('C9200L 24T E'), 'C9200L-24T-4G-E');
  assert.equal(normalizeSpacedCiscoSkus('C9200L 24T 4X E'), 'C9200L-24T-4X-E');
  assert.equal(normalizeSpacedCiscoSkus('C9200L 48T A'), 'C9200L-48T-4G-A');
  assert.equal(normalizeSpacedCiscoSkus('C9200L 24P E'), 'C9200L-24P-4G-E');
  assert.equal(normalizeSpacedCiscoSkus('C9300 24T E'), 'C9300-24T-E');
  assert.equal(normalizeSpacedCiscoSkus('C1300 24T 4G'), 'C1300-24T-4G');
});

test('Preventa IA resolves "C9200L 24T E" to Data-only C9200L-24T-4G-E (never PoE 24P)', async () => {
  const res = await extractBOMRequirementsFromInput({ text: 'C9200L 24T E' });
  assert.ok(res.items.length >= 1, 'Must extract at least 1 item');
  const first = res.items[0];
  assert.equal(first.suggestedActiveSku, 'C9200L-24T-4G-E');
  assert.equal(first.isPoe, false, '24T is Data-only and must have isPoe === false');
  assert.equal(first.ports, 24);
});

test('postProcessExtractedResult protects Data-only T even if LLM erroneously suggests 24P', () => {
  const corrected = postProcessExtractedResult(
    {
      clientName: 'Cliente',
      items: [
        {
          rawMentionedSku: 'C9200L 24T E',
          suggestedActiveSku: 'C9200L-24P-4G-E',
          deviceType: 'switch',
          quantity: 1,
        },
      ],
    },
    'Cotizar 1 C9200L 24T E'
  );
  assert.equal(corrected.items[0].suggestedActiveSku, 'C9200L-24T-4G-E');
  assert.equal(corrected.items[0].isPoe, false);
});

test('generateHomologatedProposalsForItem reads real Fast Track object discount (68%) & listPrice instead of hardcoded 48.5%/49%', () => {
  const proposals = generateHomologatedProposalsForItem({
    rawMentionedSku: 'C9200L 24T E',
    suggestedActiveSku: 'C9200L-24T-4G-E',
    deviceType: 'switch',
    ports: 24,
    isPoe: false,
    licenseTier: 'Essentials',
    termYears: 3,
    quantity: 1,
    fastTrackDiscountMap: {
      'C9200L-24T-4G-E': { discountPct: 68, listPrice: 1850 },
    },
  });

  const exactMatch = proposals.find((p) => p.recommendedSku === 'C9200L-24T-4G-E');
  assert.ok(exactMatch, 'Must include exact Data-only C9200L-24T-4G-E proposal');
  assert.equal(exactMatch.estimatedDiscountPct, 68, 'Must use real 68% Fast Track DB discount');
  assert.equal(exactMatch.bestDiscountPct, 68);
  assert.equal(exactMatch.isFastTrackEligible, true);
  assert.equal(exactMatch.unitChassisGplUsd, 1850);
  assert.ok(exactMatch.promoBadge?.includes('68%'), 'Promo badge must show real 68% discount');

  // Proposals NOT in fastTrackDiscountMap must NOT falsely claim active Fast Track promo
  const nonFt = proposals.find((p) => p.recommendedSku !== 'C9200L-24T-4G-E');
  if (nonFt) {
    assert.equal(nonFt.isFastTrackEligible, false);
    assert.ok(nonFt.promoBadge?.includes('Sin Fast Track en BD'));
  }
});

test('callGeminiProvider retries without responseSchema on HTTP 400 so real Gemini AI is used instead of silent local fallback', async () => {
  let attempts = 0;
  const mockFetch: typeof fetch = async (_url, init) => {
    attempts += 1;
    const body = JSON.parse(String(init?.body || '{}'));
    // Simulate HTTP 400 when responseSchema is included, 200 when retried without it
    if (body?.generationConfig?.responseSchema) {
      return new Response(
        JSON.stringify({ error: { message: 'Unsupported responseSchema field' } }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }
    return new Response(
      JSON.stringify({
        candidates: [
          {
            content: {
              parts: [
                {
                  text: JSON.stringify({
                    clientName: 'Cliente IA',
                    items: [
                      {
                        rawMentionedSku: 'C9200L 24T E',
                        suggestedActiveSku: 'C9200L-24T-4G-E',
                        deviceType: 'switch',
                        ports: 24,
                        isPoe: false,
                        quantity: 1,
                      },
                    ],
                  }),
                },
              ],
            },
          },
        ],
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  };

  const res = await extractBOMRequirementsFromInput(
    { text: 'C9200L 24T E' },
    { explicitApiKey: 'AIzaSyTestFakeKeyForUnitTest123456', fetchImpl: mockFetch }
  );

  assert.equal(attempts, 2, 'Should retry without responseSchema on HTTP 400');
  assert.ok(res.providerUsed?.includes('Google Gemini'), 'Must report real Google Gemini provider');
  assert.equal(res.items[0].suggestedActiveSku, 'C9200L-24T-4G-E');
  assert.equal(res.items[0].isPoe, false);
});
