// tests/health.test.js

import { describe, it, expect, afterAll } from 'vitest';
import { buildApp } from '../src/app.js';

describe('GET /health', () => {
  let app;

  afterAll(async () => {
    if (app) await app.close();
  });

  it('returns 200 with service status payload', async () => {
    app = await buildApp({ logger: false });

    const response = await app.inject({
      method: 'GET',
      url: '/health',
    });

    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body.success).toBe(true);
    expect(body.status).toBe('ok');
    expect(body.service).toBe('blackline-mail-bridge-service');
    expect(typeof body.uptime).toBe('number');
  });
});
