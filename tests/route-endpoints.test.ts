import Fastify from "fastify";
import { describe, expect, it, vi } from "vitest";

vi.mock("../src/client/grpc/store-ownership.client.js", () => ({
  verifyStoreOwnership: vi.fn(async () => true),
}));

import { ProductRoute } from "../src/routes/product.route.js";
import { StoreRoute } from "../src/routes/store.route.js";
import { SellerRoutes } from "../src/routes/seller.route.js";
import { ModerationRoutes } from "../src/routes/moderation.route.js";
import { AdminContentRoutes } from "../src/routes/admin-content.route.js";
import { AppError } from "../src/errorHandler/AppError.js";

function registerErrorHandler(app: ReturnType<typeof Fastify>) {
  app.setErrorHandler((error: any, _request, reply) => {
    if (error.validation) {
      return reply.code(400).send({ error: { code: "VALIDATION_ERROR" } });
    }
    if (error instanceof AppError) {
      return reply.code(error.statusCode).send({ error: { code: error.code, message: error.message } });
    }
    return reply.code(500).send({ error: { code: "INTERNAL_SERVER_ERROR" } });
  });
}

async function buildApp() {
  const app = Fastify();
  registerErrorHandler(app);
  const calls: string[] = [];
  const stub = new Proxy(
    {},
    {
      get: (_target, property) => {
        const handler = String(property);
        return async (_request: unknown, reply: any) => {
          calls.push(handler);
          return reply.status(200).send({ ok: true, handler });
        };
      },
    },
  );
  ProductRoute(app, stub as any, stub as any, { prefix: "/api" });
  StoreRoute(app, stub as any, stub as any, { prefix: "/api" });
  await SellerRoutes(app, stub as any, { prefix: "/api/seller" });
  ModerationRoutes(app, stub as any, { prefix: "/api" });
  AdminContentRoutes(app, stub as any, { prefix: "/api" });
  await app.ready();
  return { app, calls };
}

