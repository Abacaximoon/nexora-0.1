import { defineConfig, devices } from '@playwright/test';

/**
 * E2E contra uma aplicação já em execução (sem `webServer`): API, worker e banco são externos.
 * O primeiro teste exige um servidor limpo (`needsSetup: true`).
 */
export default defineConfig({
  testDir: 'tests/e2e',
  // Separado das capturas de evidência: o Playwright apaga esta pasta a cada execução.
  outputDir: 'test-results/artifacts',
  workers: 1,
  fullyParallel: false,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  reporter: 'list',
  use: {
    ...devices['Desktop Chrome'],
    baseURL: process.env.E2E_BASE_URL ?? 'http://127.0.0.1:8585',
    locale: 'pt-BR',
    actionTimeout: 15_000,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
  },
});
