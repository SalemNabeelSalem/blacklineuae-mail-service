// src/config/logger.js

/**
 * Builds Fastify's native Pino logger configuration.
 * - Redacts sensitive headers and SMTP credentials automatically.
 * - Uses `pino-pretty` in local development and structured JSON in production.
 */
export function buildLoggerConfig(config) {
  // When config.NODE_ENV === 'test', it returns false, which tells Fastify to disable logging so test output stays clean.
  if (config.NODE_ENV === 'test') {
    return false;
  }

  const baseConfig = {
    level: config.LOG_LEVEL,
    customLevels: {
      success: 35, // between info (30) and warn (40)
    },
    // Static fields included on every log line for filtering in log aggregators
    base: {
      service: 'blacklineuae-mail-service',
      env: config.NODE_ENV,
    },
    // Scrub secrets and auth headers before logs hit stdout
    redact: {
      paths: [
        'req.headers["x-bridge-key"]',
        'req.headers.authorization',
        'smtp.pass',
        '*.pass',
        '*.password',
        '*.apiKey',
      ],
      censor: '[REDACTED]', // that value will be replaced in all logs with this string.
    },
  };

  // Pretty-print logs in local dev; production falls through to raw JSON for log pipelines
  if (config.NODE_ENV === 'development') {
    return {
      ...baseConfig,
      transport: {
        target: 'pino-pretty',
        options: {
          colorize: true,
          translateTime: 'SYS:HH:MM:ss',
          ignore: 'pid,hostname',
          customLevels: 'success:35',
          customColors: 'info:blue,success:green,debug:magenta',
          useOnlyCustomProps: false, // keep built-in INFO/WARN/ERROR levels and colors
        },
      },
    };
  }

  return {
    ...baseConfig,
    // Emit "level":"success" / "info" / "warn" / "error" instead of numbers (30/40/50)
    formatters: {
      level: (label) => ({ level: label }),
    },
  };
}
