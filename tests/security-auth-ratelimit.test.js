// tests/security-auth-ratelimit.test.js

import { describe, it, expect, afterEach } from 'vitest';
import { loadEnv } from '../src/config/env.js';
import { buildApp } from '../src/app.js';

// Two distinct bridge clients for verifying multi-site auth and per-app rate-limit isolation
const TEST_CLIENTS = JSON.stringify({
  'site-a-secret-key-1234': {
    appId: 'blacklineuae',
    brandName: 'Black Line UAE',
    fromEmail: 'info@blacklineuae.com',
    fromName: 'Black Line UAE',
  },
  'site-b-secret-key-5678': {
    appId: 'bawabatalbaharain',
    brandName: 'Bawabat Al Bahrain',
    fromEmail: 'info@bawabatalbaharain.com',
    fromName: 'Bawabat Al Bahrain',
  },
});

// Builds a validated test config with a low default rate limit (2 req/min) for fast assertions
function createTestConfig(overrides = {}) {
  return loadEnv({
    NODE_ENV: 'test',
    RATE_LIMIT_MAX: '2',
    RATE_LIMIT_WINDOW_MS: '60000',
    BRIDGE_CLIENTS_JSON: TEST_CLIENTS,
    ...overrides, // overrides default values
  });
}

describe('Security, Auth, Rate Limiting & Request IDs', () => {
  const apps = []; // store apps

  // Close every Fastify instance created during a test to prevent leaked hooks/handles
  afterEach(async () => {
    while (apps.length) {
      await apps.pop().close();
    }
  });

  // Creates an isolated app with silenced logs and a synthetic protected/rate-limited endpoint
  async function makeApp(configOverrides = {}) {
    const app = await buildApp({
      config: createTestConfig(configOverrides),
      logger: false,
    });

    // Register a protected + rate-limited test route mirroring E1.3 route setup
    app.post(
      '/api/v1/test-protected',
      {
        preHandler: [app.authenticateBridge],
        config: {
          rateLimit: {},
        },
      },
      async (request) => ({
        success: true,
        appId: request.bridgeClient.appId,
        requestId: request.id,
      })
    );

    apps.push(app);
    return app;
  }

  it('sets security headers and echoes X-Request-Id', async () => {
    const app = await makeApp();

    const res1 = await app.inject({ method: 'GET', url: '/health' }); // health check
    expect(res1.statusCode).toBe(200);
    expect(res1.headers['x-frame-options']).toBe('DENY'); // means site cannot be embedded in iframes from other sites
    expect(res1.headers['x-content-type-options']).toBe('nosniff'); // means browser should not try to guess the content type
    expect(res1.headers['x-request-id']).toBeTruthy(); // means the request id is generated and can be used for tracing

    // Caller-supplied correlation ID must be echoed back as response header
    const customId = 'req-trace-12345';
    const res2 = await app.inject({
      method: 'GET',
      url: '/health',
      headers: { 'x-request-id': customId },
    });
    expect(res2.headers['x-request-id']).toBe(customId); // ensures caller-supplied correlation ID is echoed in response header
  });

  it('enforces HTTPS in production on API routes while allowing /health probe', async () => {
    const app = await makeApp({ NODE_ENV: 'production' });

    // Liveness probe bypasses HTTPS enforcement even in production
    const healthRes = await app.inject({ method: 'GET', url: '/health' });
    expect(healthRes.statusCode).toBe(200);

    // Plain HTTP request to an API route is rejected with 405
    const httpApiRes = await app.inject({
      method: 'POST',
      url: '/api/v1/test-protected',
      headers: { 'x-bridge-key': 'site-a-secret-key-1234' },
    });
    expect(httpApiRes.statusCode).toBe(405);
    expect(httpApiRes.json().success).toBe(false);

    // Forwarded HTTPS header is honored because `trustProxy: true` is enabled in `app.js`
    const httpsApiRes = await app.inject({
      method: 'POST',
      url: '/api/v1/test-protected',
      headers: {
        'x-bridge-key': 'site-a-secret-key-1234',
        'x-forwarded-proto': 'https',
      },
    });
    expect(httpsApiRes.statusCode).toBe(200);
    expect(httpsApiRes.json().appId).toBe('blacklineuae');
  });

  it('rejects missing or invalid X-Bridge-Key with 403 and accepts multi-site keys', async () => {
    const app = await makeApp();

    const missingRes = await app.inject({
      method: 'POST',
      url: '/api/v1/test-protected',
    });
    expect(missingRes.statusCode).toBe(403);
    expect(missingRes.json().message).toBe('Unauthorized key.');

    const wrongRes = await app.inject({
      method: 'POST',
      url: '/api/v1/test-protected',
      headers: { 'x-bridge-key': 'wrong-key-value-0000' },
    });
    expect(wrongRes.statusCode).toBe(403);

    // Supports quote-wrapped keys for PHP bridge compatibility
    const siteARes = await app.inject({
      method: 'POST',
      url: '/api/v1/test-protected',
      headers: { 'x-bridge-key': '"site-a-secret-key-1234"' },
    });
    expect(siteARes.statusCode).toBe(200);
    expect(siteARes.json().appId).toBe('blacklineuae');

    const siteBRes = await app.inject({
      method: 'POST',
      url: '/api/v1/test-protected',
      headers: { 'x-bridge-key': 'site-b-secret-key-5678' },
    });
    expect(siteBRes.statusCode).toBe(200);
    expect(siteBRes.json().appId).toBe('bawabatalbaharain');
  });

  it('enforces per-app/per-IP rate limiting after authentication', async () => {
    const app = await makeApp({ RATE_LIMIT_MAX: '2' });

    // Unauthorized requests should return 403 without burning valid client quota
    const unauthRes = await app.inject({
      method: 'POST',
      url: '/api/v1/test-protected',
      headers: { 'x-bridge-key': 'invalid-key-12345' },
    });
    expect(unauthRes.statusCode).toBe(403);

    // 1st and 2nd authorized requests succeed
    for (let i = 0; i < 2; i++) {
      const okRes = await app.inject({
        method: 'POST',
        url: '/api/v1/test-protected',
        headers: {
          'x-bridge-key': 'site-a-secret-key-1234',
          'x-client-ip': '203.0.113.10',
        },
      });
      expect(okRes.statusCode).toBe(200);
    }

    // 3rd request from same app + IP is rate-limited
    const blockedRes = await app.inject({
      method: 'POST',
      url: '/api/v1/test-protected',
      headers: {
        'x-bridge-key': 'site-a-secret-key-1234',
        'x-client-ip': '203.0.113.10',
      },
    });
    expect(blockedRes.statusCode).toBe(429);
    expect(blockedRes.json().success).toBe(false);
    expect(blockedRes.json().message).toBe('Rate limit exceeded.');

    // Different client IP or different app still has its own quota
    const otherIpRes = await app.inject({
      method: 'POST',
      url: '/api/v1/test-protected',
      headers: {
        'x-bridge-key': 'site-a-secret-key-1234',
        'x-client-ip': '203.0.113.99',
      },
    });
    expect(otherIpRes.statusCode).toBe(200);
  });
});
