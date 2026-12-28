/** Aceita UTF-8 (com ou sem BOM), UTF-16LE e, como reserva, Windows-1252. */
export function decodeSubtitle(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('windows-1252').decode(bytes);
  }
}

export function srtToVtt(source: string): string {
  const body = source
    .replace(/^\uFEFF/, '')
    .replace(/\r\n?/g, '\n')
    .replace(
      /^(\d{1,2}:\d{2}:\d{2}),(\d{1,3})(\s+-->\s+)(\d{1,2}:\d{2}:\d{2}),(\d{1,3}).*$/gm,
      (_line, a: string, ams: string, arrow: string, b: string, bms: string) => {
        const time = (hms: string, ms: string) => `${hms.padStart(8, '0')}.${ms.padEnd(3, '0')}`;
        return `${time(a, ams)}${arrow}${time(b, bms)}`;
      },
    )
    .trim();
  return `WEBVTT\n\n${body}\n`;
}
