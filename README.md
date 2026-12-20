<div align="center">
  <a href="https://fastify.dev/">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/fastify/graphics/HEAD/fastify-white-landscape.svg">
      <source media="(prefers-color-scheme: light)" srcset="https://raw.githubusercontent.com/fastify/graphics/HEAD/fastify-landscape.svg">
      <img alt="Fastify Logo" src="https://raw.githubusercontent.com/fastify/graphics/HEAD/fastify-landscape-outlined.svg" width="240">
    </picture>
  </a>

  <h1>Blackline UAE — Mail Service</h1>

  <p>
    A centralized email service used by <strong>Blackline UAE</strong> websites and applications to send emails, built with <strong>Fastify.js</strong>.
  </p>

  <p>
    <img src="https://img.shields.io/badge/Fastify-000000?style=for-the-badge&logo=fastify&logoColor=white" alt="Fastify">
    <img src="https://img.shields.io/badge/Node.js-339933?style=for-the-badge&logo=node.js&logoColor=white" alt="Node.js">
    <img src="https://img.shields.io/badge/Zod-3E67B1?style=for-the-badge&logo=zod&logoColor=white" alt="Zod">
    <img src="https://img.shields.io/badge/Vitest-6E9F18?style=for-the-badge&logo=vitest&logoColor=white" alt="Vitest">
  </p>
</div>

---

## Project Structure

```text
blacklineuae-mail-service/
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

---

## 💡 Overview

**Blackline UAE — Mail Service** is a centralized, production-ready transactional email API built with **Fastify** and **Node.js**. It acts as a secure bridge that allows multiple Blackline UAE websites and internal applications to dispatch branded emails and attachments through a single SMTP service without exposing SMTP credentials or duplicating mail logic across projects.

---

## ✨ Key Features

- Send emails via JSON or `multipart/form-data` (`POST /api/v1/send`).
- Bridge API key auth (`x-bridge-key`) and optional recipient allowlists.
- Branded, responsive HTML templates per client.
- 5 MB attachment validation using binary magic bytes (PDF, DOC, DOCX, JPG, PNG, WebP).
- SMTP header-injection, HTML-escaping, and filename sanitization.
- Helmet security headers, rate limiting, Pino logging, and Swagger/OpenAPI docs.
- Unauthenticated health check (`GET /api/v1/health`).
- Unit and integration tests with Vitest.

---

## 🤝 Thank you
🙏 Thanks for visiting this project.