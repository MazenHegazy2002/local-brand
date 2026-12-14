-- Add 10 new Magic Cosmetics body splashes (250 ml, 330 EGP each).
-- Data only, no schema change. Store, category, brand and other details are
-- copied from the existing "Amber Body Splash 250ml" product, so the new ones
-- sit in the same Magic Cosmetics store. A product is skipped if its slug, or
-- the same title in that store, already exists, so nothing is added twice.
-- If the Amber template product is missing, nothing is inserted.

DROP TABLE IF EXISTS pg_temp."_new_magic_splash";
DROP TABLE IF EXISTS pg_temp."_magic_added";

CREATE TEMP TABLE "_new_magic_splash" (slug TEXT, title TEXT, description TEXT, image TEXT);

INSERT INTO "_new_magic_splash" (slug, title, description, image) VALUES
  ('empress-body-splash-250ml', 'Empress Body Splash 250ml', 'Magic Cosmetics Empress body splash blends soft white jasmine with a warm touch of saffron.

Graceful, rich and feminine, it leaves a regal trail that suits special days and evenings out.

Comes in a 250 ml bottle. A lovely choice for women who love floral scents with a warm heart.

Spray on body and hair after a shower from about 20 cm away.', '/images/magic-cosmetics/empress-body-splash-250ml.jpg'),
  ('just-girle-body-splash-250ml', 'Just Girle Body Splash 250ml', 'Magic Cosmetics Just Girle body splash is a sweet, airy bouquet built around fresh pink peony.

Light, playful and youthful, it keeps you feeling fresh all day.

Comes in a 250 ml bottle. A lovely choice for women and girls who enjoy soft floral scents.

Spray on body and hair after a shower from about 20 cm away.', '/images/magic-cosmetics/just-girle-body-splash-250ml.jpg'),
  ('white-wood-body-splash-250ml', 'White Wood Body Splash 250ml', 'Magic Cosmetics White Wood body splash pairs creamy vanilla and white orchid with smooth sandalwood and a hint of amber.

Soft, clean and comforting, it gives a cozy, elegant feel from morning to night.

Comes in a 250 ml bottle. A lovely choice for men and women who like gentle woody scents.

Spray on body and hair after a shower from about 20 cm away.', '/images/magic-cosmetics/white-wood-body-splash-250ml.jpg'),
  ('velvet-rose-body-splash-250ml', 'Velvet Rose Body Splash 250ml', 'Magic Cosmetics Velvet Rose body splash opens with soft iris and violet petals over a smooth floral heart.

Powdery, elegant and calm, it feels like a silky touch on the skin.

Comes in a 250 ml bottle. A lovely choice for women who love refined floral scents.

Spray on body and hair after a shower from about 20 cm away.', '/images/magic-cosmetics/velvet-rose-body-splash-250ml.jpg'),
  ('cherie-rose-body-splash-250ml', 'Cherie Rose Body Splash 250ml', 'Magic Cosmetics Cherie Rose body splash brings together juicy orange and bright white blossoms.

Fresh, sunny and cheerful, it is a pleasant pick for warm days and everyday wear.

Comes in a 250 ml bottle. A lovely choice for women who enjoy fruity floral scents.

Spray on body and hair after a shower from about 20 cm away.', '/images/magic-cosmetics/cherie-rose-body-splash-250ml.jpg'),
  ('oud-al-arab-body-splash-250ml', 'Oud Al Arab Body Splash 250ml', 'Magic Cosmetics Oud Al Arab body splash wraps rich oud wood in red rose, saffron and warm amber.

Deep, bold and luxurious, it carries the spirit of classic Arabian perfumery.

Comes in a 250 ml bottle. A lovely choice for men and women who love strong oriental scents.

Spray on body and hair after a shower from about 20 cm away.', '/images/magic-cosmetics/oud-al-arab-body-splash-250ml.jpg'),
  ('black-wood-body-splash-250ml', 'Black Wood Body Splash 250ml', 'Magic Cosmetics Black Wood body splash mixes dark woods with roasted coffee, vanilla and a touch of white flowers.

Warm, smooth and a little mysterious, it is made for evenings and cooler nights.

Comes in a 250 ml bottle. A lovely choice for men and women who enjoy rich woody scents.

Spray on body and hair after a shower from about 20 cm away.', '/images/magic-cosmetics/black-wood-body-splash-250ml.jpg'),
  ('destiny-body-splash-250ml', 'Destiny Body Splash 250ml', 'Magic Cosmetics Destiny body splash blends fresh orange and lavender with warm cinnamon and black pepper.

Bright at first and spicy-warm as it settles, it gives a confident, lasting feel.

Comes in a 250 ml bottle. A lovely choice for men and women who like fresh spicy scents.

Spray on body and hair after a shower from about 20 cm away.', '/images/magic-cosmetics/destiny-body-splash-250ml.jpg'),
  ('noir-body-splash-250ml', 'Noir Body Splash 250ml', 'Magic Cosmetics Noir body splash pairs zesty lime and lavender with a deep amber base.

Cool, fresh and bold, it feels clean on top and warm underneath.

Comes in a 250 ml bottle. A lovely choice for men and women who enjoy fresh aromatic scents.

Spray on body and hair after a shower from about 20 cm away.', '/images/magic-cosmetics/noir-body-splash-250ml.jpg'),
  ('maro-body-splash-250ml', 'Maro Body Splash 250ml', 'Magic Cosmetics Maro body splash combines bergamot and lime with orange blossom, warm woods and amber.

Fresh and citrusy at first, then smooth and woody, it works well from day to night.

Comes in a 250 ml bottle. A lovely choice for men and women who like citrus woody scents.

Spray on body and hair after a shower from about 20 cm away.', '/images/magic-cosmetics/maro-body-splash-250ml.jpg');

CREATE TEMP TABLE "_magic_added" AS
SELECT gen_random_uuid()::text AS id, n.slug, n.title, n.description, n.image,
       t."sellerId", t."categoryId", t."brand", t."brandId", t."gender", t."ageGroup",
       t."material", t."weightGrams", t."countryOfOrigin", t."isVerifiedLocal"
FROM "_new_magic_splash" n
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
SELECT id, "sellerId", "categoryId", title, slug, description, 330, 'NEW',
       false, "weightGrams", true, brand, "brandId", material, gender, "ageGroup",
       "countryOfOrigin", "isVerifiedLocal", CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM "_magic_added";

INSERT INTO "ProductVariant" (id, "productId", sku, title, attributes, price, "stockCount")
SELECT gen_random_uuid()::text, a.id, upper(a.slug) || '-DEFAULT-1',
       COALESCE(tv.title, 'Default'), COALESCE(tv.attributes, '{}'), 330, 10
FROM "_magic_added" a
LEFT JOIN LATERAL (
  SELECT v.title, v.attributes FROM "ProductVariant" v
  JOIN "Product" p ON p.id = v."productId"
  WHERE p.slug = 'amber-body-splash-250ml'
  ORDER BY v.sku
  LIMIT 1
) tv ON true;

INSERT INTO "ProductImage" (id, "productId", url, "isPrimary")
SELECT gen_random_uuid()::text, a.id, a.image, true
FROM "_magic_added" a;

DROP TABLE pg_temp."_magic_added";
DROP TABLE pg_temp."_new_magic_splash";
