export const TUS_VERSION = '1.0.0';
export const TUS_EXTENSIONS = 'creation,termination';

const MAX_HEADER = 8192;
const MAX_PAIRS = 20;

/** Decodifica Upload-Metadata; retorna null quando malformado ou acima dos limites. */
export function parseUploadMetadata(header: string | undefined): Record<string, string> | null {
  const result: Record<string, string> = Object.create(null) as Record<string, string>;
  if (!header?.trim()) return result;
  if (header.length > MAX_HEADER) return null;
  const pairs = header.split(',');
  if (pairs.length > MAX_PAIRS) return null;
  for (const pair of pairs) {
    const [key, value = '', ...extra] = pair.trim().split(' ');
    if (!key || extra.length || !/^[\x21-\x7e]{1,64}$/.test(key) || key in result) return null;
    if (value && (value.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(value))) return null;
    const bytes = Buffer.from(value, 'base64');
    const decoded = bytes.toString('utf8');
    if (!Buffer.from(decoded, 'utf8').equals(bytes) || decoded.length > 1024) return null;
    result[key] = decoded;
  }
  return result;
}

/** Inteiro não negativo seguro em um header; null se inválido. */
export function parseByteCount(value: string | string[] | undefined): number | null {
  if (typeof value !== 'string' || !/^\d{1,16}$/.test(value)) return null;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) ? parsed : null;
}
