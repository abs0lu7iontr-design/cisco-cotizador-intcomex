import { redactChileanPiiForAi } from '../../core/governance/chileCompliance';

// A positive list limits what the extractor can disclose. Keep the original input for local parsing.
const TECHNICAL_WORDS = new Set(('cisco meraki catalyst nexus switch router firewall access point ap wireless wifi outdoor indoor ' +
  'rack stack stacking cable transceiver module network puerto puertos ports sfp sfp+ qsfp qsfp+ poe poe+ upoe ' +
  'ethernet gigabit multigigabit gbe gbps mbps rj45 fibra fiber cobre copper vlan bgp ospf sdwan ' +
  'hardware software licencia licencias subscription suscripcion support soporte service servicios ' +
  'advantage essentials premier dna smartnet enterprise security uplink downlink cantidad unidades qty').split(' '));
const TECHNICAL_NUMBER = /^(?:[1-9][0-9]{0,2})(?:g|m|w|u|gbps|mbps|gbe)?$/i;
const CISCO_SKU = /^(?=[a-z0-9-]*\d)(?:c9[0-9]{3}[a-z]*|n[39]k|mr[0-9]{2}|ms[0-9]{3}|mx[0-9]{2,3}|cw9[0-9]{3}|c8[0-9]{3}[a-z]*|sfp|qsfp)(?:-[a-z0-9]{1,10}){0,4}$/i;

export function minimizeCommercialAiText(text = ''): string {
  const sanitized = redactChileanPiiForAi(text);
  return sanitized.split(/\r?\n/).slice(0, 200).map((line) =>
    (line.normalize('NFKD').replace(/\p{Diacritic}/gu, '').match(/[a-z0-9+-]+/gi) || [])
      .filter((word) => TECHNICAL_WORDS.has(word.toLowerCase()) || TECHNICAL_NUMBER.test(word) || CISCO_SKU.test(word))
      .join(' ').toLowerCase()).filter(Boolean).join('\n').slice(0, 8_000).trim();
}

export function configuredAiModels(setting = ''): string[] {
  return setting.split(',').map((entry) => entry.trim()).filter((entry) =>
    /^(gemini|openrouter|groq|deepseek):[a-zA-Z0-9._:/-]{2,80}$/.test(entry) && entry !== 'openrouter:openrouter/auto');
}
