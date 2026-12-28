import { mkdir, mkdtemp, readFile, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  buildEpisodeRelativePath,
  buildMovieRelativePath,
  computeProgress,
  computeSha256,
  decodeSubtitle,
  identify,
  isVideoFile,
  parseByteCount,
  parseProbe,
  parseRange,
  parseUploadMetadata,
  placeFile,
  qualityLabel,
  sanitizeFileSegment,
  sanitizeVideoFileName,
  srtToVtt,
  videoMimeType,
  walkVideoFiles,
} from '../src';

describe('Range', () => {
  it.each([
    [undefined, { type: 'full' }],
    ['items=0-1', { type: 'full' }],
    ['bytes=0-99', { type: 'partial', start: 0, end: 99 }],
    ['bytes=100-', { type: 'partial', start: 100, end: 999 }],
    ['bytes=-100', { type: 'partial', start: 900, end: 999 }],
    ['bytes=-5000', { type: 'partial', start: 0, end: 999 }],
    ['bytes=990-5000', { type: 'partial', start: 990, end: 999 }],
    ['bytes=999-999', { type: 'partial', start: 999, end: 999 }],
    ['bytes=1000-', { type: 'invalid' }],
    ['bytes=5-4', { type: 'invalid' }],
    ['bytes=-0', { type: 'invalid' }],
    ['bytes=-', { type: 'invalid' }],
    ['bytes=abc', { type: 'invalid' }],
    ['bytes=0-1,4-5', { type: 'invalid' }],
  ])('%s', (header, expected) => {
    expect(parseRange(header, 1000)).toEqual(expected);
  });

  it('arquivo vazio não satisfaz faixas', () => {
    expect(parseRange('bytes=0-', 0)).toEqual({ type: 'invalid' });
  });
});

describe('nomes', () => {
  it.each(['..', '.', '', '   ', '...'])('nunca produz componente especial a partir de %j', (input) => {
    expect(sanitizeFileSegment(input)).toBe('sem-nome');
  });

  it('remove separadores, controles e reservados', () => {
    expect(sanitizeFileSegment('../../etc/passwd')).not.toMatch(/[\\/]/);
    expect(sanitizeFileSegment('../../etc/passwd').startsWith('.')).toBe(false);
    expect(sanitizeFileSegment('a\u0000b<>:"|?*c\u202e. ')).toBe('ab - c');
    expect(sanitizeFileSegment('CON')).toBe('_CON');
    expect(Buffer.byteLength(sanitizeFileSegment('é'.repeat(500)))).toBeLessThanOrEqual(180);
    expect(sanitizeVideoFileName('..oculto.MKV')).toBe('oculto.mkv');
    expect(() => sanitizeVideoFileName('x.exe')).toThrow();
  });

  it('monta caminhos de filme e episódio', () => {
    expect(buildMovieRelativePath({ title: 'Duna: Parte Dois', year: 2024, quality: '4K HDR', extension: 'mkv' })).toBe(
      'Duna - Parte Dois (2024)/Duna - Parte Dois (2024) - 4K HDR.mkv',
    );
    expect(
      buildEpisodeRelativePath({ series: 'Dark', season: 1, episode: 2, episodeTitle: 'Mentiras', extension: 'mkv' }),
    ).toBe('Dark/Temporada 01/Dark - S01E02 - Mentiras.mkv');
    expect(buildEpisodeRelativePath({ series: '..', season: 0, episode: 1, extension: 'mp4' })).toBe(
      'Série/Temporada 00/Série - S00E01.mp4',
    );
  });

  it('rotula a qualidade, inclusive vídeo cortado', () => {
    expect(qualityLabel({ width: 1920, height: 800, hdrFormat: null })).toBe('1080p');
    expect(qualityLabel({ width: 3840, height: 1600, hdrFormat: 'HDR10' })).toBe('4K HDR');
    expect(qualityLabel({ width: 640, height: 360, hdrFormat: null })).toBe('SD');
  });

  it('formatos e MIME', () => {
    expect(videoMimeType('a.MKV')).toBe('video/x-matroska');
    expect(videoMimeType('a.m2ts')).toBe('video/mp2t');
    expect(videoMimeType('a.bin')).toBe('application/octet-stream');
    expect(isVideoFile('a.webm')).toBe(true);
    expect(isVideoFile('a.srt')).toBe(false);
  });
});

