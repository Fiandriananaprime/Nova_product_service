import { getRelatedCategoryIds } from "../client/grpc/store.client.js";
import { getCategorySpecs as getCategorySpecsFromStore } from "../client/grpc/category-spec.client.js";
import type { CategorySpec } from "../client/grpc/category-spec.client.js";
import { InvalidPaginationError } from "../errorHandler/PaginationError.js";
import { ProductModerationError, ProductNotFoundError } from "../errorHandler/ProductError.js";
import type { ProductRepository } from "../repository/product.repository.js";
import type { GetProductQueryParam, GetProductStoreQueryParam, Product, ProductBuyer, ProductInput, ProductStoreSummary } from "../types/product.js";
import type { InventoryRepository } from "../repository/Inventory.repository.js";
import { parseProductVariants, validateProductSpecs } from "./validation.js";
import { ForbiddenError } from "../errorHandler/InvalidCredentials.js";
import { ProductImageError } from "../errorHandler/ProductImageError.js";
import { verifyFirebaseImagePath } from "../client/firebase.client.js";
import type { GetinventoryQueryParams, InventoryItem } from "../types/inventory.js";

export class ProductService {
    constructor(
        private readonly productRepository : ProductRepository,
        private readonly inventoryRepository: InventoryRepository
    ){}

    async getCategorySpecs(categoryId: string): Promise<CategorySpec[]> {
        return getCategorySpecsFromStore(categoryId);
    }

    async findProducts( params: GetProductQueryParam){
        return this.productRepository.findProducts(params)
    }

    async getProductsBySellerId(sellerId: string, params: GetProductStoreQueryParam): Promise<{
        data: ProductStoreSummary[];
        pagination: { page: number; limit: number; total: number; totalPages: number };
    }> {
        const data = await this.productRepository.getProductsBySellerId( sellerId,params );
        return {
            ...data,
        };
    }

    async getFeaturedProducts() {
        const products = await this.productRepository.getFeaturedProducts();

        return products;
    }

    async createorUpdateDraftProduct( storeId: string, data: ProductInput,id?:string): Promise<Product> {
        await this.validateProductImages(data.images ?? [], storeId);
        const productSpecs = await this.getCategorySpecs(data.categoryId);

        const validatedSpecs = validateProductSpecs(productSpecs, data.specs);
        const { stock, ...productData } = data;
        const product = await this.productRepository.createProduct(
            storeId, { ...productData, specs: validatedSpecs, id });
        const inventory = (product as unknown as Product & {
            inventory?: { stock: number; threshold: number };
        }).inventory;

        return {
            ...product,
            price: Number(product.price),
            rating: Number(product.rating),
            stock: inventory?.stock ?? stock ?? 0,
            lowStockThreshold: inventory?.threshold ?? 0,
            variants: parseProductVariants(product.variants),
            images: product.images.map((image) => ({
                ...image,
                path: image.path,
            })),
        };
    }

    async findProductById(id: string, role: "SELLER" | "BUYER", storeId?: string): Promise<Product | ProductBuyer> {
        const product = await this.productRepository.findProductById(id, role, storeId);

        if(!product) throw new ProductNotFoundError()

        if(role === "SELLER" && storeId){
            if(product.storeId !== storeId) throw new ForbiddenError("Product does not belong to the specified store");
        }

        return product
    }

    async findRelatedProducts(
        productId: string,
        limit = 20,
        cursor?: string
    ) {
        if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
            throw new InvalidPaginationError("limit must be an integer between 1 and 100");
        }

        const product = await this.productRepository.findProductById(productId,"BUYER");

        if (!product)
            throw new Error("Product not found");

        let categoryIds = [product.categoryId];

        try {
            categoryIds = await getRelatedCategoryIds(product.categoryId);
        } catch {
            categoryIds= [product.categoryId]
        }

