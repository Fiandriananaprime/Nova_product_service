const pagination = {
    page: { type: "integer", minimum: 1 },
    limit: { type: "integer", minimum: 1, maximum: 100 },
};

export const adminReviewListSchema = {
    querystring: {
        type: "object",
        additionalProperties: false,
        properties: {
            ...pagination,
            status: { type: "string", enum: ["published", "hidden", "pending", "rejected"] },
            search: { type: "string", maxLength: 200 },
        },
    },
} as const;

export const adminPromotionListSchema = {
    querystring: {
        type: "object",
        additionalProperties: false,
        properties: {
            ...pagination,
            status: { type: "string", enum: ["active", "scheduled", "inactive", "expired"] },
            search: { type: "string", maxLength: 200 },
        },
    },
} as const;

export const adminContentIdSchema = {
    params: {
        type: "object",
        required: ["id"],
        properties: { id: { type: "string", format: "uuid" } },
    },
} as const;

export const adminReviewStatusSchema = {
    body: {
        type: "object",
        required: ["status"],
        properties: { status: { type: "string", enum: ["published", "hidden"] } },
        additionalProperties: false,
    },
} as const;

export const adminPromotionStatusSchema = {
    body: {
        type: "object",
        required: ["status"],
        properties: { status: { type: "string", enum: ["active", "inactive"] } },
        additionalProperties: false,
    },
} as const;
