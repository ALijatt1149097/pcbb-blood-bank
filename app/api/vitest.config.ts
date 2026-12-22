import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Tests share one database, so run the files one after another.
    fileParallelism: false,
    env: {
      JWT_SECRET: 'test-only-secret-that-is-long-enough-123456',
      NADRA_URL: 'http://nadra.invalid',
      NADRA_API_KEY: 'test-key',
      PAY_URL: 'http://pay.invalid',
      PAY_API_KEY: 'test-pay-key',
      PAY_WEBHOOK_SECRET: 'test-webhook-secret',
      // Test-only keys for the personal data protection (64 hex characters each).
      PII_ENCRYPTION_KEY: '1111111111111111111111111111111111111111111111111111111111111111',
      PII_INDEX_KEY: '2222222222222222222222222222222222222222222222222222222222222222',
    },
  },
});
