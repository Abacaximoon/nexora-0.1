import { ApiError } from './api';

export function cn(...values: (string | false | null | undefined)[]): string {
  return values.filter(Boolean).join(' ');
}

export function getErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    // Erros de validação trazem os campos recusados em `details`.
    if (error.code === 'VALIDATION_ERROR' && Array.isArray(error.details)) {
      const fields = (error.details as { field?: string }[]).map((item) => item.field).filter(Boolean);
      if (fields.length) return `${error.message} Campos: ${fields.join(', ')}.`;
    }
    return error.message;
  }
  if (error instanceof Error && error.message) return error.message;
  return 'Ocorreu um erro inesperado.';
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const first = parts[0]?.[0] ?? '?';
  const last = parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? '') : '';
  return (first + last).toUpperCase();
}

export function slugify(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}
