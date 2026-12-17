import Fastify from "fastify";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { txMock, prismaMock } = vi.hoisted(() => {
  const txMock = {
    $queryRaw: vi.fn(),
    $executeRaw: vi.fn(),
  };
  const prismaMock = {
    $transaction: vi.fn(async (callback: any) => callback(txMock)),
  };
  return { txMock, prismaMock };
});

vi.mock("../src/database/prisma.js", () => ({ prisma: prismaMock }));

import { InventoryRepository } from "../src/repository/Inventory.repository.js";
import { inventoryInternalRoutes } from "../src/routes/inventory-internal.route.js";
import { internalServiceAuth } from "../src/middleware/internalServiceAuth.js";

const orderId = "11111111-1111-4111-8111-111111111111";
const productId = "22222222-2222-4222-8222-222222222222";

beforeEach(() => {
  txMock.$queryRaw.mockReset();
  txMock.$executeRaw.mockReset().mockResolvedValue(1);
  prismaMock.$transaction.mockReset().mockImplementation(async (callback: any) => callback(txMock));
});

describe("InventoryRepository order reservations", () => {
  it("locks inventory, checks available stock, reserves and records a movement", async () => {
    txMock.$queryRaw
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ stock: 5, reserved: 1 }]);
    const repository = new InventoryRepository();

    await repository.reserveForOrder(orderId, [{ productId, qty: 3 }]);

    expect(txMock.$executeRaw).toHaveBeenCalledTimes(2);
    expect(prismaMock.$transaction).toHaveBeenCalledOnce();
  });

  it("rejects overselling when stock minus reserved is lower than requested", async () => {
    txMock.$queryRaw
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ stock: 4, reserved: 2 }]);
    const repository = new InventoryRepository();

    await expect(repository.reserveForOrder(orderId, [{ productId, qty: 3 }]))
      .rejects.toMatchObject({ code: "INSUFFICIENT_STOCK", statusCode: 409 });
    expect(txMock.$executeRaw).not.toHaveBeenCalled();
  });

  it("treats an identical retry as idempotent and rejects a different quantity", async () => {
    const repository = new InventoryRepository();
    txMock.$queryRaw.mockResolvedValueOnce([{ type: "reservation", delta: -3 }]);
    await repository.reserveForOrder(orderId, [{ productId, qty: 3 }]);
    expect(txMock.$executeRaw).not.toHaveBeenCalled();

    txMock.$queryRaw.mockResolvedValueOnce([{ type: "reservation", delta: -2 }]);
    await expect(repository.reserveForOrder(orderId, [{ productId, qty: 3 }]))
      .rejects.toMatchObject({ code: "INVENTORY_RESERVATION_CONFLICT" });
  });

  it("allows reserving again after a previous reservation was released", async () => {
    txMock.$queryRaw
      .mockResolvedValueOnce([
        { type: "reservation", delta: -2 },
        { type: "release", delta: 2 },
      ])
      .mockResolvedValueOnce([{ stock: 5, reserved: 0 }]);
    const repository = new InventoryRepository();

    await repository.reserveForOrder(orderId, [{ productId, qty: 2 }]);
    expect(txMock.$executeRaw).toHaveBeenCalledTimes(2);
  });

  it("releases a reservation once and skips already released or sold orders", async () => {
    const repository = new InventoryRepository();
    txMock.$queryRaw
      .mockResolvedValueOnce([{ product_id: productId, type: "reservation", delta: -3 }])
      .mockResolvedValueOnce([{ stock: 5, reserved: 3 }]);
    await repository.releaseForOrder(orderId);
    expect(txMock.$executeRaw).toHaveBeenCalledTimes(2);

    txMock.$executeRaw.mockClear();
    txMock.$queryRaw.mockResolvedValueOnce([
      { product_id: productId, type: "reservation", delta: -3 },
      { product_id: productId, type: "release", delta: 3 },
    ]);
    await repository.releaseForOrder(orderId);
    expect(txMock.$executeRaw).not.toHaveBeenCalled();

    txMock.$queryRaw.mockResolvedValueOnce([
      { product_id: productId, type: "reservation", delta: -3 },
      { product_id: productId, type: "sale", delta: -3 },
    ]);
    await repository.releaseForOrder(orderId);
    expect(txMock.$executeRaw).not.toHaveBeenCalled();
  });

  it("confirms a reservation by decrementing both stock and reserved and recording a sale", async () => {
    const repository = new InventoryRepository();
    txMock.$queryRaw
      .mockResolvedValueOnce([{ product_id: productId, type: "reservation", delta: -3 }])
      .mockResolvedValueOnce([{ stock: 5, reserved: 3 }]);

    await repository.confirmForOrder(orderId);

    expect(txMock.$executeRaw).toHaveBeenCalledTimes(2);

    txMock.$executeRaw.mockClear();
    txMock.$queryRaw
      .mockResolvedValueOnce([{ product_id: productId, type: "reservation", delta: -3 }])
      .mockResolvedValueOnce([{ stock: 5, reserved: 2 }]);
    await expect(repository.confirmForOrder(orderId))
      .rejects.toMatchObject({ code: "INVENTORY_RESERVATION_CONFLICT" });
    expect(txMock.$executeRaw).not.toHaveBeenCalled();
  });

  it("validates order ids and item quantities before opening a transaction", async () => {
    const repository = new InventoryRepository();
    await expect(repository.reserveForOrder("bad", [{ productId, qty: 1 }]))
      .rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    await expect(repository.reserveForOrder(orderId, []))
      .rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    await expect(repository.reserveForOrder(orderId, [{ productId, qty: 0 }]))
      .rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    expect(prismaMock.$transaction).not.toHaveBeenCalled();
  });
});

