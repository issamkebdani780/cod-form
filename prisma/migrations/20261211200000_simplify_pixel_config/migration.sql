-- Simpler pixel setup: every standard event is always tracked, so the
-- per-event switches and the label are removed.
-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_PixelConfig" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "shop" TEXT NOT NULL,
    "platform" TEXT NOT NULL,
    "pixelId" TEXT NOT NULL,
    "accessTokenCipher" TEXT NOT NULL DEFAULT '',
    "tokenHint" TEXT NOT NULL DEFAULT '',
    "testEventCode" TEXT NOT NULL DEFAULT '',
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "purchaseTrigger" TEXT NOT NULL DEFAULT 'on_submit',
    "catalogIdFormat" TEXT NOT NULL DEFAULT 'product',
    "catalogCountry" TEXT NOT NULL DEFAULT '',
    "lastEventAt" DATETIME,
    "lastError" TEXT NOT NULL DEFAULT '',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);
INSERT INTO "new_PixelConfig" ("id", "shop", "platform", "pixelId", "accessTokenCipher", "tokenHint", "testEventCode", "enabled", "purchaseTrigger", "catalogIdFormat", "catalogCountry", "lastEventAt", "lastError", "createdAt", "updatedAt") SELECT "id", "shop", "platform", "pixelId", "accessTokenCipher", "tokenHint", "testEventCode", "enabled", "purchaseTrigger", "catalogIdFormat", "catalogCountry", "lastEventAt", "lastError", "createdAt", "updatedAt" FROM "PixelConfig";
DROP TABLE "PixelConfig";
ALTER TABLE "new_PixelConfig" RENAME TO "PixelConfig";
CREATE INDEX "PixelConfig_shop_platform_idx" ON "PixelConfig"("shop", "platform");
CREATE INDEX "PixelConfig_shop_enabled_idx" ON "PixelConfig"("shop", "enabled");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
