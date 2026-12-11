-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateTable
CREATE TABLE "Session" (
    "id" TEXT NOT NULL,
    "shop" TEXT NOT NULL,
    "state" TEXT NOT NULL,
    "isOnline" BOOLEAN NOT NULL DEFAULT false,
    "scope" TEXT,
    "expires" TIMESTAMP(3),
    "accessToken" TEXT NOT NULL,
    "userId" BIGINT,
    "firstName" TEXT,
    "lastName" TEXT,
    "email" TEXT,
    "accountOwner" BOOLEAN NOT NULL DEFAULT false,
    "locale" TEXT,
    "collaborator" BOOLEAN DEFAULT false,
    "emailVerified" BOOLEAN DEFAULT false,
    "refreshToken" TEXT,
    "refreshTokenExpires" TIMESTAMP(3),

    CONSTRAINT "Session_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FormTemplate" (
    "id" TEXT NOT NULL,
    "shop" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "config" TEXT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FormTemplate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TemplateProduct" (
    "id" TEXT NOT NULL,
    "shop" TEXT NOT NULL,
    "templateId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,

    CONSTRAINT "TemplateProduct_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ShippingRate" (
    "id" TEXT NOT NULL,
    "shop" TEXT NOT NULL,
    "wilayaCode" INTEGER NOT NULL,
    "homePrice" INTEGER NOT NULL,
    "deskPrice" INTEGER NOT NULL,

    CONSTRAINT "ShippingRate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CodOrder" (
    "id" TEXT NOT NULL,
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
    "sentToCarrierAt" TIMESTAMP(3),
    "lastSyncedAt" TIMESTAMP(3),
    "phone2" TEXT NOT NULL DEFAULT '',
    "carrierFee" INTEGER NOT NULL DEFAULT 0,
    "carrierPaid" BOOLEAN NOT NULL DEFAULT false,
    "deliveredAt" TIMESTAMP(3),
    "carrierUpdatedAt" TIMESTAMP(3),
    "carrierLastEvent" TEXT NOT NULL DEFAULT '',
    "driverName" TEXT NOT NULL DEFAULT '',
    "driverPhone" TEXT NOT NULL DEFAULT '',
    "shopifyMarkedPaid" BOOLEAN NOT NULL DEFAULT false,
    "attribution" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CodOrder_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Blocked" (
    "id" TEXT NOT NULL,
    "shop" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "reason" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Blocked_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Upload" (
    "id" TEXT NOT NULL,
    "shop" TEXT NOT NULL,
    "token" TEXT NOT NULL,
    "mime" TEXT NOT NULL,
    "data" BYTEA NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Upload_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Carrier" (
    "id" TEXT NOT NULL,
    "shop" TEXT NOT NULL,
    "provider" TEXT NOT NULL DEFAULT 'ecotrack',
    "name" TEXT NOT NULL,
    "baseUrl" TEXT NOT NULL,
    "tokenCipher" TEXT NOT NULL,
    "tokenHint" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'connected',
    "lastSyncAt" TIMESTAMP(3),
    "syncError" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Carrier_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CarrierData" (
    "shop" TEXT NOT NULL,
    "locations" TEXT NOT NULL,
    "fees" TEXT NOT NULL,
    "desks" TEXT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CarrierData_pkey" PRIMARY KEY ("shop")
);

-- CreateTable
CREATE TABLE "ShippingSettings" (
    "shop" TEXT NOT NULL,
    "mode" TEXT NOT NULL DEFAULT 'province',
    "homeEnabled" BOOLEAN NOT NULL DEFAULT true,
    "deskEnabled" BOOLEAN NOT NULL DEFAULT true,
    "homeLabel" TEXT NOT NULL DEFAULT '',
    "deskLabel" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "ShippingSettings_pkey" PRIMARY KEY ("shop")
);

-- CreateTable
CREATE TABLE "PixelConfig" (
    "id" TEXT NOT NULL,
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
    "lastEventAt" TIMESTAMP(3),
    "lastError" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PixelConfig_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OfferSettings" (
    "shop" TEXT NOT NULL,
    "quantityOffersJson" TEXT NOT NULL DEFAULT '{}',
    "upsellJson" TEXT NOT NULL DEFAULT '{}',
    "promoCodesJson" TEXT NOT NULL DEFAULT '{}',
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OfferSettings_pkey" PRIMARY KEY ("shop")
);

-- CreateIndex
CREATE INDEX "FormTemplate_shop_idx" ON "FormTemplate"("shop");

-- CreateIndex
CREATE UNIQUE INDEX "TemplateProduct_shop_productId_key" ON "TemplateProduct"("shop", "productId");

-- CreateIndex
CREATE UNIQUE INDEX "ShippingRate_shop_wilayaCode_key" ON "ShippingRate"("shop", "wilayaCode");

-- CreateIndex
CREATE INDEX "CodOrder_shop_createdAt_idx" ON "CodOrder"("shop", "createdAt");

-- CreateIndex
CREATE INDEX "CodOrder_shop_status_idx" ON "CodOrder"("shop", "status");

-- CreateIndex
CREATE INDEX "Blocked_shop_createdAt_idx" ON "Blocked"("shop", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "Blocked_shop_type_value_key" ON "Blocked"("shop", "type", "value");

-- CreateIndex
CREATE UNIQUE INDEX "Upload_token_key" ON "Upload"("token");

-- CreateIndex
CREATE INDEX "Upload_shop_idx" ON "Upload"("shop");

-- CreateIndex
CREATE UNIQUE INDEX "Carrier_shop_key" ON "Carrier"("shop");

-- CreateIndex
CREATE INDEX "PixelConfig_shop_platform_idx" ON "PixelConfig"("shop", "platform");

-- CreateIndex
CREATE INDEX "PixelConfig_shop_enabled_idx" ON "PixelConfig"("shop", "enabled");

