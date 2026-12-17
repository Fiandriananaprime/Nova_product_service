import type { FastifyInstance } from "fastify";
import { ProductRepository } from "./repository/product.repository.js";
import { ProductService } from "./service/product.service.js";
import { ProductController } from "./controller/product.controller.js";
import { ProductRoute } from "./routes/product.route.js";
import { ReviewRepository } from "./repository/review.repository.js";
import { ReviewService } from "./service/review.service.js";
import { ReviewController } from "./controller/review.controller.js";
import { StoreRoute } from "./routes/store.route.js";
import { InventoryRepository } from "./repository/Inventory.repository.js";
import { SellerRoutes } from "./routes/seller.route.js";
import { SellerController } from "./controller/seller.controller.js";
import { PromotionRepository } from "./repository/promotion.repository.js";
import { PromotionService } from "./service/promotion.service.js";
import { ModerationService } from "./service/moderation.service.js";
import { ModerationController } from "./controller/moderation.controller.js";
import { ModerationRoutes } from "./routes/moderation.route.js";
import { AdminContentController } from "./controller/admin-content.controller.js";
import { AdminContentRoutes } from "./routes/admin-content.route.js";
import { inventoryInternalRoutes } from "./routes/inventory-internal.route.js";

export const routes = (app: FastifyInstance) => {
    // Dependencies
    const productRepository = new ProductRepository();
    const reviewRepository = new ReviewRepository();
    const inventoryRepository = new InventoryRepository()
    const promotionRepository = new PromotionRepository();

    //Service
    const productService = new ProductService(productRepository,inventoryRepository);
    const reviewService = new ReviewService(reviewRepository);
    const promotionService = new PromotionService(promotionRepository);

    // Controller
    const productController = new ProductController(productService);
    const reviewController = new ReviewController(reviewService);
    const sellerController = new SellerController(productService, reviewService,promotionService);
    const moderationController = new ModerationController(
        new ModerationService(productRepository, inventoryRepository),
    );
    const adminContentController = new AdminContentController(reviewService, promotionService);

    ProductRoute(app,productController,reviewController,{prefix:"/api"})
    StoreRoute(app,productController,reviewController,{prefix:"/api"})
    SellerRoutes(app,sellerController,{prefix:"/api/seller"})
    ModerationRoutes(app, moderationController, { prefix: "/api" });
    AdminContentRoutes(app, adminContentController, { prefix: "/api" });
    inventoryInternalRoutes(app, inventoryRepository);
};