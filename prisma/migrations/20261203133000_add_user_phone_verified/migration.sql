-- Add phone verification timestamp to User and grandfather existing verified users with a phone number.
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "phoneVerified" TIMESTAMP(3);

UPDATE "User"
SET "phoneVerified" = "createdAt"
WHERE "phone" IS NOT NULL
  AND "phone" <> ''
  AND "emailVerified" IS NOT NULL
  AND "phoneVerified" IS NULL;
