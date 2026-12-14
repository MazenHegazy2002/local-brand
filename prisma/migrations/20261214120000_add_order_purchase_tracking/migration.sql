-- Meta Purchase events move from order placement to payment or delivery.
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "adTrackingContext" TEXT;
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "purchaseTrackedAt" TIMESTAMP(3);

-- Orders placed before this change were already sent to Meta when they were
-- placed, so mark them as reported and never send them again.
UPDATE "Order"
SET "purchaseTrackedAt" = "createdAt"
WHERE "purchaseTrackedAt" IS NULL;
