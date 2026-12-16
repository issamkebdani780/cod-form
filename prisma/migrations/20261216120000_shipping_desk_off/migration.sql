-- Stop desks the merchant switched off, per wilaya (JSON list of communes)
ALTER TABLE "ShippingRate" ADD COLUMN "deskOff" TEXT NOT NULL DEFAULT '';
