// tests/health.test.js

import { describe, it, expect, afterAll } from 'vitest';
import { buildApp } from '../src/app.js';

describe('GET /health', () => {
  let app;

  // Close the Fastify instance (and its `onClose` hooks) after tests finish
  afterAll(async () => {
    if (app) await app.close();
  });

  it('returns 200 with service status payload', async () => {
    // Silence Pino logs so test output stays clean
    app = await buildApp({ logger: false });

    // Send an in-memory HTTP request without binding a TCP port
    const response = await app.inject({
      method: 'GET',
      url: '/health',
    });

    // Verify HTTP 200 status and liveness payload contract
    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body.success).toBe(true);
    expect(body.status).toBe('ok');
    expect(body.service).toBe('blacklineuae-mail-service');
    expect(typeof body.uptime).toBe('number');
  });
});
