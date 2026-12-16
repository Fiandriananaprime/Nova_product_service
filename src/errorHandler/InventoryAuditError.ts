import { AppError } from "./AppError.js";

export class InventoryAuditConflictError extends AppError {
    constructor(message: string) {
        super("INVENTORY_AUDIT_CONFLICT", 409, message);
    }
}
