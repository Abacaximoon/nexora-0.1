// A ordem importa: Edge e Opera também se anunciam como Chrome, e o Chrome como Safari.
const BROWSERS: [RegExp, string][] = [
  [/Edg\//, 'Edge'],
  [/OPR\//, 'Opera'],
  [/Firefox\//, 'Firefox'],
  [/Chrome\//, 'Chrome'],
  [/Safari\//, 'Safari'],
];

export function deviceName(): string {
  const browser = BROWSERS.find(([pattern]) => pattern.test(navigator.userAgent))?.[1] ?? 'Navegador';
  return `${navigator.platform || 'Navegador'} · ${browser}`.slice(0, 80);
}
