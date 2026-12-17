import { describe, expect, it, vi } from "vitest";

vi.mock("../src/client/grpc/category-spec.client.js", () => ({
  getCategorySpecs: vi.fn(async () => []),
}));
import { parseProductVariants, validateProductSpecs } from "../src/service/validation.js";
import { ReviewService } from "../src/service/review.service.js";
import { ModerationService } from "../src/service/moderation.service.js";
import { PromotionService } from "../src/service/promotion.service.js";
import { ProductService } from "../src/service/product.service.js";
import { ProductValidationError } from "../src/errorHandler/ProductValidationError.js";
import { InvalidPaginationError } from "../src/errorHandler/PaginationError.js";
import { ProductNotFoundError } from "../src/errorHandler/ProductError.js";
import { PromotionError } from "../src/errorHandler/PromotionError.js";
import { ForbiddenError } from "../src/errorHandler/InvalidCredentials.js";
import { ProductImageError } from "../src/errorHandler/ProductImageError.js";

const specs = [
  { key: "color", type: "SELECT", required: true, options: ["red", "blue"] },
  { key: "size", type: "MULTI_SELECT", required: false, options: ["s", "m", "l"] },
  { key: "weight", type: "NUMBER", required: false },
  { key: "waterproof", type: "BOOLEAN", required: false },
  { key: "material", type: "TEXT", required: false },
] as any;

describe("product spec validation", () => {
  it("accepts valid specs and drops missing optional specs", () => {
    expect(
      validateProductSpecs(specs, {
        color: "red",
        size: ["s", "m"],
        weight: 1.5,
        waterproof: true,
        material: "cotton",
      }),
    ).toEqual({
      color: "red",
      size: ["s", "m"],
      weight: 1.5,
      waterproof: true,
      material: "cotton",
    });
    expect(validateProductSpecs(specs, { color: "blue" })).toEqual({ color: "blue" });
  });

  it("rejects non-object input and unknown specification keys", () => {
    expect(() => validateProductSpecs(specs, null)).toThrow(ProductValidationError);
    expect(() => validateProductSpecs(specs, [])).toThrow(ProductValidationError);
    expect(() => validateProductSpecs(specs, { color: "red", unknown: "x" })).toThrow(
      /Unknown product specification/,
    );
  });

  it("rejects missing required specs and invalid values per type", () => {
    expect(() => validateProductSpecs(specs, {})).toThrow(/required/);
    expect(() => validateProductSpecs(specs, { color: "green" })).toThrow(/Invalid option/);
    expect(() => validateProductSpecs(specs, { color: "red", weight: Number.NaN })).toThrow(
      /valid number/,
    );
    expect(() => validateProductSpecs(specs, { color: "red", waterproof: "yes" })).toThrow(
      /boolean/,
    );
    expect(() => validateProductSpecs(specs, { color: "red", size: "s" })).toThrow(/array/);
    expect(() => validateProductSpecs(specs, { color: "red", size: ["s", "s"] })).toThrow(
      /Duplicate options/,
    );
  });

  it("parses product variants and rejects malformed variant payloads", () => {
    expect(parseProductVariants([{ name: "Color", values: ["red"] }, { name: "Size" }])).toEqual([
      { name: "Color", values: ["red"] },
      { name: "Size" },
    ]);
    expect(parseProductVariants("not-an-array")).toBeNull();
    expect(() => parseProductVariants([null])).toThrow(ProductValidationError);
    expect(() => parseProductVariants([{ name: "Color", values: [1] }])).toThrow(
      ProductValidationError,
    );
  });
});

function reviewService(options: { repository?: Record<string, unknown> } = {}) {
  const repository = {
    createProductReview: vi.fn(async () => ({ eligible: true, review: { id: "review-1" } })),
    findReviews: vi.fn(async () => ({ data: [], counts: { total: 0 }, hasMore: false })),
    findStoreReviews: vi.fn(async () => ({ data: [], counts: {}, hasMore: false })),
    findSellerReviews: vi.fn(async () => ({ data: [], counts: {}, hasMore: false })),
    createReviewEligibility: vi.fn(async () => undefined),
    replyToReview: vi.fn(),
    replyToSellerReview: vi.fn(),
    findAdminReviews: vi.fn(async () => ({ data: [] })),
    findAdminReview: vi.fn(async () => ({ id: "review-1" })),
    setAdminReviewStatus: vi.fn(async (_id: string, status: string) => ({ id: "review-1", status })),
    ...options.repository,
  };
  return { service: new ReviewService(repository as any), repository };
}

