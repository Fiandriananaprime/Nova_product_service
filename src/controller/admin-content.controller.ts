import type { FastifyReply, FastifyRequest } from "fastify";
import type { PromotionService } from "../service/promotion.service.js";
import type { ReviewService } from "../service/review.service.js";

type AdminReviewQuery = {
    page?: number;
    limit?: number;
    status?: "published" | "hidden" | "pending" | "rejected";
    search?: string;
};

type AdminPromotionQuery = {
    page?: number;
    limit?: number;
    status?: "active" | "scheduled" | "inactive" | "expired";
    search?: string;
};

export class AdminContentController {
    constructor(
        private readonly reviews: ReviewService,
        private readonly promotions: PromotionService,
    ) {}

    async listReviews(request: FastifyRequest<{ Querystring: AdminReviewQuery }>) {
        return this.reviews.listAdminReviews(
            {
                ...(request.query.status ? { status: request.query.status } : {}),
                ...(request.query.search === undefined ? {} : { search: request.query.search }),
            },
            request.query.page ?? 1,
            request.query.limit ?? 20,
        );
    }

    async getReview(request: FastifyRequest<{ Params: { id: string } }>) {
        return this.reviews.getAdminReview(request.params.id);
    }

    async moderateReview(
        request: FastifyRequest<{ Params: { id: string }; Body: { status: "published" | "hidden" } }>,
        reply: FastifyReply,
    ) {
        return reply.send(await this.reviews.moderateAdminReview(request.params.id, request.body.status));
    }

    async listPromotions(request: FastifyRequest<{ Querystring: AdminPromotionQuery }>) {
        return this.promotions.listAdminPromotions(
            {
                ...(request.query.status ? { status: request.query.status } : {}),
                ...(request.query.search === undefined ? {} : { search: request.query.search }),
            },
            request.query.page ?? 1,
            request.query.limit ?? 20,
        );
    }

    async getPromotion(request: FastifyRequest<{ Params: { id: string } }>) {
        return this.promotions.getAdminPromotion(request.params.id);
    }

    async setPromotionStatus(
        request: FastifyRequest<{ Params: { id: string }; Body: { status: "active" | "inactive" } }>,
        reply: FastifyReply,
    ) {
        return reply.send(await this.promotions.setAdminPromotionStatus(request.params.id, request.body.status));
    }
}
