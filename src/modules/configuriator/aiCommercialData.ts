import { redactChileanPiiForAi } from '../../core/governance/chileCompliance';

// A positive list limits what the extractor can disclose. Keep the original input for local parsing.
const TECHNICAL_WORDS = new Set(('cisco meraki catalyst nexus switch router firewall access point ap wireless wifi outdoor indoor ' +
  'rack stack stacking cable transceiver module network puerto puertos ports sfp sfp+ qsfp qsfp+ poe poe+ upoe ' +
  'sin no con datos data ethernet gigabit multigigabit gbe gbps mbps rj45 fibra fiber cobre copper vlan bgp ospf sdwan ' +
  'hardware software licencia licencias subscription suscripcion support soporte service servicios ' +
  'ano anos mes meses year years month months advantage essentials premier dna smartnet enterprise security uplink downlink cantidad unidades qty').split(' '));
const TECHNICAL_NUMBER = /^(?:[1-9][0-9]{0,2})(?:g|m|w|u|gbps|mbps|gbe|p|x|y|yr)?$/i;
const CISCO_SKU = /^(?=[a-z0-9-]*\d)(?:c1[023]00[a-z]*|c9[0-9]{3}[a-z]*|ws-c[0-9]{4}[a-z]*|n[39]k|mr[0-9]{2}|ms[0-9]{3}|mx[0-9]{2,3}|cw9[0-9]{3}|c8[0-9]{3}[a-z]*|fpr[0-9]{3,4}|ie-[0-9]{4}|ucsc-[a-z0-9]+|air-[a-z0-9]+|glc-[a-z0-9]+|sfp|qsfp|con-[a-z0-9]+|lic-[a-z0-9]+|stack-[a-z0-9]+|pwr-[a-z0-9]+|cab-[a-z0-9]+|ma-[a-z0-9]+)(?:-[a-z0-9]{1,12}){0,5}$/i;

export function minimizeCommercialAiText(text = ''): string {
  const sanitized = redactChileanPiiForAi(text);
  return sanitized.split(/\r?\n/).slice(0, 200).map((line) => {
    const tokens = line.normalize('NFKD').replace(/\p{Diacritic}/gu, '').match(/[a-z0-9+-]+/gi) || [];
    return tokens
      .filter((word, idx) => {
        if (TECHNICAL_WORDS.has(word.toLowerCase()) || CISCO_SKU.test(word)) return true;
        if (!TECHNICAL_NUMBER.test(word)) return false;
        // Evitar fragmentos numéricos sueltos junto a otros tokens numéricos (ej. resto de RUT/teléfono)
        if (/^\d{3}$/.test(word) && (tokens[idx - 1]?.match(/^\d+$/) || tokens[idx + 1]?.match(/^\d+$/))) {
          return false;
        }
        return true;
      })
      .join(' ')
      .toLowerCase();
  }).filter(Boolean).join('\n').slice(0, 8_000).trim();
}

export function configuredAiModels(setting = ''): string[] {
  return setting.split(',').map((entry) => entry.trim()).filter((entry) =>
    /^(gemini|openrouter|groq|deepseek):[a-zA-Z0-9._:/-]{2,80}$/.test(entry) && entry !== 'openrouter:openrouter/auto');
}
