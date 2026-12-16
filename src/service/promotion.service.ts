import { PromotionError } from "../errorHandler/PromotionError.js";
import type { PromotionRepository } from "../repository/promotion.repository.js";
import type { Promotion, PromotionInput } from "../types/promotion.js";
import { AppError } from "../errorHandler/AppError.js";

export class PromotionService {
    private readonly promotionRepository: PromotionRepository;

    constructor(promotionRepository: PromotionRepository) {
        this.promotionRepository = promotionRepository;
    }

    async getPromotionById(promotionId: string) {
        return this.promotionRepository.getPromotionById(promotionId);
    }

    async getPromotionByStoreId(storeId: string) {
        return this.promotionRepository.getPromotionByStoreId(storeId);
    }

    async createPromotion(storeId: string, promotionData: PromotionInput): Promise<Promotion> {
        const status = new Date(promotionData.startDate) > new Date() ? "scheduled" : "active";
        const promotion = await this.promotionRepository.createPromotion(storeId, promotionData);
        return { 
            ...promotion,
            productIds: promotion.products.map((p) => p.productId), 
            status,
            minimumOrderAmount: promotion.minimumOrderAmount ? Number(promotion.minimumOrderAmount) : null,
            maximumDiscount: promotion.maximumDiscount ? Number(promotion.maximumDiscount) : null,
            discount: Number(promotion.discount),
            startDate: promotion.startDate.toISOString(),
            endDate: promotion.endDate.toISOString(),
        };
    }

    async updatePromotion(storeId: string, promotionId: string, promotionData: PromotionInput): Promise<Promotion> {
        const promotion = await this.promotionRepository.getPromotionById(promotionId, storeId);
        if(!promotion) throw new PromotionError(`Promotion  not found`, 404);
        if(new Date() > promotion.startDate) throw new PromotionError(`Cannot update promotion that has already started`, 403);
        const status = new Date(promotionData.startDate) > new Date() ? "scheduled" : "active";
        const updatedPromotion = await this.promotionRepository.updatePromotion(storeId, promotionId, promotionData);
        return { 
            ...updatedPromotion,
            productIds: updatedPromotion.products.map((p) => p.productId), 
            status,
            minimumOrderAmount: updatedPromotion.minimumOrderAmount ? Number(updatedPromotion.minimumOrderAmount) : null,
            maximumDiscount: updatedPromotion.maximumDiscount ? Number(updatedPromotion.maximumDiscount) : null,
            discount: Number(updatedPromotion.discount),
            startDate: updatedPromotion.startDate.toISOString(),
            endDate: updatedPromotion.endDate.toISOString(),
        };
    }

    async deletePromotion(storeId: string, promotionId: string): Promise<void> {
        const promotion = await this.promotionRepository.getPromotionById(promotionId, storeId);
        if(!promotion) throw new PromotionError(`Promotion  not found`, 404);
        if(new Date() > promotion.startDate) throw new PromotionError(`Cannot delete promotion that has already started`, 403);
        await this.promotionRepository.deletePromotion(promotionId, storeId);
    }

    async listAdminPromotions(
        filters: { status?: "active" | "scheduled" | "inactive" | "expired"; search?: string },
        page: number,
        limit: number,
    ) {
        this.validateAdminPage(page, limit);
        return this.promotionRepository.findAdminPromotions(filters, page, limit);
    }

    async getAdminPromotion(id: string) {
        const promotion = await this.promotionRepository.findAdminPromotion(id);
        if (!promotion) throw new PromotionError("Promotion not found", 404);
        return promotion;
    }

    async setAdminPromotionStatus(id: string, status: "active" | "inactive") {
        const promotion = await this.promotionRepository.getPromotionById(id);
        if (!promotion) throw new PromotionError("Promotion not found", 404);
        if (status === "active") {
            const today = new Date().toISOString().slice(0, 10);
            if (promotion.startDate.toISOString().slice(0, 10) > today || promotion.endDate.toISOString().slice(0, 10) < today) {
                throw new AppError("PROMOTION_OUTSIDE_ACTIVE_DATES", 409, "Promotion can only be activated during its scheduled dates");
            }
        }
        return this.promotionRepository.setAdminPromotionStatus(id, status);
    }

    private validateAdminPage(page: number, limit: number) {
        if (!Number.isInteger(page) || page < 1 || !Number.isInteger(limit) || limit < 1 || limit > 100) {
            throw new AppError("VALIDATION_ERROR", 400, "page must be positive and limit must be between 1 and 100");
        }
    }
}