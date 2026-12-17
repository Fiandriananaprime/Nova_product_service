-- The product schema now stores the low-stock threshold on Inventory.
-- Preserve legacy values for every product, creating a default inventory row
-- when a product does not yet have one.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = current_schema()
      AND table_name = 'products'
      AND column_name = 'low_stock_threshold'
  ) THEN
    INSERT INTO "inventory" ("product_id", "threshold", "updated_at")
    SELECT "id", "low_stock_threshold", CURRENT_TIMESTAMP
    FROM "products"
    ON CONFLICT ("product_id")
    DO UPDATE SET "threshold" = EXCLUDED."threshold";

    ALTER TABLE "products" DROP COLUMN "low_stock_threshold";
  END IF;
END $$;

-- Keep the database default aligned with the current Prisma Product model,
-- regardless of whether a database already had the legacy column removed.
ALTER TABLE "products" ALTER COLUMN "status" SET DEFAULT 'active';