describe("Product service endpoint contract", () => {
  it("registers every documented product, store, seller, moderation, and admin endpoint", async () => {
    const { app } = await buildApp();
    const expected: Array<[string, string]> = [
      ["GET", "/api/products"],
      ["GET", "/api/products/featured"],
      ["GET", "/api/products/:id"],
      ["GET", "/api/products/:id/related"],
      ["GET", "/api/products/:id/reviews"],
      ["POST", "/api/products/:id/reviews"],
      ["GET", "/api/stores/:id/products"],
      ["GET", "/api/stores/:id/reviews"],
      ["GET", "/api/seller/products"],
      ["POST", "/api/seller/products"],
      ["GET", "/api/seller/products/:productId"],
      ["PUT", "/api/seller/products/:productId"],
      ["PATCH", "/api/seller/products/:productId"],
      ["POST", "/api/seller/products/:productId"],
      ["DELETE", "/api/seller/products/:productId"],
      ["POST", "/api/seller/products/:productId/images"],
      ["GET", "/api/seller/inventory"],
      ["PATCH", "/api/seller/inventory/:productId"],
      ["GET", "/api/seller/products/inventory"],
      ["PATCH", "/api/seller/products/:productId/inventory/"],
      ["POST", "/api/seller/products/:productId/reviews/:id/"],
      ["GET", "/api/seller/reviews"],
      ["POST", "/api/seller/reviews/:id"],
      ["GET", "/api/seller/promotions"],
      ["POST", "/api/seller/promotions"],
      ["PUT", "/api/seller/promotions/:promotionId"],
      ["PATCH", "/api/seller/promotions/:promotionId"],
      ["DELETE", "/api/seller/promotions/:promotionId"],
      ["GET", "/api/admin/products"],
      ["GET", "/api/admin/products/:id"],
      ["PATCH", "/api/admin/products/:id"],
      ["GET", "/api/moderator/products"],
      ["GET", "/api/moderator/products/:id"],
      ["PATCH", "/api/moderator/products/:id"],
      ["GET", "/api/moderator/inventory"],
      ["GET", "/api/moderator/inventory/audits"],
      ["GET", "/api/moderator/inventory/:productId"],
      ["POST", "/api/moderator/inventory/:productId"],
      ["GET", "/api/admin/promotions"],
      ["GET", "/api/admin/promotions/:id"],
      ["PATCH", "/api/admin/promotions/:id"],
      ["GET", "/api/admin/reviews"],
      ["PATCH", "/api/admin/reviews/:id"],
    ];
    for (const [method, url] of expected) {
      expect(app.hasRoute({ method: method as any, url }), `${method} ${url}`).toBe(true);
    }
    await app.close();
  });

  it("enforces administrator access on admin routes and moderator access on moderation routes", async () => {
    const { app } = await buildApp();

    const anonymous = await app.inject({ method: "GET", url: "/api/admin/products" });
    expect(anonymous.statusCode).toBe(401);

    const buyer = await app.inject({
      method: "GET",
      url: "/api/admin/products",
      headers: { "x-user-id": "user-1", "x-user-role": "buyer" },
    });
    expect(buyer.statusCode).toBe(403);

    const moderatorOnAdmin = await app.inject({
      method: "PATCH",
      url: "/api/admin/products/11111111-1111-4111-8111-111111111111",
      headers: { "x-user-id": "mod-1", "x-user-role": "moderator" },
      payload: { status: "approved" },
    });
    expect(moderatorOnAdmin.statusCode).toBe(403);

    const admin = await app.inject({
      method: "GET",
      url: "/api/admin/products",
      headers: { "x-user-id": "admin-1", "x-user-role": "admin" },
    });
    expect(admin.statusCode).toBe(200);

    const sellerOnModerator = await app.inject({
      method: "GET",
      url: "/api/moderator/products",
      headers: { "x-user-id": "seller-1", "x-user-role": "seller" },
    });
    expect(sellerOnModerator.statusCode).toBe(403);

    const moderator = await app.inject({
      method: "GET",
      url: "/api/moderator/products",
      headers: { "x-user-id": "mod-1", "x-user-role": "moderator" },
    });
    expect(moderator.statusCode).toBe(200);
    await app.close();
  });

  it("validates review payloads and identifiers before calling the controller", async () => {
    const { app, calls } = await buildApp();

    const badUuid = await app.inject({
      method: "POST",
      url: "/api/products/not-a-uuid/reviews",
      headers: { "x-user-id": "user-1" },
      payload: { rating: 5, comment: "Good" },
    });
    expect(badUuid.statusCode).toBe(400);

    const badRating = await app.inject({
      method: "POST",
      url: "/api/products/11111111-1111-4111-8111-111111111111/reviews",
      headers: { "x-user-id": "user-1" },
      payload: { rating: 9, comment: "Good" },
    });
    expect(badRating.statusCode).toBe(400);

    const badComment = await app.inject({
      method: "POST",
      url: "/api/products/11111111-1111-4111-8111-111111111111/reviews",
      payload: {},
    });
    expect(badComment.statusCode).toBe(400);

    const valid = await app.inject({
      method: "POST",
      url: "/api/products/11111111-1111-4111-8111-111111111111/reviews",
      headers: { "x-user-id": "user-1" },
      payload: { rating: 5, comment: "Good" },
    });
    expect(valid.statusCode).toBe(200);
    expect(calls).toContain("createProductReview");
    await app.close();
  });

  it("validates seller product, inventory, and promotion payloads", async () => {
    const { app } = await buildApp();
    const sellerHeaders = {
      "x-user-id": "seller-1",
      "x-user-role": "seller",
      "x-store-id": "store-1",
    };

    const missingProductFields = await app.inject({
      method: "POST",
      url: "/api/seller/products",
      headers: sellerHeaders,
      payload: {},
    });
    expect(missingProductFields.statusCode).toBe(400);

    const badCategory = await app.inject({
      method: "POST",
      url: "/api/seller/products",
      headers: sellerHeaders,
      payload: { name: "Phone", price: 10, categoryId: "bad", stock: 1 },
    });
    expect(badCategory.statusCode).toBe(400);

    const missingStoreMetadata = await app.inject({
      method: "POST",
      url: "/api/seller/products",
      headers: sellerHeaders,
      payload: {
        name: "Phone",
        price: 10,
        categoryId: "11111111-1111-4111-8111-111111111111",
        stock: 1,
      },
    });
    expect(missingStoreMetadata.statusCode).toBe(400);

    const validProduct = await app.inject({
      method: "POST",
      url: "/api/seller/products",
      headers: sellerHeaders,
      payload: {
        name: "Phone",
        storeName: "Store",
        categoryName: "Electronics",
        price: 10,
        categoryId: "11111111-1111-4111-8111-111111111111",
        stock: 1,
      },
    });
    expect(validProduct.statusCode).toBe(200);

    const badStock = await app.inject({
      method: "PATCH",
      url: "/api/seller/inventory/11111111-1111-4111-8111-111111111111",
      headers: sellerHeaders,
      payload: { stock: -1, threshold: 1 },
    });
    expect(badStock.statusCode).toBe(400);

    const invalidPromotion = await app.inject({
      method: "POST",
      url: "/api/seller/promotions",
      headers: sellerHeaders,
      payload: {},
    });
    expect(invalidPromotion.statusCode).toBe(400);
    await app.close();
  });

  it("validates moderation decisions and inventory audits", async () => {
    const { app } = await buildApp();
    const moderatorHeaders = { "x-user-id": "mod-1", "x-user-role": "moderator" };
    const adminHeaders = { "x-user-id": "admin-1", "x-user-role": "super_admin" };

    const invalidId = await app.inject({
      method: "PATCH",
      url: "/api/moderator/products/not-a-uuid",
      headers: moderatorHeaders,
      payload: { status: "approved" },
    });
    expect(invalidId.statusCode).toBe(400);

    const invalidStatus = await app.inject({
      method: "PATCH",
      url: "/api/moderator/products/11111111-1111-4111-8111-111111111111",
      headers: moderatorHeaders,
      payload: { status: "pending" },
    });
    expect(invalidStatus.statusCode).toBe(400);

    const approved = await app.inject({
      method: "PATCH",
      url: "/api/moderator/products/11111111-1111-4111-8111-111111111111",
      headers: moderatorHeaders,
      payload: { status: "approved" },
    });
    expect(approved.statusCode).toBe(200);

    const negativeCount = await app.inject({
      method: "POST",
      url: "/api/moderator/inventory/11111111-1111-4111-8111-111111111111",
      headers: moderatorHeaders,
      payload: { countedStock: -5 },
    });
    expect(negativeCount.statusCode).toBe(400);

    const audited = await app.inject({
      method: "POST",
      url: "/api/moderator/inventory/11111111-1111-4111-8111-111111111111",
      headers: moderatorHeaders,
      payload: { countedStock: 5, reason: "cycle count" },
    });
    expect(audited.statusCode).toBe(200);

    const invalidAdminStatus = await app.inject({
      method: "PATCH",
      url: "/api/admin/promotions/11111111-1111-4111-8111-111111111111",
      headers: adminHeaders,
      payload: { status: "expired" },
    });
    expect(invalidAdminStatus.statusCode).toBe(400);

    const moderateReview = await app.inject({
      method: "PATCH",
      url: "/api/admin/reviews/11111111-1111-4111-8111-111111111111",
      headers: adminHeaders,
      payload: { status: "hidden" },
    });
    expect(moderateReview.statusCode).toBe(200);
    await app.close();
  });
});
