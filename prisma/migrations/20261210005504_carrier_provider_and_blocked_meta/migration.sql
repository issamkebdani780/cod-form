-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_Blocked" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "shop" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "reason" TEXT NOT NULL DEFAULT '',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
INSERT INTO "new_Blocked" ("id", "shop", "type", "value") SELECT "id", "shop", "type", "value" FROM "Blocked";
DROP TABLE "Blocked";
ALTER TABLE "new_Blocked" RENAME TO "Blocked";
CREATE INDEX "Blocked_shop_createdAt_idx" ON "Blocked"("shop", "createdAt");
CREATE UNIQUE INDEX "Blocked_shop_type_value_key" ON "Blocked"("shop", "type", "value");
CREATE TABLE "new_Carrier" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "shop" TEXT NOT NULL,
    "provider" TEXT NOT NULL DEFAULT 'ecotrack',
    "name" TEXT NOT NULL,
    "baseUrl" TEXT NOT NULL,
    "tokenCipher" TEXT NOT NULL,
    "tokenHint" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'connected',
    "lastSyncAt" DATETIME,
    "syncError" TEXT NOT NULL DEFAULT '',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);
INSERT INTO "new_Carrier" ("baseUrl", "createdAt", "id", "lastSyncAt", "name", "shop", "status", "syncError", "tokenCipher", "tokenHint", "updatedAt") SELECT "baseUrl", "createdAt", "id", "lastSyncAt", "name", "shop", "status", "syncError", "tokenCipher", "tokenHint", "updatedAt" FROM "Carrier";
DROP TABLE "Carrier";
ALTER TABLE "new_Carrier" RENAME TO "Carrier";
CREATE UNIQUE INDEX "Carrier_shop_key" ON "Carrier"("shop");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
