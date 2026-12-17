-- The product schema now stores the low-stock threshold on Inventory.
-- Preserve any configured legacy product-level value before dropping the obsolete column.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = current_schema()
      AND table_name = 'products'
      AND column_name = 'low_stock_threshold'
  ) THEN
    UPDATE "inventory" AS inventory
    SET "threshold" = products."low_stock_threshold"
    FROM "products" AS products
    WHERE inventory."product_id" = products."id";

    ALTER TABLE "products" DROP COLUMN "low_stock_threshold";
  END IF;
END $$;

-- Keep the database default aligned with the current Prisma Product model,
-- regardless of whether a database already had the legacy column removed.
ALTER TABLE "products" ALTER COLUMN "status" SET DEFAULT 'active';
