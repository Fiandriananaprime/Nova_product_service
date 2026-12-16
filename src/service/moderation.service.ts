import type { InventoryRepository } from "../repository/Inventory.repository.js";
import type { ProductRepository } from "../repository/product.repository.js";
import { AppError } from "../errorHandler/AppError.js";
import type { InventoryStatus } from "../types/inventory.js";
import type { ProductModerationStatus } from "../types/product.js";

type ProductListQuery = {
    page?: number;
    limit?: number;
    status?: ProductModerationStatus;
    search?: string;
};

type InventoryListQuery = {
    page?: number;
    limit?: number;
    status?: InventoryStatus;
    search?: string;
};

export class ModerationService {
    constructor(
        private readonly products: ProductRepository,
        private readonly inventory: InventoryRepository,
    ) {}

    async listProducts(query: ProductListQuery, defaultStatus?: ProductModerationStatus) {
        const page = query.page ?? 1;
        const limit = query.limit ?? 20;
        this.validatePagination(page, limit);
        const status = query.status ?? defaultStatus;
        return this.products.findModerationProducts(
            {
                ...(status ? { status } : {}),
                ...(query.search === undefined ? {} : { search: query.search }),
            },
            page,
            limit,
        );
    }

    async getProduct(productId: string) {
        const product = await this.products.findModerationProduct(productId);
        if (!product) throw new AppError("PRODUCT_NOT_FOUND", 404, "Product not found");
        return product;
    }

    async decideProduct(
        productId: string,
        actorId: string,
        action: "approved" | "rejected",
        reason?: string,
        isAdminOverride = false,
    ) {
        const normalizedReason = reason?.trim();
        if (action === "rejected" && !normalizedReason) {
            throw new AppError("VALIDATION_ERROR", 400, "A rejection reason is required");
        }
        const product = await this.products.decideModeration(
            productId,
            actorId,
            action,
            normalizedReason,
            isAdminOverride,
        );
        if (!product) throw new AppError("PRODUCT_NOT_FOUND", 404, "Product not found");
        return product;
    }

    async listInventory(query: InventoryListQuery) {
        const page = query.page ?? 1;
        const limit = query.limit ?? 20;
        this.validatePagination(page, limit);
        return this.inventory.getPlatformInventory({ ...query, page, limit });
    }

    async getInventory(productId: string) {
        const inventory = await this.inventory.getPlatformInventoryDetails(productId);
        if (!inventory) throw new AppError("INVENTORY_NOT_FOUND", 404, "Inventory not found");
        return inventory;
    }

    async recordInventoryAudit(
        productId: string,
        moderatorId: string,
        input: { countedStock: number; reason?: string; notes?: string },
    ) {
        const result = await this.inventory.recordAudit(
            productId,
            moderatorId,
            input.countedStock,
            input.reason?.trim(),
            input.notes?.trim(),
        );
        if (!result) throw new AppError("INVENTORY_NOT_FOUND", 404, "Inventory not found");
        return result;
    }

    async listAudits(query: { productId?: string; moderatorId?: string; page?: number; limit?: number }) {
        const page = query.page ?? 1;
        const limit = query.limit ?? 20;
        this.validatePagination(page, limit);
        return this.inventory.getAudits(query, page, limit);
    }

    private validatePagination(page: number, limit: number) {
        if (!Number.isInteger(page) || page < 1 || !Number.isInteger(limit) || limit < 1 || limit > 100) {
            throw new AppError("VALIDATION_ERROR", 400, "page must be positive and limit must be between 1 and 100");
        }
    }
}
