// src/config/env.js

// Load variables from `.env` into `process.env` as a side effect on module import
import 'dotenv/config';
import crypto from 'node:crypto';
import { z } from 'zod';

// Schema for each per-site client profile inside `BRIDGE_CLIENTS_JSON`
const bridgeClientSchema = z.object({
  appId: z.string().trim().min(1, 'appId is required'),
  brandName: z.string().trim().min(1, 'brandName is required'),
  fromEmail: z.string().trim().email('fromEmail must be a valid email'),
  fromName: z.string().trim().min(1, 'fromName is required'),
  accentColor: z.string().trim().optional().default('#84754e'),
  footerText: z.string().trim().optional(),
  allowedRecipients: z.array(z.string().trim().email()).optional(),
});

// Maps `<apiKey>` (min 8 chars) -> client branding and recipient allowlist config
const bridgeClientsMapSchema = z.record(
  z.string().min(8, 'Bridge API key must be at least 8 characters'),
  bridgeClientSchema
);

// Validates raw string env vars; booleans use enum + transform because `z.coerce.boolean()` treats `"false"` as `true`
const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  HOST: z.string().min(1).default('0.0.0.0'),
  // Optional public base URL used in the OpenAPI `servers` dropdown (defaults to local URL in dev)
  PUBLIC_URL: z.string().trim().url('PUBLIC_URL must be a valid URL').optional().or(z.literal('')),
  LOG_LEVEL: z
    .enum(['fatal', 'error', 'warn', 'info', 'success', 'debug', 'trace', 'silent'])
    .default('info'),
  ENABLE_SWAGGER: z
    .enum(['true', 'false'])
    .default('true')
    .transform((v) => v === 'true'),
  SWAGGER_USER: z.string().trim().default(''),
  SWAGGER_PASS: z.string().trim().default(''),
  RATE_LIMIT_MAX: z.coerce.number().int().positive().default(5), // 5 emails per minute
  RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(60000), // 60000 ms = 1 minute

  SMTP_HOST: z.string().default('127.0.0.1'),
  SMTP_PORT: z.coerce.number().int().positive().default(465),
  SMTP_SECURE: z
    .enum(['true', 'false'])
    .default('true')
    .transform((v) => v === 'true'),
  SMTP_USER: z.string().default(''),
  SMTP_PASS: z.string().default(''),

  BRIDGE_CLIENTS_JSON: z.string().default('{}'),
});

/**
 * Parses `BRIDGE_CLIENTS_JSON` and pre-computes fixed-length SHA-256 digests
 * so API key comparison in `plugins/auth.js` can use `crypto.timingSafeEqual` safely.
 */
export function parseBridgeClients(rawJson) {
  let rawObject;

  try {
    rawObject = JSON.parse(rawJson || '{}');
  } catch {
    throw new Error('Invalid environment configuration: BRIDGE_CLIENTS_JSON is not valid JSON.');
  }

  const parsed = bridgeClientsMapSchema.safeParse(rawObject); // this line validates the BRIDGE_CLIENTS_JSON object against the bridgeClientsMapSchema

  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `BRIDGE_CLIENTS_JSON.${issue.path.join('.')}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid environment configuration: ${details}`);
  }

  return Object.entries(parsed.data).map(([apiKey, client]) => ({
    digest: crypto.createHash('sha256').update(apiKey).digest(),
    client,
  }));
}

/**
 * Validates and returns typed runtime configuration from environment variables.
 */
export function loadEnv(source = process.env) {
  const parsed = envSchema.safeParse(source);

  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid environment configuration: ${details}`);
  }

  const clients = parseBridgeClients(parsed.data.BRIDGE_CLIENTS_JSON);

  return {
    ...parsed.data,
    clients,
  };
}
