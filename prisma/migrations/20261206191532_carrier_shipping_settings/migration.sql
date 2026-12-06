-- CreateTable
CREATE TABLE "Carrier" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "shop" TEXT NOT NULL,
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

-- CreateTable
CREATE TABLE "CarrierData" (
    "shop" TEXT NOT NULL PRIMARY KEY,
    "locations" TEXT NOT NULL,
    "fees" TEXT NOT NULL,
    "desks" TEXT NOT NULL,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "ShippingSettings" (
    "shop" TEXT NOT NULL PRIMARY KEY,
    "mode" TEXT NOT NULL DEFAULT 'province',
    "homeEnabled" BOOLEAN NOT NULL DEFAULT true,
    "deskEnabled" BOOLEAN NOT NULL DEFAULT true,
    "homeLabel" TEXT NOT NULL DEFAULT '',
    "deskLabel" TEXT NOT NULL DEFAULT ''
);

-- CreateIndex
CREATE UNIQUE INDEX "Carrier_shop_key" ON "Carrier"("shop");
