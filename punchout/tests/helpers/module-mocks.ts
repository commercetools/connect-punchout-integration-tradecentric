import { testConfig, testEnvironment } from '@tests/helpers/config.helper.js';
import { vi } from 'vitest';

vi.mock('@core/config/config.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@core/config/config.js')>()),
  getConfig: vi.fn(() => testConfig()),
}));

vi.mock('@tradecentric/tradecentric.config.js', async (importOriginal) => {
  const original = await importOriginal<typeof import('@tradecentric/tradecentric.config.js')>();

  return { ...original, getTradeCentricConfig: vi.fn(() => original.loadTradeCentricConfig(testEnvironment())) };
});

vi.mock('@core/libs/logger/get-logger.js', () => ({
  getLogger: vi.fn(() => ({ debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() })),
}));
