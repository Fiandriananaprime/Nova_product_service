const paginationProperties = {
    page: { type: "integer", minimum: 1 },
    limit: { type: "integer", minimum: 1, maximum: 100 },
};

export const moderationListSchema = {
    querystring: {
        type: "object",
        additionalProperties: false,
        properties: {
            ...paginationProperties,
            status: { type: "string", enum: ["draft", "pending", "approved", "rejected"] },
            search: { type: "string", maxLength: 200 },
        },
    },
} as const;

export const inventoryListSchema = {
    querystring: {
        type: "object",
        additionalProperties: false,
        properties: {
            ...paginationProperties,
            status: { type: "string", enum: ["in_stock", "low_stock", "out_of_stock", "critical"] },
            search: { type: "string", maxLength: 200 },
        },
    },
} as const;

export const auditListSchema = {
    querystring: {
        type: "object",
        additionalProperties: false,
        properties: {
            ...paginationProperties,
            productId: { type: "string", format: "uuid" },
            moderatorId: { type: "string", format: "uuid" },
        },
    },
} as const;

export const moderationIdSchema = {
    params: {
        type: "object",
        required: ["id"],
        properties: { id: { type: "string", format: "uuid" } },
    },
} as const;

export const inventoryIdSchema = {
    params: {
        type: "object",
        required: ["productId"],
        properties: { productId: { type: "string", format: "uuid" } },
    },
} as const;

export const productDecisionSchema = {
    body: {
        type: "object",
        required: ["status"],
        properties: {
            status: { type: "string", enum: ["approved", "rejected"] },
            reason: { type: "string", minLength: 1, maxLength: 2000 },
        },
        additionalProperties: false,
        if: { properties: { status: { const: "rejected" } } },
        then: { required: ["reason"] },
    },
} as const;

export const inventoryAuditSchema = {
    body: {
        type: "object",
        required: ["countedStock"],
        properties: {
            countedStock: { type: "integer", minimum: 0 },
            reason: { type: "string", maxLength: 500 },
            notes: { type: "string", maxLength: 2000 },
        },
        additionalProperties: false,
    },
} as const;
