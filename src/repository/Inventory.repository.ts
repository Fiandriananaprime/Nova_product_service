import { Prisma } from "../generated/prisma/index.js";
import { prisma } from "../database/prisma.js";
import type { GetinventoryQueryParams, Inventory, InventoryDto, InventoryItem } from "../types/inventory.js";
import type { InventoryStatus } from "../types/inventory.js";
import { InventoryAuditConflictError } from "../errorHandler/InventoryAuditError.js";

type InventoryListFilters = {
    search?: string;
    status?: InventoryStatus;
    page: number;
    limit: number;
};

const inventoryStatus = (stock: number, threshold: number): InventoryStatus => {
    if (stock === 0) return "out_of_stock";
    if (threshold > 0) return stock > threshold ? "in_stock" : "low_stock";
    return stock < 10 ? "critical" : "in_stock";
};

export class InventoryRepository{
    async initializeProductInventory (productId: string): Promise<Inventory>{
        return await prisma.inventory.create({data:{
            productId
        }})
    }

        async getInventory( storeId: string, params: GetinventoryQueryParams,): Promise<{ data: InventoryItem[];total: number;page: number;limit: number;totalPages: number;
        }> {
        const { search, status, page = 1, limit = 20 } = params;

        const offset = (page - 1) * limit;

        const searchFilter = search
            ? Prisma.sql`AND p.name ILIKE ${`%${search}%`}`
            : Prisma.empty;

        const statusFilter = status
            ? Prisma.sql`
                AND (
                CASE
                    WHEN i.stock = 0 THEN 'out_of_stock'
                    WHEN i.threshold > 0 AND i.stock > i.threshold THEN 'in_stock'
                    WHEN i.threshold > 0 AND i.stock <= i.threshold THEN 'low_stock'
                    WHEN i.stock < 10 THEN 'critical'
                    ELSE 'in_stock'
                END
                ) = ${status}
            `
            : Prisma.empty;

        const [countResult, rows] = await Promise.all([
            prisma.$queryRaw<{ total: bigint }[]>(Prisma.sql`
            SELECT COUNT(*) AS total
            FROM inventory i
            INNER JOIN product p ON p.id = i.product_id
            WHERE p.store_id = ${storeId}::uuid
                ${searchFilter}
                ${statusFilter}
            `),

            prisma.$queryRaw<InventoryItem[]>(Prisma.sql`
            SELECT
                i.product_id AS "productId",
                i.stock,
                i.reserved,
                i.threshold,
                i.updated_at AS "updatedAt",
                p.name,
                CASE
                WHEN i.stock = 0 THEN 'out_of_stock'
                WHEN i.threshold > 0 AND i.stock > i.threshold THEN 'in_stock'
                WHEN i.threshold > 0 AND i.stock <= i.threshold THEN 'low_stock'
                WHEN i.stock < 10 THEN 'critical'
                ELSE 'in_stock'
                END AS status
            FROM inventory i
            INNER JOIN product p ON p.id = i.product_id
            WHERE p.store_id = ${storeId}::uuid
                ${searchFilter}
                ${statusFilter}
            ORDER BY p.name ASC
            LIMIT ${limit}
            OFFSET ${offset}
            `),
        ]);

        const total = Number(countResult[0]?.total ?? 0);

        return {
            data: rows,
            total,
            page,
            limit,
            totalPages: Math.ceil(total / limit),
        };
        }

    async updateInventory(productId: string, data:InventoryDto): Promise<Inventory>{
        return await prisma.inventory.update({
            where:{productId},
            data
        })
    }

    async getLowStockProducts(): Promise<string[]> {
        const lowStock = await prisma.$queryRaw<{ product_id: string }[]>`
            SELECT product_id
            FROM inventory
            WHERE (stock - reserved) > 0
            AND (stock - reserved) <= threshold
        `;

        return lowStock.map(p => p.product_id);
    }

    async getOutOfStockProducts(): Promise<string[]>{
        const products = await prisma.inventory.findMany({
            where:{stock:0},
            select:{productId:true}
        })
        return products.map(p => p.productId);
    }

