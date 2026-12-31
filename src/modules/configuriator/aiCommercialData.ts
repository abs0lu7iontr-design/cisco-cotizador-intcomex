import { redactChileanPiiForAi } from '../../core/governance/chileCompliance';

// A positive list limits what the extractor can disclose while preserving Cisco/competitor brands, SKUs, and technical specs.
const TECHNICAL_WORDS = new Set((
  // Core Cisco / networking terms
  'cisco meraki catalyst nexus switch switches router routers firewall firewalls ngfw access point ap aps wireless wifi wi-fi outdoor indoor ' +
  'rack stack stacking stackwise cable cables transceiver transceivers module modules network puerto puertos bocas ports port sfp sfp+ sfp28 qsfp qsfp+ qsfp28 ' +
  'poe poe+ upoe full sin no con datos data ethernet gigabit multigigabit gbe gbps mbps rj45 fibra fiber cobre copper dac aoc twinax multimodo monomodo ' +
  'vlan bgp ospf eigrp vrf sdwan l2 l3 capa acl qos macsec trustsec snmp ssh cli ' +
  'hardware software licencia licencias license licenses subscription suscripcion support soporte service servicios ' +
  'ano anos mes meses year years month months advantage essentials premier standard estandar avanzado basico ' +
  'dna smartnet sntc snt enterprise security seguridad uplink uplinks downlink cantidad unidades qty equipos equipo ' +
  // Power cords, PSU & physical specs
  'pdu psu fuente fuentes doble redundante redundancia power cord cableado schuko nema iram chile italia italiano europeo americano argentina enchufe corriente electrica alimentacion ' +
  'industrial rugged din riel mineria planta exterior interior techo pared antena antenas inyector bracket montaje kit apilable apilamiento ' +
  'modular fijo fijos core distribucion acceso borde edge wan lan datacenter tor spine leaf ' +
  // Compute, collab & SaaS
  'servidor servidores server servers ucs xeon ddr5 ram ssd sas nvme raid disco discos intersight vmware hyper-v ' +
  'webex calling meetings flex duo umbrella anyconnect secure client mfa vpn ssl ipsec ips ids utm sse sase zero trust ' +
  'telefono telefonos phone ip videoconferencia room bar camara camaras usuarios cloud dashboard coterm co-term on-premise ' +
  'renovacion renewal nbd 8x5xnbd 24x7 24x7x4 managed unmanaged small business smb ' +
  'equivalente homologar homologacion reemplazo migracion eol eos vigente nuevo ' +
  // Competitor brands for multi-vendor homologation
  'aruba hpe hp fortinet fortigate fortiswitch fortiap huawei juniper ubiquiti unifi mikrotik palo alto paloalto ' +
  'extreme ruckus dell sonicwall sophos checkpoint tplink tp-link dlink d-link netgear avaya poly yealink alcatel brocade watchguard cambium grandstream'
).split(/\s+/));

// Technical numbers: port counts, quantities, watts, speeds, and 4-digit hardware series numbers (never 7-11 digit phones/RUTs)
const TECHNICAL_NUMBER = /^(?:[1-9][0-9]{0,3})(?:g|m|w|u|gbps|mbps|gbe|p|x|y|yr|tb|gb)?$/i;
// Known Cisco/competitor SKUs and technical alphanumeric specs (e.g. JL726A, ISR4331/K9, A-FLEX-3, CBS350, 48FP, C9200, C1200, C1300)
const ALPHANUMERIC_TECH_SKU = /^(?=[a-z0-9/+_-]*[a-z])(?=[a-z0-9/+_-]*\d)[a-z0-9][a-z0-9/+_-]{1,38}$/i;
// Hyphenated letter-only technical SKUs (e.g. DUO-MFA, UMB-SIG-ESS, CAB-ACA, MA-PWR-CORD-IT, SFP-SR, CAB-TA-IT)
const HYPHENATED_TECH_SKU = /^(?:duo|umb|cab|pwr|lic|con|air|glc|sfp|qsfp|stack|fan|ma|ac|ea|sec|dna|nw|dp|cp|cs|ie|ucsc|ucsx|fpr|isr|asr|asa|cbs|sg|sx|ws|cw|mr|ms|mx|fg|fs|fap|usw|uap|udm|ex|srx|a-flex|a-spk)(?:-[a-z0-9/+]{1,14})+$/i;
const LIKELY_RUT_TOKEN = /^\d{6,9}-?[\dkK]$/i;

export function minimizeCommercialAiText(text = ''): string {
  const sanitized = redactChileanPiiForAi(text);
  return sanitized.split(/\r?\n/).slice(0, 200).map((line) => {
    const tokens = line.normalize('NFKD').replace(/\p{Diacritic}/gu, '').match(/[a-z0-9+/-]+/gi) || [];
    return tokens
      .filter((word, idx) => {
        const lower = word.toLowerCase();
        if (LIKELY_RUT_TOKEN.test(word)) return false;
        if (TECHNICAL_WORDS.has(lower) || HYPHENATED_TECH_SKU.test(word)) return true;
        if (ALPHANUMERIC_TECH_SKU.test(word)) return true;
        if (!TECHNICAL_NUMBER.test(word)) return false;
        // Evitar fragmentos numéricos sueltos junto a otros tokens numéricos (ej. resto de RUT/teléfono)
        if (/^\d{3,4}$/.test(word) && (tokens[idx - 1]?.match(/^\d+$/) || tokens[idx + 1]?.match(/^\d+$/))) {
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
