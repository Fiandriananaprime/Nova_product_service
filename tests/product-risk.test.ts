import { beforeEach, describe, expect, it, vi } from "vitest";

const { verifyStoreOwnershipMock, queryRawMock } = vi.hoisted(() => ({
  verifyStoreOwnershipMock: vi.fn(async () => true),
  queryRawMock: vi.fn(),
}));

vi.mock("../src/client/grpc/store-ownership.client.js", () => ({
  verifyStoreOwnership: verifyStoreOwnershipMock,
}));
vi.mock("../src/database/prisma.js", () => ({
  prisma: { $queryRaw: queryRawMock },
}));

import { SellerController } from "../src/controller/seller.controller.js";
import { InventoryRepository } from "../src/repository/Inventory.repository.js";
import { ForbiddenError } from "../src/errorHandler/InvalidCredentials.js";

function controller(productService: Record<string, unknown>) {
  return new SellerController(
    productService as any,
    {} as any,
    {} as any,
  );
}

function sellerRequest() {
  return {
    userId: "seller-1",
    role: "seller",
    headers: { "x-store-id": "store-1" },
    body: { name: "Phone", price: 10 },
    params: {},
    query: {},
  } as any;
}

function reply() {
  const sent: { statusCode?: number; body?: unknown } = {};
  return {
    sent,
    status(code: number) {
      sent.statusCode = code;
      return {
        send(body: unknown) {
          sent.body = body;
          return sent;
        },
      };
    },
  } as any;
}

beforeEach(() => {
  verifyStoreOwnershipMock.mockReset().mockResolvedValue(true);
  queryRawMock.mockReset();
});

describe("SellerController risk paths", () => {
  it("awaits product creation and sends the created product only after the service resolves", async () => {
    let resolveProduct!: (value: unknown) => void;
    const pendingProduct = new Promise((resolve) => {
      resolveProduct = resolve;
    });
    const productService = {
      createorUpdateDraftProduct: vi.fn(() => pendingProduct),
    };
    const currentReply = reply();
    const pending = controller(productService).createProduct(sellerRequest(), currentReply);

    expect(currentReply.sent.body).toBeUndefined();
    resolveProduct({ id: "product-1", name: "Phone" });
    await pending;

    expect(currentReply.sent.statusCode).toBe(201);
    expect(currentReply.sent.body).toEqual({ id: "product-1", name: "Phone" });
    expect(productService.createorUpdateDraftProduct).toHaveBeenCalledWith(
      "store-1",
      { name: "Phone", price: 10 },
      undefined,
    );
  });

  it("rejects product creation when the store is not owned by the authenticated seller", async () => {
    verifyStoreOwnershipMock.mockResolvedValue(false);
    const productService = { createorUpdateDraftProduct: vi.fn() };

    await expect(
      controller(productService).createProduct(sellerRequest(), reply()),
    ).rejects.toBeInstanceOf(ForbiddenError);
    expect(productService.createorUpdateDraftProduct).not.toHaveBeenCalled();
  });

  it("rejects missing seller identity or store headers before ownership lookup", async () => {
    const productService = { createorUpdateDraftProduct: vi.fn() };
    const request = sellerRequest();
    request.headers = {};

    await expect(controller(productService).createProduct(request, reply())).rejects.toBeInstanceOf(
      ForbiddenError,
    );
    expect(verifyStoreOwnershipMock).not.toHaveBeenCalled();
  });
});

describe("InventoryRepository seller listing SQL", () => {
  it("joins the mapped products table and excludes soft-deleted products", async () => {
    const sqls: string[] = [];
    queryRawMock.mockImplementation(async (query: { sql: string }) => {
      sqls.push(query.sql);
      return query.sql.includes("COUNT(*)") ? [{ total: 0n }] : [];
    });
    const repository = new InventoryRepository();

    const result = await repository.getInventory("store-1", { page: 1, limit: 20 });

    expect(result).toEqual({ data: [], total: 0, page: 1, limit: 20, totalPages: 0 });
    expect(sqls).toHaveLength(2);
    for (const sql of sqls) {
      expect(sql).toContain("INNER JOIN products p ON p.id = i.product_id");
      expect(sql).toContain("p.deleted_at IS NULL");
      expect(sql).not.toMatch(/INNER JOIN product\s/);
    }
  });
});
