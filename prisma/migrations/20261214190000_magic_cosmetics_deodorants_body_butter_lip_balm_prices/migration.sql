-- Add 4 Magic Cosmetics Soft Touch roll-on deodorants (50 ml, 110 EGP) and
-- the Natural Body Butter (200 ml, 220 EGP), and set all 4 Magic Cosmetics
-- lip balms to 45 EGP.
-- Data only, no schema change. Store, category, brand and other details are
-- copied from the existing "Amber Body Splash 250ml" product, so the new ones
-- sit in the same Magic Cosmetics store. A product is skipped if its slug, or
-- the same title in that store, already exists, so nothing is added twice.
-- If the Amber template product is missing, nothing is inserted.

DROP TABLE IF EXISTS pg_temp."_new_magic_items";
DROP TABLE IF EXISTS pg_temp."_magic_added2";

CREATE TEMP TABLE "_new_magic_items" (slug TEXT, title TEXT, description TEXT, image TEXT, price DOUBLE PRECISION, size TEXT, attrs TEXT);

INSERT INTO "_new_magic_items" (slug, title, description, image, price, size, attrs) VALUES
  ('soft-touch-green-leaf-roll-on-deodorant-50ml', 'Soft Touch Green Leaf Roll-on Deodorant 50ml', 'Magic Cosmetics Soft Touch Green Leaf roll-on whitening deodorant, inspired by fresh green leaves and delicate white blossoms.

Clean, light and natural, it keeps you feeling fresh from morning to night.

Comes in a 50 ml roll-on bottle and keeps you fresh for up to 48 hours.

Roll onto clean, dry underarms once a day and let it dry before dressing.', '/images/magic-cosmetics/soft-touch-green-leaf-roll-on-deodorant-50ml.jpg', 110, '50 ml', '{"size":"50 ml"}'),
  ('soft-touch-peach-lily-roll-on-deodorant-50ml', 'Soft Touch Peach Lily Roll-on Deodorant 50ml', 'Magic Cosmetics Soft Touch Peach Lily roll-on whitening deodorant, inspired by soft peach lily petals.

Warm, sunny and gently floral, it leaves a soft, pleasant scent all day.

Comes in a 50 ml roll-on bottle and keeps you fresh for up to 48 hours.

Roll onto clean, dry underarms once a day and let it dry before dressing.', '/images/magic-cosmetics/soft-touch-peach-lily-roll-on-deodorant-50ml.jpg', 110, '50 ml', '{"size":"50 ml"}'),
  ('soft-touch-blue-flower-roll-on-deodorant-50ml', 'Soft Touch Blue Flower Roll-on Deodorant 50ml', 'Magic Cosmetics Soft Touch Blue Flower roll-on whitening deodorant, inspired by cool blue flowers and fresh green leaves.

Cool, airy and refreshing, it is a lovely pick for hot days and busy routines.

Comes in a 50 ml roll-on bottle and keeps you fresh for up to 48 hours.

Roll onto clean, dry underarms once a day and let it dry before dressing.', '/images/magic-cosmetics/soft-touch-blue-flower-roll-on-deodorant-50ml.jpg', 110, '50 ml', '{"size":"50 ml"}'),
  ('soft-touch-purple-lily-roll-on-deodorant-50ml', 'Soft Touch Purple Lily Roll-on Deodorant 50ml', 'Magic Cosmetics Soft Touch Purple Lily roll-on whitening deodorant, inspired by graceful purple lily blossoms.

Elegant, soft and feminine, it adds a calm floral touch to your day.

Comes in a 50 ml roll-on bottle and keeps you fresh for up to 48 hours.

Roll onto clean, dry underarms once a day and let it dry before dressing.', '/images/magic-cosmetics/soft-touch-purple-lily-roll-on-deodorant-50ml.jpg', 110, '50 ml', '{"size":"50 ml"}'),
  ('natural-body-butter-200ml', 'Natural Body Butter 200ml', 'Magic Cosmetics Body Butter is a rich, creamy moisturiser made with 100% natural ingredients.

Thick and nourishing, it softens dry skin and leaves it feeling smooth and cared for all day.

Comes in a 200 ml jar.

Massage a small amount onto clean skin after a shower, focusing on dry areas like elbows, knees and hands.', '/images/magic-cosmetics/natural-body-butter-200ml.jpg', 220, '200 ml', '{"size":"200 ml"}');

CREATE TEMP TABLE "_magic_added2" AS
SELECT gen_random_uuid()::text AS id, n.slug, n.title, n.description, n.image, n.price, n.size, n.attrs,
       t."sellerId", t."categoryId", t."brand", t."brandId", t."gender", t."ageGroup",
       t."countryOfOrigin", t."isVerifiedLocal"
FROM "_new_magic_items" n
CROSS JOIN (
  SELECT * FROM "Product"
  WHERE slug = 'amber-body-splash-250ml' AND "deletedAt" IS NULL
  LIMIT 1
) t
WHERE NOT EXISTS (
  SELECT 1 FROM "Product" p
  WHERE p.slug = n.slug
     OR (p."sellerId" = t."sellerId" AND lower(p.title) = lower(n.title) AND p."deletedAt" IS NULL)
)
AND NOT EXISTS (
  SELECT 1 FROM "ProductVariant" v WHERE v.sku = upper(n.slug) || '-DEFAULT-1'
);

INSERT INTO "Product" (
  id, "sellerId", "categoryId", title, slug, description, "basePrice", condition,
  "isFeatured", "weightGrams", published, brand, "brandId", material, gender, "ageGroup",
  "countryOfOrigin", "isVerifiedLocal", "createdAt", "updatedAt"
)
SELECT id, "sellerId", "categoryId", title, slug, description, price, 'NEW',
       false, NULL, true, brand, "brandId", NULL, gender, "ageGroup",
       "countryOfOrigin", "isVerifiedLocal", CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM "_magic_added2";

INSERT INTO "ProductVariant" (id, "productId", sku, title, attributes, price, "stockCount")
SELECT gen_random_uuid()::text, a.id, upper(a.slug) || '-DEFAULT-1',
       a.size, a.attrs, a.price, 10
FROM "_magic_added2" a;

INSERT INTO "ProductImage" (id, "productId", url, "isPrimary")
SELECT gen_random_uuid()::text, a.id, a.image, true
FROM "_magic_added2" a;

DROP TABLE pg_temp."_magic_added2";
DROP TABLE pg_temp."_new_magic_items";

-- Lip balms: 40 EGP + 10% = 45 EGP final, for every lip balm in the
-- Magic Cosmetics store.
UPDATE "ProductVariant" v SET price = 45
FROM "Product" p
WHERE v."productId" = p.id
  AND p."deletedAt" IS NULL
  AND p.title ILIKE '%lip balm%'
  AND p."sellerId" = (SELECT "sellerId" FROM "Product" WHERE slug = 'amber-body-splash-250ml' AND "deletedAt" IS NULL LIMIT 1);

UPDATE "Product" p SET "basePrice" = 45, "updatedAt" = CURRENT_TIMESTAMP
WHERE p."deletedAt" IS NULL
  AND p.title ILIKE '%lip balm%'
  AND p."sellerId" = (SELECT "sellerId" FROM "Product" WHERE slug = 'amber-body-splash-250ml' AND "deletedAt" IS NULL LIMIT 1);
