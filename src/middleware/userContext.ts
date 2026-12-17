import type { FastifyRequest } from "fastify";

export const userContext = async (request: FastifyRequest): Promise<void> => {
  const userId = request.headers["x-user-id"];
  const userRole = request.headers["x-user-role"];

  // Identity headers are injected by the trusted API Gateway after session
  // validation. Missing context must not reject public/internal requests here;
  // seller controllers enforce the role and ownership requirements they need.
  request.userId = typeof userId === "string" && userId.trim().length > 0
    ? userId.trim()
    : null;
  request.role = typeof userRole === "string" && userRole.trim().length > 0
    ? userRole.trim()
    : "";
};
