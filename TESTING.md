# TESTING — Nova_product_service

## Stack and scope
- TypeScript / Fastify 5 / Prisma, Vitest 5.
- Tests cover product/catalog validation, pricing/services, reviews, promotions, moderation, admin/moderator/seller access control, internal auth, and route contracts.
- Verified on 2026-12-16: `npx vitest run` -> **4 files, 36 tests passed**; `npm run build` passes.

## Commands
```bash
npm ci
npx vitest run
npm run build
```

## Test inventory
| File | Coverage |
| --- | --- |
| `tests/validation-and-services.test.ts` (new) | Validation helpers and product/review/promotion/moderation service behavior with mocked repositories/clients. |
| `tests/route-endpoints.test.ts` (new) | Route registration matrix and admin/moderator/seller authorization/validation contracts with real Fastify routes and stub controllers. |
| `tests/internal-service-auth.test.ts` | Internal gateway token enforcement and health exemption. |
| `src/middleware/adminRole.test.ts` | Existing administrator role predicate coverage. |

## Endpoint map covered
- Public/products: `/api/products/:id/reviews` (including invalid UUID), health `/health`.
- Seller: `/api/seller/products`, `/api/seller/inventory/:id`, `/api/seller/promotions`.
- Moderator: `/api/moderator/products`, `/api/moderator/products/:id` (including invalid UUID), `/api/moderator/inventory/:id`.
- Admin: `/api/admin/products`, `/api/admin/products/:id`, `/api/admin/reviews/:id`, `/api/admin/promotions/:id`.
- Internal auth helper: protected `/resource` and public `/health`.
- `route-endpoints.test.ts` asserts every documented route entry from `src/routes` is registered and checks role/auth/validation behavior for representative paths.

## Environment and test configuration
- `vitest.config.ts` (new) includes `tests/**/*.test.ts` and `src/**/*.test.ts`, excludes `node_modules` and `dist`, timeout 15s.
- This removes the old duplicate execution of compiled `dist/middleware/adminRole.test.js`.
- No live DB, RabbitMQ, Firebase, or gRPC server is required; tests use local env token values and mocked collaborators.

## Mocks and isolation
- Repository/service/controller stubs with `vi.fn()`; Fastify route tests use real middleware (adminRole/role checks, schemas) and stub controllers.
- Tests close Fastify apps and restore env/spies.

## Source/build notes
- Build (`tsc`) passes on this branch. No production behavior change was required in this repo for tests.
- Earlier baseline detail: repository had compiled test output under `dist`, now ignored by Vitest.

## Known gaps and limitations
- No live PostgreSQL/Prisma, RabbitMQ consumer/publisher, Firebase, or gRPC integration tests.
- Route tests validate registration and selected contracts; full end-to-end persistence is not exercised.
- UI is outside this repository.

## Coverage method
- No enforced threshold; `npx vitest run --coverage` after adding `@vitest/coverage-v8`.