        return this.productRepository.findRelatedProducts(
            categoryIds,
            productId,
            limit,
            cursor
        );
    }

    async findProductsByStoreId(
        storeId: string,
        limit = 20,
        cursor?: string,
    ) {
        if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
            throw new InvalidPaginationError(
                "limit must be an integer between 1 and 100",
            );
        }

        let cursorData: { date: Date; id: string } | undefined;

        if (cursor) {
            try {
                const decoded = JSON.parse(
                    Buffer.from(cursor, "base64url").toString("utf8"),
                ) as {
                    createdAt?: unknown;
                    id?: unknown;
                };

                if (
                    typeof decoded.createdAt !== "string" ||
                    Number.isNaN(new Date(decoded.createdAt).getTime()) ||
                    typeof decoded.id !== "string" ||
                    !decoded.id
                ) {
                    throw new Error();
                }

                cursorData = {
                    date: new Date(decoded.createdAt),
                    id: decoded.id,
                };
            } catch {
                throw new InvalidPaginationError(
                    "Invalid store products cursor",
                );
            }
        }

        const result = await this.productRepository.findStoreProducts(
            storeId,
            limit,
            cursorData,
        );

        const hasMore = result.length > limit;
        const data = result.slice(0, limit);
        const last = data.at(-1);

        const nextCursor =
            hasMore && last
                ? Buffer.from(
                    JSON.stringify({
                        createdAt: last.createdAt.toISOString(),
                        id: last.id,
                    }),
                ).toString("base64url")
                : null;

        return {
            data: data.map((product) => ({
                ...product,
                price: Number(product.price),
                rating: Number(product.rating),
                images: product.images[0]?.path ?? "",
                createdAt: product.createdAt.toISOString(),
            })),
            meta: {
                nextCursor,
                hasMore,
            },
        };
    }

    async confirmProduct(storeId: string, productId: string) {
        const product = await this.productRepository.findProductByIdAndStoreId(productId, storeId);
        if (!product) throw new ProductNotFoundError();
        if (product.storeId !== storeId) throw new ProductNotFoundError();
        if (product.moderationStatus !== "draft") throw new ProductModerationError();
        await this.productRepository.confirmProduct(productId,storeId,"pending");
    }

    async duplicateProduct(productId: string, storeId: string) {
        const product = await this.productRepository.findProductById(productId, "SELLER", storeId);
        if (!product) throw new ProductNotFoundError();
        const data : ProductInput = {
            name: product.name,
            storeName: product.storeName,
            categoryName: product.categoryName,
            description: product.description,
            brand: product.brand ?? "",
            categoryId: product.categoryId,
            tags: product.tags,
            price: product.price,
            stock: 0,
            specs: product.specs ?? {},
        };
        const productSpecs = await this.getCategorySpecs(data.categoryId);

        const validatedSpecs = validateProductSpecs(productSpecs, data.specs);
        const { stock, ...productData } = data;
        const duplicatedProduct = await this.productRepository.createProduct(
            storeId, { ...productData, specs: validatedSpecs,id: undefined });
        const inventory = (duplicatedProduct as unknown as Product & {
            inventory?: { stock: number; threshold: number };
        }).inventory;
        return  {
            ...duplicatedProduct,
            price: Number(duplicatedProduct.price),
            rating: Number(duplicatedProduct.rating),
            stock: inventory?.stock ?? stock ?? 0,
            lowStockThreshold: inventory?.threshold ?? 0,
            variants: parseProductVariants(duplicatedProduct.variants),
        };
    }

    private async validateProductImages(images: NonNullable<ProductInput["images"]>, storeId: string): Promise<void> {
        if (images.length > 10) throw new ProductImageError("A product can have at most 10 images", 400);
        if (images.filter((image) => image.isDefault).length > 1) {
            throw new ProductImageError("Only one product image can be the default image", 400);
        }
        for (const image of images) await verifyFirebaseImagePath(image.path, storeId);
    }

    async addProductImage(productId: string, storeId: string, path: string, isDefault: boolean) {
        await verifyFirebaseImagePath(path, storeId);
        const image = await this.productRepository.createProductImage(productId, storeId, path, isDefault);
        if (!image) throw new ProductNotFoundError();
        return image;
    }

    async deleteProduct(productId: string,storeId: string) {
        const product = await this.productRepository.findProductById(productId, "SELLER", storeId);
        if (!product) throw new ProductNotFoundError();
        await this.productRepository.deleteProduct(productId);
    }

    async updateProductStock(productId: string,storeId: string,data: {stock: number, threshold: number}): Promise<InventoryItem> {
        const product = await this.productRepository.findProductById(productId, "SELLER", storeId);
        if (!product) throw new ProductNotFoundError();
        const inventory = await this.inventoryRepository.updateInventory(productId, { stock: data.stock, threshold: data.threshold });
        if (!inventory) throw new ProductNotFoundError();
        return {
            ...inventory,
            status:
                inventory.stock === 0
                    ? "out_of_stock"
                    : inventory.threshold > 0
                    ? inventory.stock > inventory.threshold
                        ? "in_stock"
                        : "low_stock"
                    : inventory.stock < 10
                        ? "critical"
                        : "in_stock",
            name: product.name
        };
    }

    async getInventory(storeId: string, params: GetinventoryQueryParams): Promise<{data: InventoryItem[];total: number;page: number;limit: number;totalPages: number}> {
        const inventory = await this.inventoryRepository.getInventory(storeId, params);
        return inventory;
    }
}