describe("ReviewService", () => {
  it("creates a trimmed review only for an authenticated customer with a valid rating", async () => {
    const { service, repository } = reviewService();
    await expect(
      service.createProductReview("product-1", "user-1", { rating: 5, comment: "  Great  " }),
    ).resolves.toEqual({ id: "review-1" });
    expect(repository.createProductReview).toHaveBeenCalledWith("product-1", "user-1", 5, "Great");
  });

  it("rejects unauthenticated, empty, and out-of-range reviews", async () => {
    const { service, repository } = reviewService();
    await expect(
      service.createProductReview("product-1", null, { rating: 5, comment: "Good" }),
    ).rejects.toMatchObject({ code: "UNAUTHORIZED", statusCode: 401 });
    await expect(
      service.createProductReview("product-1", "user-1", { rating: 5, comment: "   " }),
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR", statusCode: 400 });
    await expect(
      service.createProductReview("product-1", "user-1", { rating: 0, comment: "Good" }),
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR", statusCode: 400 });
    expect(repository.createProductReview).not.toHaveBeenCalled();
  });

  it("rejects missing products and customers without a delivered purchase", async () => {
    const missing = reviewService({ repository: { createProductReview: vi.fn(async () => null) } });
    await expect(
      missing.service.createProductReview("missing", "user-1", { rating: 5, comment: "Good" }),
    ).rejects.toBeInstanceOf(ProductNotFoundError);

    const ineligible = reviewService({
      repository: { createProductReview: vi.fn(async () => ({ eligible: false })) },
    });
    await expect(
      ineligible.service.createProductReview("product-1", "user-1", {
        rating: 5,
        comment: "Good",
      }),
    ).rejects.toMatchObject({ code: "REVIEW_NOT_ELIGIBLE", statusCode: 403 });
  });

  it("paginates product reviews with an opaque cursor and validation", async () => {
    const date = new Date("2026-01-01T00:00:00.000Z");
    const { service, repository } = reviewService({
      repository: {
        findReviews: vi.fn(async () => ({
          data: [{ id: "review-1", date }],
          counts: { total: 2 },
          hasMore: true,
        })),
      },
    });

    const page = await service.getProductReviews("product-1", 1, undefined, 5);
    expect(repository.findReviews).toHaveBeenCalledWith("product-1", 1, undefined, 5);
    expect(page.meta.hasMore).toBe(true);
    expect(page.meta.nextCursor).toBeTruthy();

    await service.getProductReviews("product-1", 1, page.meta.nextCursor!);
    expect(repository.findReviews).toHaveBeenLastCalledWith("product-1", 1, {
      date,
      id: "review-1",
    }, undefined);

    await expect(service.getProductReviews("product-1", 0)).rejects.toBeInstanceOf(InvalidPaginationError);
    await expect(service.getProductReviews("product-1", 1, "bad-cursor")).rejects.toBeInstanceOf(
      InvalidPaginationError,
    );
  });

  it("returns store reviews and seller reviews with hasMore handling", async () => {
    const { service } = reviewService();
    await expect(service.findReviewsByStoreId("store-1", 10)).resolves.toMatchObject({
      data: [],
      meta: { nextCursor: null, hasMore: false },
    });
    await expect(service.findSellerReviews("store-1", 10)).resolves.toMatchObject({
      meta: { nextCursor: null, hasMore: false },
    });
    await expect(service.findReviewsByStoreId("store-1", 101)).rejects.toBeInstanceOf(
      InvalidPaginationError,
    );
  });

  it("formats seller replies and rejects empty responses or unknown reviews", async () => {
    const reviewRecord = {
      id: "review-1",
      productId: "product-1",
      customerId: "user-1",
      storeId: "store-1",
      rating: 4,
      comment: "Nice",
      reply: "Thanks",
      verifiedPurchase: true,
      status: "published",
      date: new Date("2026-01-01T00:00:00.000Z"),
      customerName: "Jane",
      productName: "Phone",
      replied: true,
      replyDate: new Date("2026-01-02T00:00:00.000Z"),
      helpfulCount: 0,
    };
    const { service, repository } = reviewService({
      repository: { replyToSellerReview: vi.fn(async () => reviewRecord) },
    });

    const result = await service.replyToSellerReview("store-1", "review-1", "  Thanks  ");
    expect(repository.replyToSellerReview).toHaveBeenCalledWith("store-1", "review-1", "Thanks");
    expect(result.date).toBe("2026-01-01T00:00:00.000Z");
    expect(result.replyDate).toBe("2026-01-02T00:00:00.000Z");

    await expect(
      service.replyToSellerReview("store-1", "review-1", "  "),
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });

    repository.replyToSellerReview.mockResolvedValue(null);
    await expect(
      service.replyToSellerReview("store-1", "missing", "Thanks"),
    ).rejects.toBeInstanceOf(ProductNotFoundError);
  });

  it("validates admin review pages and moderates existing reviews only", async () => {
    const { service, repository } = reviewService();
    await expect(service.listAdminReviews({}, 1, 10)).resolves.toEqual({ data: [] });
    await expect(service.listAdminReviews({}, 0, 10)).rejects.toBeInstanceOf(InvalidPaginationError);

    await expect(service.moderateAdminReview("review-1", "hidden")).resolves.toEqual({
      id: "review-1",
      status: "hidden",
    });
    repository.findAdminReview.mockResolvedValue(null);
    await expect(service.moderateAdminReview("missing", "hidden")).rejects.toMatchObject({
      code: "REVIEW_NOT_FOUND",
      statusCode: 404,
    });
  });
});

describe("ModerationService", () => {
  function makeModerationService(overrides: Record<string, unknown> = {}) {
    const products = {
      findModerationProducts: vi.fn(async () => ({ data: [] })),
      findModerationProduct: vi.fn(async () => ({ id: "product-1" })),
      decideModeration: vi.fn(async (_id: string, _actor: string, status: string) => ({
        id: "product-1",
        moderationStatus: status,
      })),
      ...(overrides.products as object ?? {}),
    };
    const inventory = {
      getPlatformInventory: vi.fn(async () => ({ data: [] })),
      getPlatformInventoryDetails: vi.fn(async () => ({ productId: "product-1", stock: 1 })),
      recordAudit: vi.fn(async () => ({ id: "audit-1" })),
      getAudits: vi.fn(async () => ({ data: [] })),
      ...(overrides.inventory as object ?? {}),
    };
    return {
      service: new ModerationService(products as any, inventory as any),
      products,
      inventory,
    };
  }

  it("defaults moderation lists to pending products and validates pagination", async () => {
    const { service, products } = makeModerationService();
    await service.listProducts({}, "pending");
    expect(products.findModerationProducts).toHaveBeenCalledWith({ status: "pending" }, 1, 20);
    await expect(service.listProducts({ page: 0 })).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
      statusCode: 400,
    });
    await expect(service.listProducts({ limit: 101 })).rejects.toMatchObject({
      statusCode: 400,
    });
  });

  it("requires a rejection reason and passes admin override", async () => {
    const { service, products } = makeModerationService();
    await expect(service.decideProduct("product-1", "mod-1", "rejected")).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    });
    expect(products.decideModeration).not.toHaveBeenCalled();

    await service.decideProduct("product-1", "admin-1", "rejected", "  spam  ", true);
    expect(products.decideModeration).toHaveBeenCalledWith(
      "product-1",
      "admin-1",
      "rejected",
      "spam",
      true,
    );
  });

  it("reports not-found products, inventory items, and audits", async () => {
    const { service } = makeModerationService({
      products: { findModerationProduct: vi.fn(async () => null), decideModeration: vi.fn(async () => null) },
      inventory: {
        getPlatformInventoryDetails: vi.fn(async () => null),
        recordAudit: vi.fn(async () => null),
      },
    });
    await expect(service.getProduct("missing")).rejects.toMatchObject({ code: "PRODUCT_NOT_FOUND" });
    await expect(service.decideProduct("missing", "mod-1", "approved")).rejects.toMatchObject({
      code: "PRODUCT_NOT_FOUND",
    });
    await expect(service.getInventory("missing")).rejects.toMatchObject({
      code: "INVENTORY_NOT_FOUND",
    });
    await expect(
      service.recordInventoryAudit("missing", "mod-1", { countedStock: 3 }),
    ).rejects.toMatchObject({ code: "INVENTORY_NOT_FOUND" });
  });

  it("trims audit input and lists audits with validated pagination", async () => {
    const { service, inventory } = makeModerationService();
    await expect(
      service.recordInventoryAudit("product-1", "mod-1", {
        countedStock: 4,
        reason: "  count  ",
        notes: "  note  ",
      }),
    ).resolves.toEqual({ id: "audit-1" });
    expect(inventory.recordAudit).toHaveBeenCalledWith(
      "product-1",
      "mod-1",
      4,
      "count",
      "note",
    );
    await service.listAudits({ page: 2, limit: 5 });
    expect(inventory.getAudits).toHaveBeenCalledWith({ page: 2, limit: 5 }, 2, 5);
    await expect(service.listAudits({ limit: 0 })).rejects.toMatchObject({ statusCode: 400 });
  });
});

