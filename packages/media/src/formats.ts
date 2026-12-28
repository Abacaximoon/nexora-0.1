export const VIDEO_EXTENSIONS = [
  'mp4',
  'mkv',
  'avi',
  'mov',
  'webm',
  'mpeg',
  'mpg',
  'm4v',
  'ts',
  'm2ts',
] as const;

export const SUBTITLE_EXTENSIONS = ['srt', 'vtt', 'ass', 'ssa'] as const;

const MIME_TYPES: Record<(typeof VIDEO_EXTENSIONS)[number], string> = {
  mp4: 'video/mp4',
  mkv: 'video/x-matroska',
  webm: 'video/webm',
  mov: 'video/quicktime',
  avi: 'video/x-msvideo',
  mpeg: 'video/mpeg',
  mpg: 'video/mpeg',
  m4v: 'video/x-m4v',
  ts: 'video/mp2t',
  m2ts: 'video/mp2t',
};

export function extensionOf(name: string): string {
  const match = /\.([a-z0-9]{1,8})$/i.exec(name);
  return match ? match[1]!.toLowerCase() : '';
}

export function isVideoFile(name: string): boolean {
  return (VIDEO_EXTENSIONS as readonly string[]).includes(extensionOf(name));
}

export function videoMimeType(name: string): string {
  return MIME_TYPES[extensionOf(name) as keyof typeof MIME_TYPES] ?? 'application/octet-stream';
}
