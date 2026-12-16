# NovaMarket Product Service

Product catalog and seller product-management service. Built with Node.js, TypeScript, Fastify, Prisma, PostgreSQL, RabbitMQ, and gRPC.

## Responsibilities

- Public product listing, product details, featured products, and related-product discovery.
- Product reviews and store-level product/review reads.
- Seller product creation, editing, duplication, confirmation, and deletion.
- Product image metadata and upload orchestration.
- Inventory reads and stock updates.
- Seller promotions.
- Product data access for internal gRPC consumers.

## Main API groups

- `/products`: catalog, details, featured and related products, reviews.
- Seller product routes: product CRUD, image handling, inventory and promotions.
- `/stores/:id/products` and `/stores/:id/reviews`: store-scoped catalog data.
- gRPC: product detail and batch product lookup for internal services.

Exact prefixes, methods, and validation schemas are in `src/routes/`, `src/route.ts`, and `src/grpc/`.

## Requirements

- Node.js 22+
- npm
- PostgreSQL
- RabbitMQ (for event integration)
- Firebase credentials/storage configuration when image storage is enabled

## Local setup

```bash
npm ci
cp .env.example .env
npm run prisma:generate
npm run prisma:migrate
npm run dev
```

Build and test:

```bash
npm run build
npm run test:run
npm run prisma:deploy
npm start
```

Default service port is configured by `PORT`.

## Configuration

Set `DATABASE_URL`, `PORT`, `SERVICE_VERSION`, `GIT_COMMIT`, RabbitMQ settings, store gRPC address, and Firebase storage credentials as applicable. Keep internal gRPC traffic on a private network and configure service authentication/TLS according to the deployment environment.

## Project layout

- `src/routes/` and `src/controller/`: public and seller API.
- `src/repository/`: Prisma-backed data access.
- `src/grpc/`: internal product gRPC server.
- `src/middleware/userContext.ts`: gateway-provided user context.
- `prisma/`: database schema and migrations.

## CI

GitHub Actions installs private npm dependencies, generates Prisma Client, builds TypeScript, and runs Vitest. CI requires package read access for the NovaMarket private packages.
