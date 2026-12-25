import assert from 'node:assert/strict';
import { configuredAiModels, minimizeCommercialAiText } from '../src/modules/configuriator/aiCommercialData';
import { openBackupEnvelope, sealBackupEnvelope } from '../src/modules/cloud/backupEnvelope';
import { createDsvPurchaseScope } from '../src/modules/dsv/dsvPurchaseScope';

const technical = minimizeCommercialAiText('Cliente Persona Inventada <qa@example.test> RUT 12.345.678-9\n2 Switch Cisco C9200L-24P-4G-E 24 puertos PoE');
assert.match(technical, /switch cisco c9200l-24p-4g-e 24 puertos poe/);
for (const personal of ['inventada', 'example', '345.678', 'qa@']) assert.ok(!technical.includes(personal));
assert.deepEqual(configuredAiModels('gemini:gemini-2.5-flash, openrouter:openrouter/auto,otro:model'), ['gemini:gemini-2.5-flash']);

const scope = createDsvPurchaseScope({ source: 'bom-qa.xlsx', excludedRows: new Set([1]),
  sourceRows: [{ rowIdx: 1, lineNumber: '1.0' }, { rowIdx: 2, lineNumber: '2.0' }],
  includedRows: [{ soLineNum: '2.0', ciscoStandardPartNumber: 'SKU-QA', productQuantity: 2 }],
});
assert.deepEqual(scope.excludedSourceLines, [{ row: 1, line: '1.0' }]);
assert.deepEqual(scope.included, [{ line: '2.0', sku: 'SKU-QA', quantity: 2 }]);

const phrase = 'frase sintetica de pruebas';
const encrypted = await sealBackupEnvelope(scope, phrase);
assert.ok(!encrypted.includes('bom-qa.xlsx'));
assert.deepEqual(await openBackupEnvelope(encrypted, phrase), scope);
await assert.rejects(openBackupEnvelope(encrypted, 'otra frase de prueba'));
const envelope = JSON.parse(encrypted);
envelope.data = (envelope.data[0] === 'A' ? 'B' : 'A') + envelope.data.slice(1);
await assert.rejects(openBackupEnvelope(JSON.stringify(envelope), phrase));
