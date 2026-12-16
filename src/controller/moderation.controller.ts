import type { FastifyReply, FastifyRequest } from "fastify";
import type { InventoryStatus } from "../types/inventory.js";
import type { ProductModerationStatus } from "../types/product.js";
import { AppError } from "../errorHandler/AppError.js";
import type { ModerationService } from "../service/moderation.service.js";

type ProductQuery = {
    page?: number;
    limit?: number;
    status?: ProductModerationStatus;
    search?: string;
};

type InventoryQuery = {
    page?: number;
    limit?: number;
    status?: InventoryStatus;
    search?: string;
};

type AuditQuery = {
    page?: number;
    limit?: number;
    productId?: string;
    moderatorId?: string;
};

export class ModerationController {
    constructor(private readonly service: ModerationService) {}

    async listAdminProducts(request: FastifyRequest<{ Querystring: ProductQuery }>) {
        return this.service.listProducts(request.query);
    }

    async listModeratorProducts(request: FastifyRequest<{ Querystring: ProductQuery }>) {
        return this.service.listProducts(request.query, "pending");
    }

    async getProduct(request: FastifyRequest<{ Params: { id: string } }>) {
        return this.service.getProduct(request.params.id);
    }

    async decideModeratorProduct(
        request: FastifyRequest<{ Params: { id: string }; Body: { status: "approved" | "rejected"; reason?: string } }>,
        reply: FastifyReply,
    ) {
        return this.decide(request, reply, false);
    }

    async decideAdminProduct(
        request: FastifyRequest<{ Params: { id: string }; Body: { status: "approved" | "rejected"; reason?: string } }>,
        reply: FastifyReply,
    ) {
        return this.decide(request, reply, true);
    }

    async listInventory(request: FastifyRequest<{ Querystring: InventoryQuery }>) {
        return this.service.listInventory(request.query);
    }

    async getInventory(request: FastifyRequest<{ Params: { productId: string } }>) {
        return this.service.getInventory(request.params.productId);
    }

    async recordInventory(
        request: FastifyRequest<{
            Params: { productId: string };
            Body: { countedStock: number; reason?: string; notes?: string };
        }>,
        reply: FastifyReply,
    ) {
        const moderatorId = this.requireActor(request);
        return reply.code(201).send(await this.service.recordInventoryAudit(
            request.params.productId,
            moderatorId,
            request.body,
        ));
    }

    async listAudits(request: FastifyRequest<{ Querystring: AuditQuery }>) {
        return this.service.listAudits(request.query);
    }

    private async decide(
        request: FastifyRequest<{ Params: { id: string }; Body: { status: "approved" | "rejected"; reason?: string } }>,
        reply: FastifyReply,
        isAdminOverride: boolean,
    ) {
        return reply.send(await this.service.decideProduct(
            request.params.id,
            this.requireActor(request),
            request.body.status,
            request.body.reason,
            isAdminOverride,
        ));
    }

    private requireActor(request: FastifyRequest): string {
        const actorId = request.headers["x-user-id"];
        if (typeof actorId !== "string" || !actorId) {
            throw new AppError("UNAUTHORIZED", 401, "Authentication is required");
        }
        return actorId;
    }
}
