// tests/swagger-and-ready.test.js

import { describe, it, expect, afterEach, vi } from 'vitest';
import { loadEnv } from '../src/config/env.js';
import { buildApp } from '../src/app.js';

describe('GET /ready & OpenAPI / Swagger UI (/docs)', () => {
  const apps = [];

  // Close every Fastify instance created during a test to avoid leaked hooks/handles
  afterEach(async () => {
    while (apps.length) {
      await apps.pop().close();
    }
  });

  // Creates an isolated app with a mocked SMTP transporter and customizable env overrides
  async function setupApp({ envOverrides = {}, verifyImpl } = {}) {
    const verify = vi.fn(verifyImpl || (async () => true));
    const transporter = {
      sendMail: vi.fn(async () => ({ messageId: '<ok@test>', accepted: [] })),
      verify,
      close: vi.fn(),
    };

    const app = await buildApp({
      config: loadEnv({
        NODE_ENV: 'test',
        ENABLE_SWAGGER: 'true',
        BRIDGE_CLIENTS_JSON: '{}',
        ...envOverrides,
      }),
      logger: false,
      transporter,
    });

    apps.push(app);
    return { app, verify };
  }

  it('GET /ready returns 200 when SMTP verify succeeds', async () => {
    const { app, verify } = await setupApp();

    const res = await app.inject({ method: 'GET', url: '/ready' });

    expect(verify).toHaveBeenCalledTimes(1);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      success: true,
      status: 'ready',
      service: 'blacklineuae-mail-service',
      smtp: 'connected',
    });
    expect(res.json().requestId).toBeTruthy();
  });

  it('GET /ready returns 503 when SMTP verify fails', async () => {
    const { app } = await setupApp({
      verifyImpl: async () => {
        throw new Error('ECONNREFUSED');
      },
    });

    const res = await app.inject({ method: 'GET', url: '/ready' });

    // Returns 503 with a generic message so internal SMTP errors (e.g. ECONNREFUSED) are not leaked
    expect(res.statusCode).toBe(503);
    expect(res.json()).toMatchObject({
      success: false,
      status: 'not_ready',
      service: 'blacklineuae-mail-service',
      smtp: 'unreachable',
      message: 'SMTP gateway unavailable.',
    });
  });

  it('GET /ready bypasses HTTPS enforcement in production', async () => {
    // Matches the `/ready` probe allowlist in `plugins/security.js`
    const { app } = await setupApp({
      envOverrides: { NODE_ENV: 'production' },
    });

    const res = await app.inject({ method: 'GET', url: '/ready' });
    expect(res.statusCode).toBe(200);
  });

  it('serves valid OpenAPI 3.0.3 spec at /docs/json with ApiKeyAuth and dual requestBody', async () => {
    const { app } = await setupApp();

    const res = await app.inject({ method: 'GET', url: '/docs/json' });
    expect(res.statusCode).toBe(200);

    const spec = res.json();
    expect(spec.openapi).toBe('3.0.3');
    expect(spec.info.title).toBe('Blackline UAE Mail Service API');
    expect(spec.components.securitySchemes.ApiKeyAuth).toMatchObject({
      type: 'apiKey',
      in: 'header',
      name: 'x-bridge-key',
    });

    // All key endpoints present
    expect(spec.paths['/health'].get).toBeDefined(); // liveness
    expect(spec.paths['/ready'].get).toBeDefined(); // readiness

    // Verify `plugins/swagger.js` injected dual JSON + multipart requestBody into the OpenAPI spec
    const sendPost = spec.paths['/api/v1/send'].post;
    expect(sendPost).toBeDefined(); // send email
    expect(sendPost.security).toEqual([{ ApiKeyAuth: [] }]);
    expect(sendPost.requestBody.content['application/json']).toBeDefined();
    expect(sendPost.requestBody.content['multipart/form-data']).toBeDefined();
    expect(sendPost.requestBody.content['multipart/form-data'].schema.properties.file).toMatchObject({
      type: 'string',
      format: 'binary',
    });

    // Key response codes documented
    expect(Object.keys(sendPost.responses)).toEqual(
      expect.arrayContaining(['200', '400', '403', '429', '502'])
    );
  });

  it('serves Swagger UI HTML at /docs when ENABLE_SWAGGER=true', async () => {
    const { app } = await setupApp();

    // `/docs/` serves the interactive Swagger UI HTML bundle when enabled
    const res = await app.inject({ method: 'GET', url: '/docs/' });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toContain('text/html');
    expect(res.body).toContain('swagger-ui');
  });

  it('disables /docs and /docs/json when ENABLE_SWAGGER=false', async () => {
    const { app } = await setupApp({
      envOverrides: { ENABLE_SWAGGER: 'false' },
    });

    const uiRes = await app.inject({ method: 'GET', url: '/docs/' });
    const jsonRes = await app.inject({ method: 'GET', url: '/docs/json' });

    // Both UI and raw OpenAPI JSON endpoints must return 404 when disabled
    expect(uiRes.statusCode).toBe(404);
    expect(jsonRes.statusCode).toBe(404);
  });

  /*
  it('requires HTTP Basic Auth for /docs and /docs/json when SWAGGER_USER and SWAGGER_PASS are set', async () => {
    const { app } = await setupApp({
      envOverrides: {
        SWAGGER_USER: 'admin',
        SWAGGER_PASS: 'super-secret-pass',
      },
    });

    // Missing credentials -> 401 with WWW-Authenticate challenge
    const noAuthUi = await app.inject({ method: 'GET', url: '/docs/' });
    expect(noAuthUi.statusCode).toBe(401);
    expect(noAuthUi.headers['www-authenticate']).toBe('Basic realm="API Docs"');
    expect(noAuthUi.json()).toMatchObject({
      success: false,
      message: 'Authentication required.',
    });

    // Wrong credentials -> 401 on /docs/json as well
    const badHeader = `Basic ${Buffer.from('admin:wrong-pass').toString('base64')}`;
    const badAuthJson = await app.inject({
      method: 'GET',
      url: '/docs/json',
      headers: { authorization: badHeader },
    });
    expect(badAuthJson.statusCode).toBe(401);

    // Valid credentials -> 200 on both /docs/ and /docs/json
    const goodHeader = `Basic ${Buffer.from('admin:super-secret-pass').toString('base64')}`;
    const goodAuthUi = await app.inject({
      method: 'GET',
      url: '/docs/',
      headers: { authorization: goodHeader },
    });
    const goodAuthJson = await app.inject({
      method: 'GET',
      url: '/docs/json',
      headers: { authorization: goodHeader },
    });
    expect(goodAuthUi.statusCode).toBe(200);
    expect(goodAuthJson.statusCode).toBe(200);

    // System probes must stay accessible without Swagger Basic Auth
    const healthRes = await app.inject({ method: 'GET', url: '/health' });
    const readyRes = await app.inject({ method: 'GET', url: '/ready' });
    expect(healthRes.statusCode).toBe(200);
    expect(readyRes.statusCode).toBe(200);
  });
  */
});
