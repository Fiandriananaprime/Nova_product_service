import type { FastifyInstance } from "fastify";
import type { AdminContentController } from "../controller/admin-content.controller.js";
import { requireAdminRole } from "../middleware/adminRole.js";
import {
    adminContentIdSchema,
    adminPromotionListSchema,
    adminPromotionStatusSchema,
    adminReviewListSchema,
    adminReviewStatusSchema,
} from "../schema/admin-content.schema.js";

export const AdminContentRoutes = (
    app: FastifyInstance,
    controller: AdminContentController,
    option: { prefix: string },
) => {
    app.register((route) => {
        route.addHook("preHandler", requireAdminRole);
        route.get("/admin/promotions", { schema: adminPromotionListSchema }, controller.listPromotions.bind(controller));
        route.get<{ Params: { id: string } }>("/admin/promotions/:id", {
            schema: adminContentIdSchema,
        }, controller.getPromotion.bind(controller));
        route.patch<{ Params: { id: string }; Body: { status: "active" | "inactive" } }>(
            "/admin/promotions/:id",
            { schema: { ...adminContentIdSchema, ...adminPromotionStatusSchema } },
            controller.setPromotionStatus.bind(controller),
        );
        route.get("/admin/reviews", { schema: adminReviewListSchema }, controller.listReviews.bind(controller));
        route.patch<{ Params: { id: string }; Body: { status: "published" | "hidden" } }>(
            "/admin/reviews/:id",
            { schema: { ...adminContentIdSchema, ...adminReviewStatusSchema } },
            controller.moderateReview.bind(controller),
        );
    }, option);
};
