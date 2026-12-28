// Mesmas regras de @nexora/shared (packages/shared/src/password.ts).
export const PASSWORD_MIN_LENGTH = 10;
export const PASSWORD_MAX_LENGTH = 128;

export function passwordRequirements(password: string) {
  return [
    { label: `Pelo menos ${PASSWORD_MIN_LENGTH} caracteres`, met: password.length >= PASSWORD_MIN_LENGTH },
    { label: `No máximo ${PASSWORD_MAX_LENGTH} caracteres`, met: password.length <= PASSWORD_MAX_LENGTH },
    { label: 'Contém letras', met: /\p{L}/u.test(password) },
    { label: 'Contém números ou símbolos', met: /[^\p{L}\s]/u.test(password) },
  ];
}

export function isPasswordValid(password: string): boolean {
  return passwordRequirements(password).every((requirement) => requirement.met);
}

/** Estimativa simples, apenas orientativa. */
export function passwordStrength(password: string): 0 | 1 | 2 | 3 {
  if (!password) return 0;
  if (!isPasswordValid(password)) return 1;
  const variety = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((rule) => rule.test(password)).length;
  return password.length >= 14 && variety >= 3 ? 3 : 2;
}

export const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
