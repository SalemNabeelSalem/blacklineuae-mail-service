// tests/env-and-logger.test.js

import { describe, it, expect } from 'vitest';
import { loadEnv, parseBridgeClients } from '../src/config/env.js';
import { buildLoggerConfig } from '../src/config/logger.js';

// Unit tests for Zod environment validation and bridge-key SHA-256 hashing
describe('env config validation', () => {
  it('parses valid multi-site BRIDGE_CLIENTS_JSON into SHA-256 digests', () => {
    const clients = parseBridgeClients(
      JSON.stringify({
        'strong-key-123456': {
          appId: 'blacklineuae',
          brandName: 'Black Line UAE',
          fromEmail: 'info@blacklineuae.com',
          fromName: 'Black Line UAE',
        },
      })
    );

    // Pre-computed 32-byte digest enables `crypto.timingSafeEqual` in `plugins/auth.js`
    expect(clients).toHaveLength(1);
    expect(Buffer.isBuffer(clients[0].digest)).toBe(true);
    expect(clients[0].digest).toHaveLength(32); // SHA-256 output size
    // Default `accentColor` should be applied when omitted
    expect(clients[0].client).toMatchObject({
      appId: 'blacklineuae',
      brandName: 'Black Line UAE',
      accentColor: '#84754e',
    });
  });

  it('throws on invalid BRIDGE_CLIENTS_JSON syntax', () => {
    expect(() => parseBridgeClients('{not-valid-json')).toThrow(
      /BRIDGE_CLIENTS_JSON is not valid JSON/
    );
  });

  it('throws when API key is shorter than 8 characters', () => {
    // Error message should pinpoint the offending key path in BRIDGE_CLIENTS_JSON
    expect(() =>
      parseBridgeClients(
        JSON.stringify({
          short: {
            appId: 'site',
            brandName: 'Site',
            fromEmail: 'a@b.com',
            fromName: 'Site',
          },
        })
      )
    ).toThrow(/BRIDGE_CLIENTS_JSON\.short/);
  });

  it('throws when fromEmail is invalid', () => {
    // Verify `loadEnv` surfaces nested schema validation errors cleanly
    expect(() =>
      loadEnv({
        NODE_ENV: 'test',
        BRIDGE_CLIENTS_JSON: JSON.stringify({
          'valid-key-123456': {
            appId: 'site',
            brandName: 'Site',
            fromEmail: 'not-an-email',
            fromName: 'Site',
          },
        }),
      })
    ).toThrow(/fromEmail/);
  });
});

// Unit tests for environment-specific Pino logger options and secret redaction
describe('pino logger configuration', () => {
  it('disables logging in test env', () => {
    // Returning `false` instructs Fastify to silence logs during test runs
    expect(buildLoggerConfig({ NODE_ENV: 'test', LOG_LEVEL: 'info' })).toBe(false);
  });

  it('enables pino-pretty transport in development env', () => {
    // Local dev uses readable formatting while still keeping header redaction active
    const cfg = buildLoggerConfig({ NODE_ENV: 'development', LOG_LEVEL: 'debug' }); // cfg -> configuration for logger
    expect(cfg.level).toBe('debug');
    expect(cfg.transport.target).toBe('pino-pretty');
    expect(cfg.redact.paths).toContain('req.headers["x-bridge-key"]');
  });

  it('emits structured JSON config with sensitive field redaction in production', () => {
    // No pretty transport in production so stdout stays machine-parseable JSON for log aggregators
    const cfg = buildLoggerConfig({ NODE_ENV: 'production', LOG_LEVEL: 'info' });
    expect(cfg.transport).toBeUndefined();
    expect(cfg.base).toEqual({
      service: 'blacklineuae-mail-service',
      env: 'production',
    });
    expect(cfg.redact.censor).toBe('[REDACTED]');
    expect(cfg.redact.paths).toEqual(
      expect.arrayContaining([
        'req.headers["x-bridge-key"]',
        'req.headers.authorization',
        'smtp.pass',
        '*.password',
        '*.apiKey',
      ])
    );
  });
});
