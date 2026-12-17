import Fastify from "fastify";
import { describe, expect, it } from "vitest";
import { userContext } from "./userContext.js";

describe("userContext", () => {
  it("copies the gateway-injected user ID and role", async () => {
    const app = Fastify();
    app.addHook("preHandler", userContext);
    app.get("/context", (request) => ({ userId: request.userId, role: request.role }));

    const response = await app.inject({
      method: "GET",
      url: "/context",
      headers: { "x-user-id": "user-123", "x-user-role": "seller" },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ userId: "user-123", role: "seller" });
    await app.close();
  });

  it("does not reject requests when identity headers are absent", async () => {
    const app = Fastify();
    app.addHook("preHandler", userContext);
    app.get("/context", (request) => ({ userId: request.userId, role: request.role }));

    const response = await app.inject({ method: "GET", url: "/context" });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ userId: null, role: "" });
    await app.close();
  });
});
