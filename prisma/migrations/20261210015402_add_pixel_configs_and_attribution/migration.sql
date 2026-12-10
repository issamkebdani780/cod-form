-- CreateTable
CREATE TABLE "PixelConfig" (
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
    "lastEventAt" DATETIME,
    "lastError" TEXT NOT NULL DEFAULT '',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_CodOrder" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "shop" TEXT NOT NULL,
    "shopifyOrderId" TEXT NOT NULL,
    "orderName" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'new',
    "customerName" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "wilayaCode" INTEGER NOT NULL,
    "wilayaName" TEXT NOT NULL DEFAULT '',
    "commune" TEXT NOT NULL,
    "address" TEXT NOT NULL,
    "productTitle" TEXT NOT NULL DEFAULT '',
    "variantTitle" TEXT NOT NULL DEFAULT '',
    "quantity" INTEGER NOT NULL DEFAULT 1,
    "deliveryType" TEXT NOT NULL,
    "shipping" INTEGER NOT NULL DEFAULT 0,
    "total" INTEGER NOT NULL,
    "note" TEXT NOT NULL DEFAULT '',
    "carrier" TEXT NOT NULL DEFAULT '',
    "trackingNumber" TEXT NOT NULL DEFAULT '',
    "carrierStatus" TEXT NOT NULL DEFAULT '',
    "carrierValidated" BOOLEAN NOT NULL DEFAULT false,
    "labelPrinted" BOOLEAN NOT NULL DEFAULT false,
    "sentToCarrierAt" DATETIME,
    "lastSyncedAt" DATETIME,
    "attribution" TEXT NOT NULL DEFAULT '',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
INSERT INTO "new_CodOrder" ("address", "carrier", "carrierStatus", "carrierValidated", "commune", "createdAt", "customerName", "deliveryType", "id", "labelPrinted", "lastSyncedAt", "note", "orderName", "phone", "productTitle", "quantity", "sentToCarrierAt", "shipping", "shop", "shopifyOrderId", "status", "total", "trackingNumber", "variantTitle", "wilayaCode", "wilayaName") SELECT "address", "carrier", "carrierStatus", "carrierValidated", "commune", "createdAt", "customerName", "deliveryType", "id", "labelPrinted", "lastSyncedAt", "note", "orderName", "phone", "productTitle", "quantity", "sentToCarrierAt", "shipping", "shop", "shopifyOrderId", "status", "total", "trackingNumber", "variantTitle", "wilayaCode", "wilayaName" FROM "CodOrder";
DROP TABLE "CodOrder";
ALTER TABLE "new_CodOrder" RENAME TO "CodOrder";
CREATE INDEX "CodOrder_shop_createdAt_idx" ON "CodOrder"("shop", "createdAt");
CREATE INDEX "CodOrder_shop_status_idx" ON "CodOrder"("shop", "status");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;

-- CreateIndex
CREATE INDEX "PixelConfig_shop_platform_idx" ON "PixelConfig"("shop", "platform");

-- CreateIndex
CREATE INDEX "PixelConfig_shop_enabled_idx" ON "PixelConfig"("shop", "enabled");
