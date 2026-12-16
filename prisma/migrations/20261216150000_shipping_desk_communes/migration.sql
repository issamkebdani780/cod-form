-- The communes the merchant chose as stop desks, per wilaya (JSON list, "" = not chosen)
ALTER TABLE "ShippingRate" ADD COLUMN "deskCommunes" TEXT NOT NULL DEFAULT '';
