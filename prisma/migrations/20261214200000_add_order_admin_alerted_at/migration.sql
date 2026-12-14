-- Records when the admins were emailed about a new order, so an alert that
-- never went out (server restart, mail server down) can be sent later.
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "adminAlertedAt" TIMESTAMP(3);

-- Orders older than three days are treated as already handled. Newer ones are
-- left empty on purpose: no new-order alert has arrived since Dec 6, so the
-- first catch-up after this deploy emails the admins about them once.
UPDATE "Order"
SET "adminAlertedAt" = "createdAt"
WHERE "adminAlertedAt" IS NULL
  AND "createdAt" < NOW() - INTERVAL '3 days';

CREATE INDEX IF NOT EXISTS "Order_adminAlertedAt_createdAt_idx" ON "Order"("adminAlertedAt", "createdAt");
