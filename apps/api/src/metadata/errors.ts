/** Erros do motor de metadados: código estável, status HTTP sugerido e mensagem pronta para a tela. */

const ERRORS = {
  METADATA_CONSENT_REQUIRED: [409, 'Autorize o motor de metadados antes de continuar.'],
  METADATA_NOT_READY: [409, 'O motor de metadados ainda não está pronto.'],
  METADATA_PROVIDER_UNAVAILABLE: [400, 'Provedor desconhecido ou desativado.'],
  METADATA_PROVIDER_UNSUPPORTED: [400, 'Este provedor não atende este tipo de obra.'],
  METADATA_NOT_LINKED: [409, 'Esta obra não está vinculada a nenhum provedor.'],
  METADATA_INVALID_INPUT: [400, 'Dados inválidos.'],
  METADATA_NOT_FOUND: [404, 'Obra não encontrada.'],
  METADATA_HISTORY_NOT_FOUND: [404, 'Registro de histórico não encontrado.'],
  METADATA_UNAVAILABLE: [503, 'As informações estão indisponíveis no momento.'],
} as const satisfies Record<string, readonly [number, string]>;

export type EngineErrorCode = keyof typeof ERRORS;

export class EngineError extends Error {
  constructor(
    readonly code: EngineErrorCode,
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = 'EngineError';
  }
}

export function engineError(code: EngineErrorCode, message?: string): EngineError {
  const [status, fallback] = ERRORS[code];
  // Consentimento ausente numa configuração é erro de validação; a chamada pode pedir 400.
  return new EngineError(code, status, message ?? fallback);
}
