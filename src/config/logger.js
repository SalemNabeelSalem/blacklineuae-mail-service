// src/config/logger.js

/**
 * Builds Fastify's native Pino logger configuration.
 * - Redacts sensitive headers and SMTP credentials automatically.
 * - Uses pino-pretty in local development and structured JSON in production.
 */
export function buildLoggerConfig(config) {
  // When config.NODE_ENV === 'test', it returns false, which tells Fastify to disable logging so test output stays clean.
  if (config.NODE_ENV === 'test') {
    return false;
  }

  const baseConfig = {
    level: config.LOG_LEVEL,
    base: {
      service: 'blackline-mail-service',
      env: config.NODE_ENV,
    },
    redact: {
      paths: [
        'req.headers["x-bridge-key"]',
        'req.headers.authorization',
        'smtp.pass',
        '*.pass',
        '*.password',
        '*.apiKey',
      ],
      censor: '[REDACTED]',
    },
  };

  if (config.NODE_ENV === 'development') {
    return {
      ...baseConfig,
      transport: {
        target: 'pino-pretty',
        options: {
          colorize: true,
          translateTime: 'SYS:HH:MM:ss',
          ignore: 'pid,hostname',
        },
      },
    };
  }

  return baseConfig;
}
