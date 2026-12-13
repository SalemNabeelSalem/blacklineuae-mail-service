# Blackline Mail Service

A centralized email service used by Blackline websites and applications to send emails using **Fastify.js** framework.

## Project Structure

```text
blackline-mail-service/
├── src/
│   ├── config/        # Zod-validated environment configuration
│   ├── plugins/       # Fastify plugins (auth, rate-limit, security, multipart, swagger)
│   ├── schemas/       # JSON Schemas for Fastify validation & OpenAPI docs
│   ├── services/      # Nodemailer SMTP transport & multi-brand HTML templates
│   ├── utils/         # Magic-byte file validation & header/HTML sanitization
│   ├── routes/v1/     # Versioned HTTP endpoints
│   ├── app.js         # Fastify factory (`buildApp`) for testing & server reuse
│   └── server.js      # HTTP server entrypoint
└── tests/             # Vitest unit & `app.inject()` integration tests
```

## Commands

- `npm run dev` — Run with Node `--watch`
- `npm start` — Start production server
- `npm test` — Run Vitest test suite
