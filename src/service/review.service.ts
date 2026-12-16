import type { ReviewRepository } from "../repository/review.repository.js";
import { ProductNotFoundError } from "../errorHandler/ProductError.js";
import { AppError } from "../errorHandler/AppError.js";
import { InvalidPaginationError } from "../errorHandler/PaginationError.js";
import type { CreateReviewInput, Review } from "../types/review.js";

type Cursor = {
    date: string;
    id: string;
};

type ReviewRating = 1 | 2 | 3 | 4 | 5;

export class ReviewService {
    constructor(
        private readonly reviewRepository: ReviewRepository
    ){}
    private encodeCursor(cursor: Cursor) {
        return Buffer.from(JSON.stringify(cursor)).toString("base64url");
    }

    private decodeCursor(cursor: string): Cursor {
        try {
            const decoded = JSON.parse(
                Buffer.from(cursor, "base64url").toString("utf8"),
            ) as { date?: unknown; id?: unknown };

            if (
                typeof decoded.date !== "string" ||
                Number.isNaN(new Date(decoded.date).getTime()) ||
                typeof decoded.id !== "string" ||
                decoded.id.length === 0
            ) {
                throw new Error("Invalid cursor payload");
            }

            return { date: decoded.date, id: decoded.id };
        } catch {
            throw new InvalidPaginationError("Invalid reviews cursor");
        }
    }

    async createProductReview(
        productId: string,
        customerId: string | null,
        input: CreateReviewInput,
    ) {
        if (!customerId) {
            throw new AppError("UNAUTHORIZED", 401, "Authentication required");
        }

        const comment = input.comment.trim();
        if (!comment) {
            throw new AppError("VALIDATION_ERROR", 400, "Review comment cannot be empty");
        }

        if (!Number.isInteger(input.rating) || input.rating < 1 || input.rating > 5) {
            throw new AppError("VALIDATION_ERROR", 400, "Rating must be an integer between 1 and 5");
        }

        const result = await this.reviewRepository.createProductReview(
            productId,
            customerId,
            input.rating,
            comment,
        );

        if (!result) throw new ProductNotFoundError();
        if (!result.eligible) {
            throw new AppError(
                "REVIEW_NOT_ELIGIBLE",
                403,
                "A delivered purchase is required to review this product",
            );
        }

        return result.review;
    }

    async createReviewEligibility(input: {
        userId: string;
        orderId: string;
        orderItemId: string;
        productId: string;
    }) {
        return this.reviewRepository.createReviewEligibility(input);
    }

    async getProductReviews(
        productId: string,
        limit = 10,
        cursor?: string,
        rating?: ReviewRating,
    ) {
        if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
            throw new InvalidPaginationError("limit must be an integer between 1 and 100");
        }

        const decoded = cursor
            ? this.decodeCursor(cursor)
            : undefined;

        const result = await this.reviewRepository.findReviews(
            productId,
            limit,
            decoded && {
                date: new Date(decoded.date),
                id: decoded.id,
            },
            rating,
        );

        const last = result.data.at(-1);

