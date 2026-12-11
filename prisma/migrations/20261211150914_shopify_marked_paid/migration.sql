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
    "discount" INTEGER NOT NULL DEFAULT 0,
    "upsellTitle" TEXT NOT NULL DEFAULT '',
    "total" INTEGER NOT NULL,
    "note" TEXT NOT NULL DEFAULT '',
    "carrier" TEXT NOT NULL DEFAULT '',
    "trackingNumber" TEXT NOT NULL DEFAULT '',
    "carrierStatus" TEXT NOT NULL DEFAULT '',
    "carrierValidated" BOOLEAN NOT NULL DEFAULT false,
    "labelPrinted" BOOLEAN NOT NULL DEFAULT false,
    "sentToCarrierAt" DATETIME,
    "lastSyncedAt" DATETIME,
    "phone2" TEXT NOT NULL DEFAULT '',
    "carrierFee" INTEGER NOT NULL DEFAULT 0,
    "carrierPaid" BOOLEAN NOT NULL DEFAULT false,
    "deliveredAt" DATETIME,
    "carrierUpdatedAt" DATETIME,
    "carrierLastEvent" TEXT NOT NULL DEFAULT '',
    "driverName" TEXT NOT NULL DEFAULT '',
    "driverPhone" TEXT NOT NULL DEFAULT '',
    "shopifyMarkedPaid" BOOLEAN NOT NULL DEFAULT false,
    "attribution" TEXT NOT NULL DEFAULT '',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
INSERT INTO "new_CodOrder" ("address", "attribution", "carrier", "carrierFee", "carrierLastEvent", "carrierPaid", "carrierStatus", "carrierUpdatedAt", "carrierValidated", "commune", "createdAt", "customerName", "deliveredAt", "deliveryType", "discount", "driverName", "driverPhone", "id", "labelPrinted", "lastSyncedAt", "note", "orderName", "phone", "phone2", "productTitle", "quantity", "sentToCarrierAt", "shipping", "shop", "shopifyOrderId", "status", "total", "trackingNumber", "upsellTitle", "variantTitle", "wilayaCode", "wilayaName") SELECT "address", "attribution", "carrier", "carrierFee", "carrierLastEvent", "carrierPaid", "carrierStatus", "carrierUpdatedAt", "carrierValidated", "commune", "createdAt", "customerName", "deliveredAt", "deliveryType", "discount", "driverName", "driverPhone", "id", "labelPrinted", "lastSyncedAt", "note", "orderName", "phone", "phone2", "productTitle", "quantity", "sentToCarrierAt", "shipping", "shop", "shopifyOrderId", "status", "total", "trackingNumber", "upsellTitle", "variantTitle", "wilayaCode", "wilayaName" FROM "CodOrder";
DROP TABLE "CodOrder";
ALTER TABLE "new_CodOrder" RENAME TO "CodOrder";
CREATE INDEX "CodOrder_shop_createdAt_idx" ON "CodOrder"("shop", "createdAt");
CREATE INDEX "CodOrder_shop_status_idx" ON "CodOrder"("shop", "status");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
