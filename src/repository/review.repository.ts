import { prisma } from "../database/prisma.js";
import type { Prisma } from "../generated/prisma/index.js";
export class ReviewRepository {
    async findAdminReviews(
        filters: { status?: "published" | "hidden" | "pending" | "rejected"; search?: string },
        page: number,
        limit: number,
    ) {
        const search = filters.search?.trim();
        const where: Prisma.ReviewWhereInput = {
            ...(filters.status ? { status: filters.status } : {}),
            ...(search ? {
                OR: [
                    { comment: { contains: search, mode: "insensitive" } },
                    { productName: { contains: search, mode: "insensitive" } },
                    { customerName: { contains: search, mode: "insensitive" } },
                ],
            } : {}),
        };
        const [data, total] = await prisma.$transaction([
            prisma.review.findMany({
                where,
                orderBy: { date: "desc" },
                skip: (page - 1) * limit,
                take: limit,
            }),
            prisma.review.count({ where }),
        ]);
        return {
            data,
            meta: { page, limit, total, totalPages: total === 0 ? 0 : Math.ceil(total / limit) },
        };
    }

    async findAdminReview(id: string) {
        return prisma.review.findUnique({ where: { id } });
    }

    async setAdminReviewStatus(id: string, status: "published" | "hidden") {
        return prisma.review.update({ where: { id }, data: { status } });
    }

    async createReviewEligibility(input: {
        userId: string;
        orderId: string;
        orderItemId: string;
        productId: string;
    }) {
        const eligibility = await prisma.reviewEligibility.upsert({
            where: { orderItemId: input.orderItemId },
            create: input,
            update: {},
        });

        if (
            eligibility.userId !== input.userId ||
            eligibility.orderId !== input.orderId ||
            eligibility.productId !== input.productId
        ) {
            throw new Error("Conflicting order.delivered event for order item");
        }

        return eligibility;
    }

    async createProductReview(
        productId: string,
        customerId: string,
        rating: number,
        comment: string,
    ) {
        return prisma.$transaction(async (transaction) => {
            const product = await transaction.product.findFirst({
                where: {
                    id: productId,
                    status: "active",
                    deletedAt: null,
                },
                select: {
                    id: true,
                    name: true,
                    storeId: true,
                    images: {
                        where: { isDefault: true },
                        select: { path: true },
                        take: 1,
                    },
                },
            });

            if (!product) return null;

            const eligibility = await transaction.reviewEligibility.findFirst({
                where: {
                    userId: customerId,
                    productId,
                    status: "AVAILABLE",
                },
                orderBy: { createdAt: "asc" },
            });

            if (!eligibility) return { eligible: false as const };

            const claimed = await transaction.reviewEligibility.updateMany({
                where: {
                    id: eligibility.id,
                    status: "AVAILABLE",
                },
                data: {
                    status: "USED",
                    usedAt: new Date(),
                },
            });

            if (claimed.count !== 1) {
                return { eligible: false as const };
            }

            const review = await transaction.review.create({
                data: {
                    productId: product.id,
                    productName: product.name,
                    storeId: product.storeId,
                    customerId,
                    customerName: "Customer",
                    rating,
                    comment,
                    productImage: product.images[0]?.path ?? null,
                    verifiedPurchase: true,
                    status: "pending",
                },
            });

            await transaction.reviewEligibility.update({
                where: { id: eligibility.id },
                data: { reviewId: review.id },
            });

            return { eligible: true as const, review };
        });
    }

    async findReviews(
        productId: string,
        limit: number,
        cursor?: { date: Date; id: string },
        rating?: number,
    ) {
        const where = {
            productId,
            status: "published" as const,
            ...(rating !== undefined ? { rating } : {}),
        };

        const [reviews, ratingGroups] = await Promise.all([
            prisma.review.findMany({
                where,
                take: limit + 1,
                ...(cursor && {
                    cursor: {
                        date_id: {
                            date: cursor.date,
                            id: cursor.id,
                        },
                    },
                    skip: 1,
                }),
                orderBy: [
                    { date: "desc" },
                    { id: "desc" },
                ],
            }),

            prisma.review.groupBy({
                by: ["rating"],
                where: {
                    productId,
                    status: "published",
                },
                _count: {
                    _all: true,
                },
            }),
        ]);

        const hasMore = reviews.length > limit;

        if (hasMore) reviews.pop();

        const counts = {
            "1": 0,
            "2": 0,
            "3": 0,
            "4": 0,
            "5": 0,
        };

        for (const group of ratingGroups) {
            counts[String(group.rating) as keyof typeof counts] =
                group._count._all;
        }

        return {
            data: reviews,
            hasMore,
            counts,
        };
    }

    async findStoreReviews(
        storeId: string,
        limit: number,
        cursor?: { date: Date; id: string },
        rating?: number,
    ) {
        const where = {
            storeId,
            status: "published" as const,
            ...(rating !== undefined ? { rating } : {}),
        };

        const [reviews, ratingGroups] = await Promise.all([
            prisma.review.findMany({
                where,
                take: limit + 1,
                ...(cursor && {
                    cursor: {
                        date_id: {
                            date: cursor.date,
                            id: cursor.id,
                        },
                    },
                    skip: 1,
                }),
                orderBy: [
                    { date: "desc" },
                    { id: "desc" },
                ],
            }),

            prisma.review.groupBy({
                by: ["rating"],
                where: {
                    storeId,
                    status: "published",
                },
                _count: {
                    _all: true,
                },
            }),
        ]);

        const hasMore = reviews.length > limit;

        if (hasMore) reviews.pop();

        const counts = {
            "1": 0,
            "2": 0,
            "3": 0,
            "4": 0,
            "5": 0,
        };

        for (const group of ratingGroups) {
            counts[String(group.rating) as keyof typeof counts] =
                group._count._all;
        }

        return {
            data: reviews,
            hasMore,
            counts,
        };
    }

    async findSellerReviews(
        storeId: string,
        limit: number,
        cursor?: { date: Date; id: string },
    ) {
        const where = { storeId };
        const [reviews, statusGroups] = await Promise.all([
            prisma.review.findMany({
                where,
                take: limit + 1,
                ...(cursor && {
                    cursor: { date_id: { date: cursor.date, id: cursor.id } },
                    skip: 1,
                }),
                orderBy: [{ date: "desc" }, { id: "desc" }],
            }),
            prisma.review.groupBy({
                by: ["status"],
                where,
                _count: { _all: true },
            }),
        ]);
        const hasMore = reviews.length > limit;
        if (hasMore) reviews.pop();

        return {
            data: reviews,
            hasMore,
            counts: statusGroups.reduce<Record<string, number>>((counts, group) => {
                counts[group.status] = group._count._all;
                return counts;
            }, {}),
        };
    }

    async replyToReview(storeId: string, productId: string, reviewId: string, response: string) {
        const review = await prisma.review.findFirst({
            where: {
                id: reviewId,
                productId,
                storeId,
            },
        });
        if (!review) {
            return null;
        }
        return await prisma.review.update({
            where: {
                id: reviewId,
            },
            data: {
                reply: response,
                replied: true,
                replyDate: new Date(),
            },
        });
    }

    async replyToSellerReview(storeId: string, reviewId: string, response: string) {
        const review = await prisma.review.findFirst({
            where: { id: reviewId, storeId },
        });
        if (!review) return null;
        return prisma.review.update({
            where: { id: reviewId },
            data: { reply: response, replied: true, replyDate: new Date() },
        });
    }
    
}