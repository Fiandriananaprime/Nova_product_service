import type { FastifyReply, FastifyRequest } from "fastify";
import type { ProductService } from "../service/product.service.js";
import type { GetProductStoreQueryParam, ProductInput } from "../types/product.js";
import { ForbiddenError } from "../errorHandler/InvalidCredentials.js";
import type { GetinventoryQueryParams, InventoryItem } from "../types/inventory.js";
import type { ReviewService } from "../service/review.service.js";
import type { PromotionInput } from "../types/promotion.js";
import type { PromotionService } from "../service/promotion.service.js";
import { verifyStoreOwnership } from "../client/grpc/store-ownership.client.js";

const isSellerRole = (role: string | undefined) => role?.toLowerCase() === "seller";

export class SellerController {
    private readonly productService: ProductService
    private readonly reviewService: ReviewService
    private readonly promotionService: PromotionService

    constructor(ps:ProductService, rs:ReviewService, promotionService: PromotionService){
        this.productService=ps;
        this.reviewService=rs;
        this.promotionService=promotionService;
    }

    private async requireOwnedStore(request: FastifyRequest): Promise<string> {
        const storeId = request.headers["x-store-id"];
        if (!storeId || typeof storeId !== "string" || !request.userId || !isSellerRole(request.role)) {
            throw new ForbiddenError("A seller-owned store is required");
        }
        if (!await verifyStoreOwnership(request.userId, storeId)) {
            throw new ForbiddenError("Store does not belong to the authenticated seller");
        }
        return storeId;
    }

    async getProductById(request: FastifyRequest<{Params: {productId: string}}>, reply: FastifyReply){
        const storeId = await this.requireOwnedStore(request);
        const product = await this.productService.findProductById(request.params.productId, "SELLER", storeId);
        return reply.status(200).send(product);
    }

    async getProductsBySellerId(request: FastifyRequest<{Querystring: GetProductStoreQueryParam}>, reply: FastifyReply) {
        const storeId = await this.requireOwnedStore(request);

        const products = await this.productService.getProductsBySellerId(storeId, request.query);
        return reply.status(200).send(products);
    }

    async createProduct( request: FastifyRequest<{Body:ProductInput}>,reply: FastifyReply){
        const storeId = await this.requireOwnedStore(request);

        const product = await this.productService.createorUpdateDraftProduct(storeId,request.body,undefined);
        return reply.status(201).send(product)
    }

    async updateProduct(request: FastifyRequest<{Body: ProductInput, Params: {productId: string}}>, reply: FastifyReply){
        const storeId = await this.requireOwnedStore(request);
        const productId= request.params.productId;

        const updatedProduct = await this.productService.createorUpdateDraftProduct( storeId,request.body,productId);

        return reply.status(200).send(updatedProduct);
    }
    
    async confirmProduct(request: FastifyRequest<{Params: {productId: string}}>, reply: FastifyReply){
        const storeId = await this.requireOwnedStore(request);
        const productId= request.params.productId;

        await this.productService.confirmProduct(storeId, productId);

        return reply.status(204).send({message:"Product successfully submitted"});
    }

    async duplicateProduct(request: FastifyRequest<{Params: {productId: string}}>, reply: FastifyReply){
        const storeId = await this.requireOwnedStore(request);
        const productId= request.params.productId;
        const product = await this.productService.duplicateProduct(productId,storeId);
        return reply.status(201).send(product);
    }

    async uploadProductImage(
        request: FastifyRequest<{ Params: { productId: string }; Body: { path: string; isDefault?: boolean } }>,
        reply: FastifyReply,
    ) {
        const storeId = await this.requireOwnedStore(request);

        const { path, isDefault = false } = request.body ?? {};
        if (typeof path !== "string" || typeof isDefault !== "boolean") {
            return reply.status(400).send({ error: { code: "INVALID_IMAGE", message: "path and optional isDefault are required" } });
        }

        const image = await this.productService.addProductImage(
            request.params.productId,
            storeId,
            path,
            isDefault,
        );
        return reply.status(201).send(image);
    }

    async deleteProduct(request: FastifyRequest<{Params: {productId: string}}>, reply: FastifyReply){
        const storeId = await this.requireOwnedStore(request);
        const productId= request.params.productId;
        await this.productService.deleteProduct(productId,storeId);
        return reply.status(204).send({message:"Product successfully deleted"});
    }

    async showInventory(request: FastifyRequest<{Querystring: GetinventoryQueryParams}>, reply: FastifyReply): Promise<InventoryItem[]> {
        const storeId = await this.requireOwnedStore(request);
        const inventory = await this.productService.getInventory(storeId,request.query);
        return reply.status(200).send(inventory);
    }

    async updateProductStock(request: FastifyRequest<{Params: {productId: string}; Body: {stock: number; threshold: number}}>, reply: FastifyReply):Promise<InventoryItem> {
        const storeId = await this.requireOwnedStore(request);
        const productId= request.params.productId;
        const inventory = await this.productService.updateProductStock(productId,storeId,request.body);
        return reply.status(200).send(inventory);
    }

    async replyToReview(request: FastifyRequest<{Params: {productId: string, id: string};Body: {response: string}}>, reply: FastifyReply){
        const storeId = await this.requireOwnedStore(request);
        const productId= request.params.productId;
        const reviewId= request.params.id;
        const { response } = request.body;

        const updatedReview = await this.reviewService.replyToReview(storeId,productId, reviewId, response);
        return reply.status(200).send(updatedReview);
    }

    async getSellerReviews(
        request: FastifyRequest<{Querystring: {limit?: number; cursor?: string}}>,
        reply: FastifyReply,
    ) {
        const storeId = await this.requireOwnedStore(request);
        const reviews = await this.reviewService.findSellerReviews(
            storeId,
            request.query.limit ?? 20,
            request.query.cursor,
        );
        return reply.status(200).send(reviews);
    }

    async replyToSellerReview(
        request: FastifyRequest<{Params: {id: string}; Body: {response: string}}>,
        reply: FastifyReply,
    ) {
        const storeId = await this.requireOwnedStore(request);
        const review = await this.reviewService.replyToSellerReview(
            storeId,
            request.params.id,
            request.body.response,
        );
        return reply.status(200).send(review);
    }

    async getPromotions(request: FastifyRequest, reply: FastifyReply){
        const storeId = await this.requireOwnedStore(request);
        const promotions = await this.promotionService.getPromotionByStoreId(storeId);
        return reply.status(200).send(promotions);
    }

    async createPromotion(request: FastifyRequest<{Body: PromotionInput}>, reply: FastifyReply){
        const storeId = await this.requireOwnedStore(request);
        const promotion = await this.promotionService.createPromotion(storeId,request.body);
        return reply.status(201).send(promotion);
    }

    async updatePromotion(request: FastifyRequest<{Params: {promotionId: string}; Body: PromotionInput}>, reply: FastifyReply){
        const storeId = await this.requireOwnedStore(request);
        const promotionId = request.params.promotionId;
        const promotion = await this.promotionService.updatePromotion(storeId, promotionId,request.body);
        return reply.status(200).send(promotion);
    }

    async deletePromotion(request: FastifyRequest<{Params: {promotionId: string}}>, reply: FastifyReply){
        const storeId = await this.requireOwnedStore(request);
        const promotionId = request.params.promotionId;
        await this.promotionService.deletePromotion(storeId, promotionId);
        return reply.status(204).send();
    }
}