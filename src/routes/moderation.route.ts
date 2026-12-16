import type { FastifyInstance } from "fastify";
import type { ModerationController } from "../controller/moderation.controller.js";
import { requireAdminRole, requireModeratorRole } from "../middleware/adminRole.js";
import {
    auditListSchema,
    inventoryAuditSchema,
    inventoryIdSchema,
    inventoryListSchema,
    moderationIdSchema,
    moderationListSchema,
    productDecisionSchema,
} from "../schema/moderation.schema.js";

export const ModerationRoutes = (app: FastifyInstance, controller: ModerationController, option: { prefix: string }) => {
    app.register((route) => {
        route.addHook("preHandler", requireAdminRole);
        route.get("/admin/products", { schema: moderationListSchema }, controller.listAdminProducts.bind(controller));
        route.get<{ Params: { id: string } }>("/admin/products/:id", {
            schema: moderationIdSchema,
        }, controller.getProduct.bind(controller));
        route.patch<{ Params: { id: string }; Body: { status: "approved" | "rejected"; reason?: string } }>(
            "/admin/products/:id",
            { schema: { ...moderationIdSchema, ...productDecisionSchema } },
            controller.decideAdminProduct.bind(controller),
        );
    }, option);

    app.register((route) => {
        route.addHook("preHandler", requireModeratorRole);
        route.get("/moderator/products", { schema: moderationListSchema }, controller.listModeratorProducts.bind(controller));
        route.get<{ Params: { id: string } }>("/moderator/products/:id", {
            schema: moderationIdSchema,
        }, controller.getProduct.bind(controller));
        route.patch<{ Params: { id: string }; Body: { status: "approved" | "rejected"; reason?: string } }>(
            "/moderator/products/:id",
            { schema: { ...moderationIdSchema, ...productDecisionSchema } },
            controller.decideModeratorProduct.bind(controller),
        );
        route.get("/moderator/inventory", { schema: inventoryListSchema }, controller.listInventory.bind(controller));
        route.get("/moderator/inventory/audits", { schema: auditListSchema }, controller.listAudits.bind(controller));
        route.get<{ Params: { productId: string } }>("/moderator/inventory/:productId", {
            schema: inventoryIdSchema,
        }, controller.getInventory.bind(controller));
        route.post<{
            Params: { productId: string };
            Body: { countedStock: number; reason?: string; notes?: string };
        }>("/moderator/inventory/:productId", {
            schema: { ...inventoryIdSchema, ...inventoryAuditSchema },
        }, controller.recordInventory.bind(controller));
    }, option);
};
