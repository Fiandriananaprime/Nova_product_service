import grpc from "@grpc/grpc-js";
import protoLoader from "@grpc/proto-loader";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);

type StoreOwnershipClient = {
    VerifyStoreOwnership(
        request: { userId: string; storeId: string },
        callback: (error: grpc.ServiceError | null, response?: { owned: boolean }) => void,
    ): void;
};

type StoreOwnershipServiceConstructor = new (
    address: string,
    credentials: grpc.ChannelCredentials,
) => StoreOwnershipClient;

const isStoreOwnershipServiceConstructor = (
    value: unknown,
): value is StoreOwnershipServiceConstructor => typeof value === "function";

let clientPromise: Promise<StoreOwnershipClient> | undefined;

const getClient = async (): Promise<StoreOwnershipClient> => {
    if (!clientPromise) {
        clientPromise = (async () => {
            const protoPath = require.resolve("@Fiandriananaprime/nova_grpc/proto/user-details.proto");
            const packageDefinition = await protoLoader.load(protoPath);
            const grpcObject = grpc.loadPackageDefinition(packageDefinition);
            const userDetails = grpcObject["userdetails"];
            if (
                !userDetails ||
                typeof userDetails !== "object" ||
                !("SellerDetailsService" in userDetails)
            ) {
                throw new Error("Store ownership service definition is missing");
            }
            const serviceConstructor = userDetails["SellerDetailsService"];
            if (!isStoreOwnershipServiceConstructor(serviceConstructor)) {
                throw new Error("Store ownership service client is missing");
            }
            const address = process.env["STORE_GRPC_ADDRESS"] || "nova-store-service:9095";
            return new serviceConstructor(address, grpc.credentials.createInsecure());
        })();
    }

    return clientPromise;
};

export const verifyStoreOwnership = async (userId: string, storeId: string): Promise<boolean> => {
    const client = await getClient();
    return new Promise((resolve, reject) => {
        client.VerifyStoreOwnership({ userId, storeId }, (error, response) => {
            if (error) return reject(error);
            if (typeof response?.owned !== "boolean") {
                return reject(new Error("Store ownership service returned an invalid response"));
            }
            resolve(response.owned);
        });
    });
};
