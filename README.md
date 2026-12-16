# NovaMarket Product Service

Product catalog and seller product-management service. Built with Node.js, TypeScript, Fastify, Prisma, PostgreSQL, RabbitMQ, and gRPC.

## Core responsibilities

- Public product listing, product details, featured products, and related-product discovery.
- Product reviews and store-level product/review reads.
- Seller product creation, editing, duplication, confirmation, and deletion.
- Product image metadata and upload orchestration.
- Inventory reads and stock updates.
- Seller promotions and internal product data access.

## Additional backend features

- Expanded product lookup and batch gRPC contracts for trusted backend consumers.
- Seller-facing product lifecycle operations and product-management routes.
- Store-scoped product and review access.
- Internal service integration using the shared NovaMarket gRPC package.
- Gateway-context-aware request handling for authenticated seller operations.

## Main API areas

- `/products`: catalog, details, featured and related products, reviews.
- Seller product routes: product CRUD, image handling, inventory, and promotions.
- `/stores/:id/products` and `/stores/:id/reviews`: store-scoped catalog data.
- gRPC: product detail and batch product lookup for internal services.

Exact methods and schemas are in `src/routes/`, `src/route.ts`, and `src/grpc/`.

## Requirements

- Node.js 22+, npm, PostgreSQL, RabbitMQ, and Firebase credentials/storage configuration when image storage is enabled.

## Local setup

```bash
npm ci
cp .env.example .env
npx prisma generate
npm run dev
```

## Build and test

```bash
npm run build
npm run test:run
npx prisma migrate deploy
npm start
```

Configure `DATABASE_URL`, `PORT`, `SERVICE_VERSION`, `GIT_COMMIT`, RabbitMQ settings, gRPC addresses, and Firebase storage credentials as applicable.

## Architecture and security

Keep internal gRPC traffic on a private network and configure service authentication/TLS according to the deployment environment. Gateway identity context must only be trusted when the service is reachable through the trusted Gateway boundary.

## CI

GitHub Actions installs private npm dependencies, generates Prisma Client, builds TypeScript, and runs Vitest. CI requires read access to the private NovaMarket packages.
