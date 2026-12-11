-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_PixelConfig" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "shop" TEXT NOT NULL,
    "platform" TEXT NOT NULL,
    "label" TEXT NOT NULL DEFAULT '',
    "pixelId" TEXT NOT NULL,
    "accessTokenCipher" TEXT NOT NULL DEFAULT '',
    "tokenHint" TEXT NOT NULL DEFAULT '',
    "testEventCode" TEXT NOT NULL DEFAULT '',
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "trackPurchase" BOOLEAN NOT NULL DEFAULT true,
    "trackInitiateCheckout" BOOLEAN NOT NULL DEFAULT true,
    "trackAddToCart" BOOLEAN NOT NULL DEFAULT false,
    "trackViewContent" BOOLEAN NOT NULL DEFAULT false,
    "purchaseTrigger" TEXT NOT NULL DEFAULT 'on_submit',
    "catalogIdFormat" TEXT NOT NULL DEFAULT 'product',
    "catalogCountry" TEXT NOT NULL DEFAULT '',
    "lastEventAt" DATETIME,
    "lastError" TEXT NOT NULL DEFAULT '',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);
INSERT INTO "new_PixelConfig" ("accessTokenCipher", "createdAt", "enabled", "id", "label", "lastError", "lastEventAt", "pixelId", "platform", "purchaseTrigger", "shop", "testEventCode", "tokenHint", "trackAddToCart", "trackInitiateCheckout", "trackPurchase", "trackViewContent", "updatedAt") SELECT "accessTokenCipher", "createdAt", "enabled", "id", "label", "lastError", "lastEventAt", "pixelId", "platform", "purchaseTrigger", "shop", "testEventCode", "tokenHint", "trackAddToCart", "trackInitiateCheckout", "trackPurchase", "trackViewContent", "updatedAt" FROM "PixelConfig";
DROP TABLE "PixelConfig";
ALTER TABLE "new_PixelConfig" RENAME TO "PixelConfig";
CREATE INDEX "PixelConfig_shop_platform_idx" ON "PixelConfig"("shop", "platform");
CREATE INDEX "PixelConfig_shop_enabled_idx" ON "PixelConfig"("shop", "enabled");

-- Meta's Shopify catalogue feed writes ids as shopify_<COUNTRY>_<product>_<variant>,
-- so existing Meta pixels move to that format. TikTok and Snapchat feeds differ,
-- so they keep sending the plain product id until the merchant changes it.
UPDATE "PixelConfig" SET "catalogIdFormat" = 'shopify_catalog' WHERE "platform" = 'meta';
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
