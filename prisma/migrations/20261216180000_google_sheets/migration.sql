-- Google Sheets export: the merchant's Google account and linked sheets
CREATE TABLE "GoogleSheets" (
    "shop" TEXT NOT NULL,
    "email" TEXT NOT NULL DEFAULT '',
    "refreshToken" TEXT NOT NULL DEFAULT '',
    "placedJson" TEXT NOT NULL DEFAULT '',
    "abandonedJson" TEXT NOT NULL DEFAULT '',
    "lastError" TEXT NOT NULL DEFAULT '',
    "lastErrorAt" TIMESTAMP(3),
    "lastSyncAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "GoogleSheets_pkey" PRIMARY KEY ("shop")
);

-- the row of each order in the merchant's sheet
ALTER TABLE "CodOrder" ADD COLUMN "sheetRange" TEXT NOT NULL DEFAULT '';