describe("PromotionService", () => {
  const promoRecord = (overrides: Record<string, unknown> = {}) => ({
    id: "promo-1",
    storeId: "store-1",
    discount: "10",
    minimumOrderAmount: "50",
    maximumDiscount: null,
    startDate: new Date("2099-01-01T00:00:00.000Z"),
    endDate: new Date("2099-01-02T00:00:00.000Z"),
    products: [{ productId: "product-1" }],
    ...overrides,
  });

  function makePromotionService(overrides: Record<string, unknown> = {}) {
    const repository = {
      createPromotion: vi.fn(async () => promoRecord()),
      getPromotionById: vi.fn(async () => promoRecord()),
      getPromotionByStoreId: vi.fn(async () => []),
      updatePromotion: vi.fn(async () => promoRecord()),
      deletePromotion: vi.fn(async () => undefined),
      findAdminPromotions: vi.fn(async () => ({ data: [] })),
      findAdminPromotion: vi.fn(async () => promoRecord()),
      setAdminPromotionStatus: vi.fn(async (_id: string, status: string) => ({ id: "promo-1", status })),
      ...overrides,
    };
    return { service: new PromotionService(repository as any), repository };
  }

  it("creates scheduled or active promotions with numeric conversion", async () => {
    const { service } = makePromotionService();
    const future = await service.createPromotion("store-1", { startDate: "2099-01-01" } as any);
    expect(future).toMatchObject({
      status: "scheduled",
      discount: 10,
      minimumOrderAmount: 50,
      maximumDiscount: null,
      productIds: ["product-1"],
    });

    const { service: activeService } = makePromotionService({
      createPromotion: vi.fn(async () =>
        promoRecord({ startDate: new Date("2020-01-01T00:00:00.000Z") }),
      ),
    });
    const active = await activeService.createPromotion("store-1", { startDate: "2020-01-01" } as any);
    expect(active.status).toBe("active");
  });

  it("blocks updating or deleting a promotion that has already started", async () => {
    const started = makePromotionService({
      getPromotionById: vi.fn(async () =>
        promoRecord({ startDate: new Date("2020-01-01T00:00:00.000Z") }),
      ),
    });
    await expect(
      started.service.updatePromotion("store-1", "promo-1", {} as any),
    ).rejects.toBeInstanceOf(PromotionError);
    await expect(started.service.deletePromotion("store-1", "promo-1")).rejects.toBeInstanceOf(
      PromotionError,
    );

    const missing = makePromotionService({ getPromotionById: vi.fn(async () => null) });
    await expect(
      missing.service.updatePromotion("store-1", "promo-1", {} as any),
    ).rejects.toMatchObject({ statusCode: 404 });
    await expect(missing.service.deletePromotion("store-1", "promo-1")).rejects.toMatchObject({
      statusCode: 404,
    });
  });

  it("updates and deletes scheduled promotions", async () => {
    const { service, repository } = makePromotionService();
    await expect(
      service.updatePromotion("store-1", "promo-1", { startDate: "2099-01-01" } as any),
    ).resolves.toMatchObject({ status: "scheduled", discount: 10 });
    await expect(service.deletePromotion("store-1", "promo-1")).resolves.toBeUndefined();
    expect(repository.deletePromotion).toHaveBeenCalledWith("promo-1", "store-1");
  });

  it("validates admin promotion activation windows and pagination", async () => {
    const { service, repository } = makePromotionService();
    await expect(service.listAdminPromotions({}, 1, 10)).resolves.toEqual({ data: [] });
    await expect(service.listAdminPromotions({}, 0, 10)).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    });

    repository.getPromotionById.mockResolvedValue(
      promoRecord({
        startDate: new Date("2020-01-01T00:00:00.000Z"),
        endDate: new Date("2030-01-01T00:00:00.000Z"),
      }),
    );
    await expect(service.setAdminPromotionStatus("promo-1", "active")).resolves.toEqual({
      id: "promo-1",
      status: "active",
    });

    repository.findAdminPromotion.mockResolvedValue(null);
    await expect(service.getAdminPromotion("missing")).rejects.toMatchObject({ statusCode: 404 });
  });
});

