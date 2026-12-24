const ITERATIONS = 100_000;
const HASH_BITS = 256;

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function hexToBytes(hex: string): Uint8Array {
  const clean = hex.trim();
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

/**
 * Comparación en tiempo constante para evitar ataques de temporización.
 */
export function constantTimeEquals(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export function isValidPinFormat(pin: string): boolean {
  return /^\d{4,6}$/.test(pin.trim());
}

/**
 * Deriva la misma contraseña fuerte SHA-256 que usa PinHasher.kt en Android
 * para que Firebase Auth (Correo + PIN) y la web compartan exactamente la misma clave.
 */
export async function deriveAuthPassword(email: string, pin: string): Promise<string> {
  const input = `vozcaja-auth-v1:${email.trim().toLowerCase()}:${pin.trim()}`;
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
  return bytesToHex(new Uint8Array(digest));
}

/**
 * Genera un hash seguro con sal aleatoria (PBKDF2WithHmacSHA256) idéntico
 * al formato guardado por `PinHasher.kt` en Android:
 * `pbkdf2$<iteraciones>$<saltHex>$<hashHex>`
 */
export async function hashPin(pin: string, existingSaltHex?: string): Promise<string> {
  const normalized = pin.trim();
  const saltBytes = existingSaltHex
    ? hexToBytes(existingSaltHex)
    : crypto.getRandomValues(new Uint8Array(16));

  const encoder = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    encoder.encode(normalized),
    'PBKDF2',
    false,
    ['deriveBits']
  );

  const derivedBits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: saltBytes.buffer as ArrayBuffer,
      iterations: ITERATIONS,
      hash: 'SHA-256',
    },
    keyMaterial,
    HASH_BITS
  );

  const saltHex = bytesToHex(saltBytes);
  const hashHex = bytesToHex(new Uint8Array(derivedBits));
  return `pbkdf2$${ITERATIONS}$${saltHex}$${hashHex}`;
}

export async function verifyPin(pin: string, storedPinHash: string): Promise<boolean> {
  const parts = storedPinHash.split('$');
  if (parts.length !== 4 || parts[0] !== 'pbkdf2') return false;
  const [, iterStr, saltHex, expectedHex] = parts;
  const iterations = parseInt(iterStr, 10);
  if (!Number.isFinite(iterations) || !saltHex || !expectedHex) return false;

  const encoder = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    encoder.encode(pin.trim()),
    'PBKDF2',
    false,
    ['deriveBits']
  );

  const derivedBits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: hexToBytes(saltHex).buffer as ArrayBuffer,
      iterations,
      hash: 'SHA-256',
    },
    keyMaterial,
    HASH_BITS
  );

  const computedHex = bytesToHex(new Uint8Array(derivedBits));
  return constantTimeEquals(computedHex, expectedHex);
}

/**
 * Genera un código de tienda corto, legible y único (sin 0/O ni 1/I).
 */
export function generateStoreCode(storeName: string, existingCodes: Set<string>): string {
  const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const digits = '23456789';
  const prefixRaw = storeName
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z]/g, '')
    .toUpperCase()
    .slice(0, 3);
  const prefix = prefixRaw.padEnd(3, 'X');

  for (let attempt = 0; attempt < 40; attempt++) {
    let suffix = '';
    for (let i = 0; i < 3; i++) {
      suffix += digits[Math.floor(Math.random() * digits.length)];
    }
    suffix += letters[Math.floor(Math.random() * letters.length)];
    const candidate = `${prefix}-${suffix}`;
    if (!existingCodes.has(candidate)) {
      return candidate;
    }
  }
  return `${prefix}-${Date.now().toString(36).slice(-4).toUpperCase()}`;
}

export function formatPinHashPreview(pinHash: string): string {
  const parts = pinHash.split('$');
  if (parts.length !== 4) return pinHash;
  return `${parts[0]}$${parts[1]}$${parts[2].slice(0, 8)}...$${parts[3].slice(0, 12)}...`;
}