describe("Internal inventory HTTP routes", () => {
  async function buildApp() {
    process.env["INTERNAL_SERVICE_TOKEN"] = "test-internal-service-token-with-more-than-32-bytes";
    const app = Fastify();
    app.addHook("onRequest", internalServiceAuth);
    app.setErrorHandler((error: any, _request, reply) => {
      if (error.validation) return reply.code(400).send({ error: { code: "VALIDATION_ERROR" } });
      return reply.code(error.statusCode ?? 500).send({ error: { code: error.code ?? "ERROR" } });
    });
    const repository = {
      reserveForOrder: vi.fn(async () => undefined),
      releaseForOrder: vi.fn(async () => undefined),
      confirmForOrder: vi.fn(async () => undefined),
    };
    inventoryInternalRoutes(app, repository as any);
    await app.ready();
    return { app, repository };
  }

  it("requires the internal token and routes reserve, release, and confirm calls", async () => {
    const { app, repository } = await buildApp();
    const headers = { "x-internal-service-token": process.env["INTERNAL_SERVICE_TOKEN"]! };

    const unauthorized = await app.inject({
      method: "POST",
      url: `/internal/orders/${orderId}/inventory/reserve`,
      payload: { items: [{ productId, qty: 2 }] },
    });
    expect(unauthorized.statusCode).toBe(401);

    const reserved = await app.inject({
      method: "POST",
      url: `/internal/orders/${orderId}/inventory/reserve`,
      headers,
      payload: { items: [{ productId, qty: 2 }] },
    });
    expect(reserved.statusCode).toBe(204);
    expect(repository.reserveForOrder).toHaveBeenCalledWith(orderId, [{ productId, qty: 2 }]);

    const released = await app.inject({
      method: "POST", url: `/internal/orders/${orderId}/inventory/release`, headers,
    });
    expect(released.statusCode).toBe(204);
    expect(repository.releaseForOrder).toHaveBeenCalledWith(orderId);

    const confirmed = await app.inject({
      method: "POST", url: `/internal/orders/${orderId}/inventory/confirm`, headers,
    });
    expect(confirmed.statusCode).toBe(204);
    expect(repository.confirmForOrder).toHaveBeenCalledWith(orderId);
    await app.close();
  });

  it("rejects invalid reservation payloads", async () => {
    const { app, repository } = await buildApp();
    const headers = { "x-internal-service-token": process.env["INTERNAL_SERVICE_TOKEN"]! };
    const response = await app.inject({
      method: "POST",
      url: `/internal/orders/${orderId}/inventory/reserve`,
      headers,
      payload: { items: [{ productId: "bad", qty: 0 }] },
    });
    expect(response.statusCode).toBe(400);
    expect(repository.reserveForOrder).not.toHaveBeenCalled();
    await app.close();
  });
});