describe('identificação', () => {
  it('reconhece filme, série e anime conforme a biblioteca', () => {
    expect(identify('Filme.Teste.2025.1080p.mp4', 'MOVIE').identity).toMatchObject({ kind: 'movie', year: 2025 });
    expect(identify('Nome (1999)/movie.mkv', 'MOVIE').identity).toMatchObject({ title: 'Nome', year: 1999 });
    expect(identify('Show/Temporada 03/Episodio 07.mkv', 'SERIES').identity).toMatchObject({
      title: 'Show',
      season: 3,
      episode: 7,
    });
    expect(identify('Anime - 125.mkv', 'ANIME').identity).toMatchObject({
      season: 1,
      episode: 125,
      absoluteNumber: 125,
    });
  });

  it('não adivinha quando é ambíguo', () => {
    expect(identify('Temporada 03/Episodio 07.mkv', 'SERIES').identity).toBeNull();
    expect(identify('Show.S01E01.mkv', 'MOVIE').identity).toBeNull();
    expect(identify('video.mp4', 'SERIES').identity).toBeNull();
  });
});

describe('tus', () => {
  const b64 = (value: string) => Buffer.from(value).toString('base64');

  it('decodifica metadados', () => {
    expect(parseUploadMetadata(`filename ${b64('Ação.mkv')},mode ${b64('auto')},vazio`)).toEqual({
      filename: 'Ação.mkv',
      mode: 'auto',
      vazio: '',
    });
    expect(parseUploadMetadata(undefined)).toEqual({});
  });

  it.each([
    'a !!!',
    'a b c',
    'a YQ==,a YQ==',
    `a ${b64('x'.repeat(1025))}`,
    'x'.repeat(9000),
    Array.from({ length: 21 }, (_, i) => `k${i}`).join(','),
    'a //79',
  ])('recusa %s', (header) => {
    expect(parseUploadMetadata(header)).toBeNull();
  });

  it('valida contagens de bytes', () => {
    expect(parseByteCount('107374182400')).toBe(107_374_182_400);
    for (const value of ['-1', '1.5', '', 'abc', '99999999999999999', undefined]) {
      expect(parseByteCount(value)).toBeNull();
    }
  });
});

describe('ffprobe', () => {
  const raw = {
    format: { format_name: 'matroska,webm', duration: '12.5', bit_rate: '4000000' },
    streams: [
      { index: 0, codec_type: 'video', codec_name: 'mjpeg', width: 10, height: 10, disposition: { attached_pic: 1 } },
      {
        index: 1,
        codec_type: 'video',
        codec_name: 'hevc',
        width: 3840,
        height: 2160,
        color_transfer: 'smpte2084',
        avg_frame_rate: '24000/1001',
      },
      { index: 2, codec_type: 'audio', codec_name: 'eac3', channels: 6, tags: { language: 'por' }, disposition: { default: 1 } },
      { index: 3, codec_type: 'subtitle', codec_name: 'subrip', tags: { language: 'und' }, disposition: { forced: 1 } },
    ],
    chapters: [{ start_time: '0.0', end_time: '5.0', tags: { title: 'Abertura' } }],
  };

  it('normaliza o JSON', () => {
    const probe = parseProbe(raw, '/x/a.mkv', 999);
    expect(probe).toMatchObject({
      container: 'matroska',
      durationSeconds: 12.5,
      sizeBytes: 999,
      video: { codec: 'hevc', width: 3840, hdrFormat: 'HDR10', frameRate: 23.976 },
      audio: [{ index: 2, language: 'por', isDefault: true }],
      subtitles: [{ index: 3, language: null, isForced: true }],
      chapters: [{ title: 'Abertura', startSeconds: 0, endSeconds: 5 }],
    });
  });

  it('exige faixa de vídeo', () => {
    expect(() => parseProbe({ streams: [{ codec_type: 'audio' }] }, '/a.mp4', 1)).toThrow(
      expect.objectContaining({ code: 'NO_VIDEO_STREAM' }),
    );
  });
});

