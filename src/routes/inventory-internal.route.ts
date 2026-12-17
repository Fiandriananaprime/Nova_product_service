import type { FastifyInstance } from "fastify";
import type { InventoryRepository } from "../repository/Inventory.repository.js";

const orderParamsSchema = {
  type: "object",
  required: ["orderId"],
  additionalProperties: false,
  properties: { orderId: { type: "string", format: "uuid" } },
} as const;

const reserveBodySchema = {
  type: "object",
  required: ["items"],
  additionalProperties: false,
  properties: {
    items: {
      type: "array",
      minItems: 1,
      maxItems: 200,
      items: {
        type: "object",
        required: ["productId", "qty"],
        additionalProperties: false,
        properties: {
          productId: { type: "string", format: "uuid" },
          qty: { type: "integer", minimum: 1, maximum: 100000 },
        },
      },
    },
  },
} as const;

export const inventoryInternalRoutes = (
  app: FastifyInstance,
  inventoryRepository: InventoryRepository,
) => {
  app.post<{
    Params: { orderId: string };
    Body: { items: Array<{ productId: string; qty: number }> };
  }>(
    "/internal/orders/:orderId/inventory/reserve",
    { schema: { params: orderParamsSchema, body: reserveBodySchema } },
    async (request, reply) => {
      await inventoryRepository.reserveForOrder(request.params.orderId, request.body.items);
      return reply.code(204).send();
    },
  );

  app.post<{ Params: { orderId: string } }>(
    "/internal/orders/:orderId/inventory/release",
    { schema: { params: orderParamsSchema } },
    async (request, reply) => {
      await inventoryRepository.releaseForOrder(request.params.orderId);
      return reply.code(204).send();
    },
  );

  app.post<{ Params: { orderId: string } }>(
    "/internal/orders/:orderId/inventory/confirm",
    { schema: { params: orderParamsSchema } },
    async (request, reply) => {
      await inventoryRepository.confirmForOrder(request.params.orderId);
      return reply.code(204).send();
    },
  );
};