        return {
            data: result.data,
            meta: {
                nextCursor:
                    result.hasMore && last
                        ? this.encodeCursor({
                              date: last.date.toISOString(),
                              id: last.id,
                          })
                        : null,
                hasMore: result.hasMore,
            },
            counts: result.counts,
        };
    }

    async findReviewsByStoreId(
        storeId: string,
        limit: number,
        cursor?: string,
        rating?: ReviewRating
    ){
        if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
            throw new InvalidPaginationError("limit must be an integer between 1 and 100");
        }

        const decoded = cursor
            ? this.decodeCursor(cursor)
            : undefined;

        const result = await this.reviewRepository.findStoreReviews(
            storeId,
            limit,
            decoded && {
                date: new Date(decoded.date),
                id: decoded.id,
            },
            rating,
        );

        const last = result.data.at(-1);

        return {
            data: result.data,
            meta: {
                nextCursor:
                    result.hasMore && last
                        ? this.encodeCursor({
                              date: last.date.toISOString(),
                              id: last.id,
                          })
                        : null,
                hasMore: result.hasMore,
            },
            counts: result.counts,
        };
        
    }

    async findSellerReviews(storeId: string, limit = 20, cursor?: string) {
        if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
            throw new InvalidPaginationError("limit must be an integer between 1 and 100");
        }

        const decoded = cursor ? this.decodeCursor(cursor) : undefined;
        const result = await this.reviewRepository.findSellerReviews(
            storeId,
            limit,
            decoded && { date: new Date(decoded.date), id: decoded.id },
        );
        const last = result.data.at(-1);
        return {
            data: result.data,
            meta: {
                nextCursor: result.hasMore && last
                    ? this.encodeCursor({ date: last.date.toISOString(), id: last.id })
                    : null,
                hasMore: result.hasMore,
            },
            counts: result.counts,
        };
    }

    async replyToReview(storeId: string, productId: string, reviewId: string, response: string): Promise<Review> {
        const productReview = await this.reviewRepository.replyToReview(storeId, productId, reviewId, response);
        if (!productReview) {
            throw new ProductNotFoundError();
        }
        return {
            id: productReview.id,
            productId: productReview.productId,
            customerId: productReview.customerId,
            storeId: productReview.storeId,
            rating: productReview.rating,
            comment: productReview.comment,
            reply: productReview.reply,
            verifiedPurchase: productReview.verifiedPurchase,
            status: productReview.status,
            date: productReview.date.toISOString(),
            customerName: productReview.customerName,
            productName: productReview.productName,
            replied: productReview.replied,
            replyDate: productReview.replyDate ? productReview.replyDate.toISOString() : null,
            helpfulCount: productReview.helpfulCount,
        };
    }

    async replyToSellerReview(storeId: string, reviewId: string, response: string): Promise<Review> {
        const normalizedResponse = response.trim();
        if (!normalizedResponse) {
            throw new AppError("VALIDATION_ERROR", 400, "Review response cannot be empty");
        }
        const review = await this.reviewRepository.replyToSellerReview(
            storeId,
            reviewId,
            normalizedResponse,
        );
        if (!review) throw new ProductNotFoundError();
        return {
            id: review.id,
            productId: review.productId,
            customerId: review.customerId,
            storeId: review.storeId,
            rating: review.rating,
            comment: review.comment,
            reply: review.reply,
            verifiedPurchase: review.verifiedPurchase,
            status: review.status,
            date: review.date.toISOString(),
            customerName: review.customerName,
            productName: review.productName,
            replied: review.replied,
            replyDate: review.replyDate ? review.replyDate.toISOString() : null,
            helpfulCount: review.helpfulCount,
        };
    }

    async listAdminReviews(
        filters: { status?: "published" | "hidden" | "pending" | "rejected"; search?: string },
        page: number,
        limit: number,
    ) {
        this.validateAdminPage(page, limit);
        return this.reviewRepository.findAdminReviews(filters, page, limit);
    }

    async getAdminReview(id: string) {
        const review = await this.reviewRepository.findAdminReview(id);
        if (!review) throw new AppError("REVIEW_NOT_FOUND", 404, "Review not found");
        return review;
    }

    async moderateAdminReview(id: string, status: "published" | "hidden") {
        if (!await this.reviewRepository.findAdminReview(id)) {
            throw new AppError("REVIEW_NOT_FOUND", 404, "Review not found");
        }
        return this.reviewRepository.setAdminReviewStatus(id, status);
    }

    private validateAdminPage(page: number, limit: number) {
        if (!Number.isInteger(page) || page < 1 || !Number.isInteger(limit) || limit < 1 || limit > 100) {
            throw new InvalidPaginationError("page must be positive and limit must be between 1 and 100");
        }
    }

}