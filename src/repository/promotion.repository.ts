import { prisma } from "../database/prisma.js";
import { Prisma } from "../generated/prisma/edge.js";
import type { PromotionInput } from "../types/promotion.js";

export class PromotionRepository {
    async findAdminPromotions(filters: { status?: "active" | "scheduled" | "inactive" | "expired"; search?: string }, page: number, limit: number) {
        const search = filters.search?.trim();
        const where = {
            ...(filters.status ? { status: filters.status } : {}),
            ...(search ? { name: { contains: search, mode: "insensitive" as const } } : {}),
        };
        const [data, total] = await prisma.$transaction([
            prisma.promotion.findMany({
                where,
                orderBy: { createdAt: "desc" },
                skip: (page - 1) * limit,
                take: limit,
                include: { products: { select: { productId: true } } },
            }),
            prisma.promotion.count({ where }),
        ]);
        return {
            data: data.map((promotion) => ({
                ...promotion,
                discount: Number(promotion.discount),
                minimumOrderAmount: promotion.minimumOrderAmount === null ? null : Number(promotion.minimumOrderAmount),
                maximumDiscount: promotion.maximumDiscount === null ? null : Number(promotion.maximumDiscount),
            })),
            meta: { page, limit, total, totalPages: total === 0 ? 0 : Math.ceil(total / limit) },
        };
    }

    async findAdminPromotion(id: string) {
        const promotion = await prisma.promotion.findUnique({
            where: { id },
            include: { products: { select: { productId: true } }, usages: true },
        });
        if (!promotion) return null;
        return {
            ...promotion,
            discount: Number(promotion.discount),
            minimumOrderAmount: promotion.minimumOrderAmount === null ? null : Number(promotion.minimumOrderAmount),
            maximumDiscount: promotion.maximumDiscount === null ? null : Number(promotion.maximumDiscount),
        };
    }

    async setAdminPromotionStatus(id: string, status: "active" | "inactive") {
        return prisma.promotion.update({
            where: { id },
            data: { status },
        });
    }

    async getPromotionById(promotionId: string, storeId?: string) {
        return prisma.promotion.findUnique({
            where: { id: promotionId, ...(storeId ? { storeId } : {}) },
        });
    }

    async getPromotionByStoreId(storeId: string) {
        return prisma.promotion.findMany({
            where: { storeId },
            include: {
                    products: {
                        select: {
                            productId: true,
                        },
                    },
                },
        });
    }

    async createPromotion(storeId: string, promotionData: PromotionInput) {
        return prisma.promotion.create({
            data: {
                storeId,
                name: promotionData.name,
                type: promotionData.type,
                discount: promotionData.discount,
                description: promotionData.description? promotionData.description : null,
                code: promotionData.code? promotionData.code : null,
                startDate: new Date(promotionData.startDate),
                endDate: new Date(promotionData.endDate),
                minimumOrderAmount:
                    promotionData.minimumOrderAmount != null
                        ? new Prisma.Decimal(promotionData.minimumOrderAmount)
                        : null,

                    maximumDiscount:
                    promotionData.maximumDiscount != null? new Prisma.Decimal(promotionData.maximumDiscount)
                        : null,
                usageLimit: promotionData.usageLimit,
                isAutomatic: promotionData.isAutomatic ?? false,
                products: {
                    createMany: {
                        data: promotionData.productIds.map((productId) => ({
                            productId,
                        })),
                    },
                },
            },
            include: {
                products: {
                    select: {
                        productId: true,
                    },
                },
            },
        });
    }

    async updatePromotion(storeId: string, promotionId: string, promotionData: PromotionInput) {
        return prisma.promotion.update({
            where: { id: promotionId, storeId },
            data: {
                name: promotionData.name,
                type: promotionData.type,
                discount: promotionData.discount,
                description: promotionData.description ? promotionData.description : null,
                code: promotionData.code ? promotionData.code : null,
                startDate: new Date(promotionData.startDate),
                endDate: new Date(promotionData.endDate),
                minimumOrderAmount:
                    promotionData.minimumOrderAmount != null
                        ? new Prisma.Decimal(promotionData.minimumOrderAmount)
                        : null,

                    maximumDiscount:
                    promotionData.maximumDiscount != null? new Prisma.Decimal(promotionData.maximumDiscount)
                        : null,
                usageLimit: promotionData.usageLimit,
                isAutomatic: promotionData.isAutomatic ?? false,
                products: {
                    deleteMany: {},
                    createMany: {
                        data: promotionData.productIds.map((productId) => ({
                            productId,
                        })),
                    },
                },
            },
            include: {
                products: {
                    select: {
                        productId: true,
                    },
                },
            },
        });
    }

    async deletePromotion(promotionId: string,storeId: string) {
        return prisma.promotion.delete({
            where: { id: promotionId, storeId },
        });
    }
}