    async getPlatformInventory(filters: InventoryListFilters) {
        const search = filters.search?.trim();
        const searchFilter = search
            ? Prisma.sql`AND p.name ILIKE ${`%${search}%`}`
            : Prisma.empty;
        const statusFilter = filters.status === "out_of_stock"
            ? Prisma.sql`AND i.stock = 0`
            : filters.status === "low_stock"
                ? Prisma.sql`AND i.stock > 0 AND i.threshold > 0 AND i.stock <= i.threshold`
                : filters.status === "critical"
                    ? Prisma.sql`AND i.threshold <= 0 AND i.stock > 0 AND i.stock < 10`
                    : filters.status === "in_stock"
                        ? Prisma.sql`AND ((i.threshold > 0 AND i.stock > i.threshold) OR (i.threshold <= 0 AND i.stock >= 10))`
                        : Prisma.empty;
        const [countRows, data] = await Promise.all([
            prisma.$queryRaw<{ total: bigint }[]>(Prisma.sql`
                SELECT COUNT(*) AS total
                FROM inventory i
                INNER JOIN products p ON p.id = i.product_id
                WHERE p.deleted_at IS NULL ${searchFilter} ${statusFilter}
            `),
            prisma.$queryRaw<{
                productId: string;
                name: string;
                storeId: string;
                storeName: string;
                stock: number;
                reserved: number;
                threshold: number;
                updatedAt: Date;
            }[]>(Prisma.sql`
                SELECT i.product_id AS "productId", p.name, p.store_id AS "storeId",
                       p.store_name AS "storeName", i.stock, i.reserved, i.threshold,
                       i.updated_at AS "updatedAt"
                FROM inventory i
                INNER JOIN products p ON p.id = i.product_id
                WHERE p.deleted_at IS NULL ${searchFilter} ${statusFilter}
                ORDER BY i.updated_at DESC, i.product_id
                LIMIT ${filters.limit}
                OFFSET ${(filters.page - 1) * filters.limit}
            `),
        ]);
        const total = Number(countRows[0]?.total ?? 0);
        const rows = data.map((row) => ({ ...row, status: inventoryStatus(row.stock, row.threshold) }));
        return {
            data: rows,
            meta: {
                page: filters.page,
                limit: filters.limit,
                total,
                totalPages: total === 0 ? 0 : Math.ceil(total / filters.limit),
            },
        };
    }

    async getPlatformInventoryDetails(productId: string) {
        const row = await prisma.inventory.findUnique({
            where: { productId },
            include: {
                product: { select: { id: true, name: true, storeId: true, storeName: true, deletedAt: true } },
            },
        });
        if (!row || row.product.deletedAt) return null;
        const latestAudit = await prisma.inventoryAudit.findFirst({
            where: { productId },
            orderBy: { createdAt: "desc" },
        });
        return {
            productId: row.productId,
            name: row.product.name,
            storeId: row.product.storeId,
            storeName: row.product.storeName,
            stock: row.stock,
            reserved: row.reserved,
            threshold: row.threshold,
            updatedAt: row.updatedAt,
            status: inventoryStatus(row.stock, row.threshold),
            latestAudit,
        };
    }

    async recordAudit(
        productId: string,
        moderatorId: string,
        countedStock: number,
        reason?: string,
        notes?: string,
    ) {
        return prisma.$transaction(async (tx) => {
            const current = await tx.inventory.findUnique({
                where: { productId },
                include: { product: { select: { deletedAt: true } } },
            });
            if (!current || current.product.deletedAt) return null;
            if (countedStock < current.reserved) {
                throw new InventoryAuditConflictError("Counted stock cannot be lower than reserved stock");
            }

            const updated = await tx.inventory.updateMany({
                where: { productId, stock: current.stock, reserved: current.reserved },
                data: { stock: countedStock },
            });
            if (updated.count !== 1) {
                throw new InventoryAuditConflictError("Inventory changed during the audit; retry with a fresh count");
            }

            const audit = await tx.inventoryAudit.create({
                data: {
                    productId,
                    moderatorId,
                    expectedStock: current.stock,
                    countedStock,
                    difference: countedStock - current.stock,
                    reason: reason ?? null,
                    notes: notes ?? null,
                },
            });
            if (countedStock !== current.stock) {
                await tx.inventoryMovement.create({
                    data: {
                        productId,
                        delta: countedStock - current.stock,
                        quantityBefore: current.stock,
                        quantityAfter: countedStock,
                        type: "audit",
                        actorId: moderatorId,
                        reason: reason ?? null,
                    },
                });
            }
            return { audit, inventory: await tx.inventory.findUniqueOrThrow({ where: { productId } }) };
        });
    }

    async getAudits(filters: { productId?: string; moderatorId?: string }, page: number, limit: number) {
        const where = {
            ...(filters.productId ? { productId: filters.productId } : {}),
            ...(filters.moderatorId ? { moderatorId: filters.moderatorId } : {}),
        };
        const [data, total] = await prisma.$transaction([
            prisma.inventoryAudit.findMany({
                where,
                orderBy: { createdAt: "desc" },
                skip: (page - 1) * limit,
                take: limit,
            }),
            prisma.inventoryAudit.count({ where }),
        ]);
        return {
            data,
            meta: { page, limit, total, totalPages: total === 0 ? 0 : Math.ceil(total / limit) },
        };
    }
}