describe('progresso', () => {
  it('calcula percentual e conclui em 95%', () => {
    expect(computeProgress({ positionSeconds: 94, durationSeconds: 100 })).toMatchObject({
      percentage: 94,
      completed: false,
    });
    expect(computeProgress({ positionSeconds: 95, durationSeconds: 100 })).toMatchObject({
      percentage: 100,
      completed: true,
    });
    expect(computeProgress({ positionSeconds: 10, durationSeconds: 100, completed: true })?.completed).toBe(true);
  });

  it('aceita duração 0 do cliente quando o servidor conhece a duração', () => {
    expect(computeProgress({ positionSeconds: 30, durationSeconds: 0, serverDurationSeconds: 100 })).toMatchObject({
      durationSeconds: 100,
      percentage: 30,
    });
  });

  it('usa a duração do servidor e rejeita valores impossíveis', () => {
    expect(computeProgress({ positionSeconds: 103, durationSeconds: 500, serverDurationSeconds: 100 })).toMatchObject({
      positionSeconds: 100,
      durationSeconds: 100,
    });
    for (const input of [
      { positionSeconds: -1, durationSeconds: 10 },
      { positionSeconds: 16, durationSeconds: 10 },
      { positionSeconds: 1, durationSeconds: 0 },
      { positionSeconds: Number.NaN, durationSeconds: 10 },
      { positionSeconds: 1, durationSeconds: Number.POSITIVE_INFINITY },
    ]) {
      expect(computeProgress(input)).toBeNull();
    }
  });
});

describe('legendas', () => {
  it('converte SRT em WebVTT', () => {
    const vtt = srtToVtt('\uFEFF1\r\n00:00:01,500 --> 00:00:03,000\r\nOlá, mundo\r\n');
    expect(vtt).toBe('WEBVTT\n\n1\n00:00:01.500 --> 00:00:03.000\nOlá, mundo\n');
  });

  it('decodifica Windows-1252', () => {
    expect(decodeSubtitle(Uint8Array.from([0x61, 0xe7, 0xe3, 0x6f]))).toBe('ação');
  });
});

describe('arquivos', () => {
  let dir: string;
  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'nexora-media-'));
  });
  afterEach(() => rm(dir, { recursive: true, force: true }));

  it('nunca sobrescreve: gera sufixo e reconhece retomada', async () => {
    const source = path.join(dir, 'origem.mp4');
    const target = path.join(dir, 'destino', 'filme.mp4');
    await writeFile(source, 'novo');
    await mkdir(path.dirname(target));
    await writeFile(target, 'existente');

    const first = await placeFile(source, target);
    expect(path.basename(first.path)).toBe('filme (2).mp4');
    expect(first.created).toBe(true);
    await expect(readFile(target, 'utf8')).resolves.toBe('existente');
    await expect(readFile(source, 'utf8')).resolves.toBe('novo');

    await expect(placeFile(source, target)).resolves.toEqual({ path: first.path, created: false });
    await expect(computeSha256(first.path)).resolves.toBe(await computeSha256(source));
  });

  it('varredura ignora ocultos, temporários e pastas de sistema', async () => {
    for (const name of ['a.mkv', 'sub/b.mp4', '.oculto.mkv', 'c.mkv.tmp', '@eaDir/d.mkv', '.nexora-trash/e.mkv', 'f.txt']) {
      await mkdir(path.dirname(path.join(dir, name)), { recursive: true });
      await writeFile(path.join(dir, name), 'x');
      await utimes(path.join(dir, name), new Date(0), new Date(0));
    }
    const { files, errors } = await walkVideoFiles(dir, dir);
    expect(files.map((f) => path.relative(dir, f).replace(/\\/g, '/'))).toEqual(['a.mkv', 'sub/b.mp4']);
    expect(errors).toBe(0);
  });
});
