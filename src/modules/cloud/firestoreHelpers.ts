// Helpers puros de sanitizacion Firestore y control de timeout
const MAX_FIRESTORE_SANITIZE_DEPTH = 25;
const FORBIDDEN_FIRESTORE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export function sanitizeForFirestore<T>(data: T, depth: number = 0): T {
  if (depth > MAX_FIRESTORE_SANITIZE_DEPTH) {
    return null as any;
  }
  if (data === undefined || typeof data === 'function' || typeof data === 'symbol') {
    return null as any;
  }
  if (typeof data === 'number' && !Number.isFinite(data)) {
    return null as any;
  }
  if (data === null || typeof data !== 'object') {
    return data;
  }
  if (Array.isArray(data)) {
    return data.map((item) => sanitizeForFirestore(item, depth + 1)) as any;
  }
  const result: Record<string, any> = {};
  for (const [key, val] of Object.entries(data as Record<string, any>)) {
    if (FORBIDDEN_FIRESTORE_KEYS.has(key)) continue;
    if (typeof val === 'number' && !Number.isFinite(val)) continue;
    if (val !== undefined && typeof val !== 'function' && typeof val !== 'symbol') {
      result[key] = sanitizeForFirestore(val, depth + 1);
    }
  }
  return result as T;
}

/**
 * Wraps any promise with a strict timeout so that cloud operations
 * never hang or block the application UI if network is slow or credentials are demo/invalid.
 */
export async function withTimeout<T>(
  promise: Promise<T>,
  ms: number = 6000,
  fallbackError: string = 'Tiempo de espera de Firebase agotado (Timeout)'
): Promise<T> {
  let timer: any;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(new Error(fallbackError));
    }, ms);
  });

  try {
    const result = await Promise.race([promise, timeoutPromise]);
    clearTimeout(timer);
    return result;
  } catch (err) {
    clearTimeout(timer);
    throw err;
  }
}