function makeProductService(overrides: {
  productRepository?: Record<string, unknown>;
  inventoryRepository?: Record<string, unknown>;
} = {}) {
  const productRepository = {
    getProductsForGrpc: vi.fn(async () => []),
    findProductById: vi.fn(async () => ({
      id: "product-1",
      storeId: "store-1",
      categoryId: "category-1",
      name: "Phone",
      images: [{ path: "products/1.jpg", isDefault: true }],
      variants: [{ name: "Color", values: ["red"] }],
      price: "99.50",
      rating: "4.5",
    })),
    createProduct: vi.fn(async (_storeId: string, data: any) => ({
      id: "product-1",
      storeId: "store-1",
      price: "99.50",
      rating: "0",
      variants: data.variants ?? null,
      images: data.images ?? [],
      ...data,
    })),
    confirmProduct: vi.fn(async () => undefined),
    duplicateProduct: vi.fn(async () => ({ id: "product-copy" })),
    addProductImage: vi.fn(async () => ({ id: "image-1" })),
    deleteProduct: vi.fn(async () => undefined),
    findProducts: vi.fn(async () => ({ data: [] })),
    getProductsBySellerId: vi.fn(async () => ({ data: [], pagination: {} })),
    getFeaturedProducts: vi.fn(async () => []),
    findRelatedProducts: vi.fn(async () => ({ data: [] })),
    findProductsByStoreId: vi.fn(async () => ({ data: [] })),
    findInventory: vi.fn(async () => ({ data: [], total: 0, page: 1, limit: 20, totalPages: 0 })),
    findProductByIdAndStoreId: vi.fn(async () => ({
      id: "product-1",
      storeId: "store-1",
      moderationStatus: "draft",
    })),
    ...overrides.productRepository,
  };
  const inventoryRepository = {
    initializeProductInventory: vi.fn(async () => ({ stock: 0, threshold: 5 })),
    updateInventory: vi.fn(async () => ({ stock: 10, threshold: 5 })),
    ...overrides.inventoryRepository,
  };
  return {
    service: new ProductService(productRepository as any, inventoryRepository as any),
    productRepository,
    inventoryRepository,
  };
}

