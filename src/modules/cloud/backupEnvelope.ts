const FORMAT = 'cisco-automated-backup-v1';
const encoder = new TextEncoder();
const MAX_BACKUP_BYTES = 100 * 1024 * 1024;

async function backupKey(passphrase: string, salt: Uint8Array<ArrayBuffer>): Promise<CryptoKey> {
  if (passphrase.length < 16) throw new Error('Usa una frase de respaldo de al menos 16 caracteres.');
  const secret = await crypto.subtle.importKey('raw', encoder.encode(passphrase), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 600000 }, secret,
    { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

function toBase64(bytes: Uint8Array): string {
  let raw = '';
  for (let offset = 0; offset < bytes.length; offset += 8192) {
    raw += String.fromCharCode(...bytes.subarray(offset, offset + 8192));
  }
  return btoa(raw);
}

const fromBase64 = (value: string) => Uint8Array.from(atob(value), (character) => character.charCodeAt(0));

export async function sealBackupEnvelope(payload: unknown, passphrase: string): Promise<string> {
  const plaintext = encoder.encode(JSON.stringify(payload));
  if (plaintext.byteLength > MAX_BACKUP_BYTES) throw new Error('El respaldo excede el tamaño admitido.');
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: encoder.encode(FORMAT) },
    await backupKey(passphrase, salt), plaintext);
  return JSON.stringify({ format: FORMAT, salt: toBase64(salt), iv: toBase64(iv), data: toBase64(new Uint8Array(ciphertext)) });
}

export async function openBackupEnvelope<T>(contents: string, passphrase: string): Promise<T> {
  if (contents.length > MAX_BACKUP_BYTES * 1.34 + 1024) throw new Error('El respaldo excede el tamaño admitido.');
  try {
    const envelope = JSON.parse(contents);
    if (envelope?.format !== FORMAT) throw new Error('Formato de respaldo inválido.');
    const salt = fromBase64(envelope.salt);
    const iv = fromBase64(envelope.iv);
    if (salt.length !== 16 || iv.length !== 12) throw new Error('Formato de respaldo inválido.');
    const data = await crypto.subtle.decrypt({ name: 'AES-GCM', iv, additionalData: encoder.encode(FORMAT) },
      await backupKey(passphrase, salt), fromBase64(envelope.data));
    return JSON.parse(new TextDecoder().decode(data)) as T;
  } catch {
    throw new Error('No se pudo abrir el respaldo. Verifica el archivo y la frase de respaldo.');
  }
}
