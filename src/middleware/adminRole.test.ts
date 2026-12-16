import { describe, expect, it } from "vitest";
import { isAdministratorRole, isModeratorRole } from "./adminRole.js";

describe("product moderation role guards", () => {
    it("allows moderator and administrator roles for moderation only", () => {
        expect(isModeratorRole("moderator")).toBe(true);
        expect(isModeratorRole("admin")).toBe(true);
        expect(isModeratorRole("super_admin")).toBe(true);
        expect(isModeratorRole("buyer")).toBe(false);
    });

    it("denies moderators administrator-only actions", () => {
        expect(isAdministratorRole("moderator")).toBe(false);
        expect(isAdministratorRole("admin")).toBe(true);
    });
});
