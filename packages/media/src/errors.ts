export type MediaErrorCode =
  | 'PATH_NOT_ALLOWED'
  | 'PATH_UNAVAILABLE'
  | 'NO_VIDEO_STREAM'
  | 'PROBE_FAILED'
  | 'FFMPEG_UNAVAILABLE'
  | 'THUMBNAIL_FAILED'
  | 'FILE_OPERATION_FAILED';

/** Erro de domínio com mensagem segura para o usuário (sem caminhos do servidor). */
export class MediaError extends Error {
  constructor(
    readonly code: MediaErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'MediaError';
  }
}