describe("ProductService", () => {
  it("rejects products with images that fail storage path validation", async () => {
    const { service, productRepository } = makeProductService();
    await expect(
      service.createorUpdateDraftProduct("store-1", {
        name: "Phone",
        price: 10,
        categoryId: "category-1",
        stock: 1,
        images: [{ path: "../secret", isDefault: true }],
      } as any),
    ).rejects.toBeInstanceOf(ProductImageError);
    expect(productRepository.createProduct).not.toHaveBeenCalled();
  });

  it("enforces seller ownership when reading a product by store", async () => {
    const { service } = makeProductService({
      productRepository: {
        findProductById: vi.fn(async () => ({
          id: "product-1",
          storeId: "other-store",
          categoryId: "category-1",
        })),
      },
    });
    await expect(
      service.findProductById("product-1", "SELLER", "store-1"),
    ).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("throws a not-found error for unknown products", async () => {
    const { service } = makeProductService({
      productRepository: { findProductById: vi.fn(async () => null) },
    });
    await expect(service.findProductById("missing", "BUYER")).rejects.toBeInstanceOf(
      ProductNotFoundError,
    );
  });

  it("maps inventory statuses from stock and threshold values", async () => {
    const cases: Array<[number, number, string]> = [
      [0, 5, "out_of_stock"],
      [10, 5, "in_stock"],
      [5, 5, "low_stock"],
      [5, 0, "critical"],
      [10, 0, "in_stock"],
    ];
    for (const [stock, threshold, expected] of cases) {
      const { service } = makeProductService({
        inventoryRepository: { updateInventory: vi.fn(async () => ({ stock, threshold })) },
      });
      await expect(
        service.updateProductStock("product-1", "store-1", { stock, threshold }),
      ).resolves.toMatchObject({ status: expected, name: "Phone" });
    }
  });

  it("reports missing products and inventory when updating stock", async () => {
    const missingProduct = makeProductService({
      productRepository: { findProductById: vi.fn(async () => null) },
    });
    await expect(
      missingProduct.service.updateProductStock("missing", "store-1", { stock: 1, threshold: 1 }),
    ).rejects.toBeInstanceOf(ProductNotFoundError);

    const missingInventory = makeProductService({
      inventoryRepository: { updateInventory: vi.fn(async () => null) },
    });
    await expect(
      missingInventory.service.updateProductStock("product-1", "store-1", { stock: 1, threshold: 1 }),
    ).rejects.toBeInstanceOf(ProductNotFoundError);
  });

  it("creates draft products with inventory keyed by the new product id and strips stock from product data", async () => {
    const { service, productRepository, inventoryRepository } = makeProductService({
      productRepository: {
        createProduct: vi.fn(async (_storeId: string, data: any) => ({
          ...data,
          id: "product-new",
          storeId: "store-1",
          price: "10",
          rating: "0",
          variants: null,
          images: [],
          inventory: { stock: 7, threshold: 10 },
        })),
      },
    });
    const result = await service.createorUpdateDraftProduct("store-1", {
      name: "Phone",
      storeName: "Store",
      categoryName: "Electronics",
      price: 10,
      categoryId: "category-1",
      stock: 7,
      specs: {},
    } as any);
    const [, payload] = productRepository.createProduct.mock.calls[0]!;
    expect(payload).not.toHaveProperty("stock");
    expect(result.stock).toBe(7);
    expect(result.lowStockThreshold).toBe(10);
    expect(inventoryRepository.initializeProductInventory).not.toHaveBeenCalled();
  });

  it("duplicates a product with zeroed inventory without reusing the old stock", async () => {
    const { service, productRepository } = makeProductService({
      productRepository: {
        createProduct: vi.fn(async (_storeId: string, data: any) => ({
          ...data,
          id: "product-copy",
          storeId: "store-1",
          price: "99.50",
          rating: "0",
          variants: null,
          images: [],
          inventory: { stock: 0, threshold: 10 },
        })),
      },
    });
    const copy = await service.duplicateProduct("product-1", "store-1");
    const [, payload] = productRepository.createProduct.mock.calls[0]!;
    expect(payload).not.toHaveProperty("stock");
    expect(copy.stock).toBe(0);
    expect(copy.id).toBe("product-copy");
  });

  it("confirms only draft products for moderation submission", async () => {
    const { service, productRepository } = makeProductService();
    await expect(service.confirmProduct("store-1", "product-1")).resolves.toBeUndefined();
    expect(productRepository.confirmProduct).toHaveBeenCalledWith("product-1", "store-1", "pending");

    const alreadyApproved = makeProductService({
      productRepository: {
        findProductByIdAndStoreId: vi.fn(async () => ({
          id: "product-1",
          storeId: "store-1",
          moderationStatus: "approved",
        })),
      },
    });
    await expect(alreadyApproved.service.confirmProduct("store-1", "product-1")).rejects.toMatchObject({
      code: "PRODUCT_MODERATION_ERROR",
      statusCode: 409,
    });

    const missing = makeProductService({
      productRepository: { findProductByIdAndStoreId: vi.fn(async () => null) },
    });
    await expect(missing.service.confirmProduct("store-1", "missing")).rejects.toBeInstanceOf(
      ProductNotFoundError,
    );
  });
});

