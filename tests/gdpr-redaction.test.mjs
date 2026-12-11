// customers/redact: once a buyer is redacted, the delivery company's sync must
// not write their name, phones, address or note back into our records.
import { describe, it } from "node:test";
import assert from "node:assert/strict";

globalThis.prismaGlobal = new Proxy({}, { get: () => new Proxy({}, { get: () => async () => null }) });

const { parcelChangesFor } = await import("../app/models/carrierOrders.server.js");
const { REDACTED_CUSTOMER_NAME, REDACTED_PHONE } = await import("../app/lib/orders.js");

const parcel = {
  tracking: "T1", client: "anouar", phone: "0654833050", phone_2: "0770112233",
  adresse: "Rue 1, Ouargla", commune: "Ouargla", wilaya_id: 30, montant: "5000",
  products: "Derby salviano",
};
const base = {
  trackingNumber: "T1", deliveryType: "home", address: "", commune: "Ouargla",
  wilayaCode: 30, total: 5000, productTitle: "Derby salviano", variantTitle: "",
  quantity: 1, upsellTitle: "", note: "", phone2: "",
};

describe("GDPR redaction and the carrier sync", () => {
  it("never restores a redacted buyer's personal data", () => {
    const redacted = { ...base, customerName: REDACTED_CUSTOMER_NAME, phone: REDACTED_PHONE };
    const changes = parcelChangesFor(redacted, parcel, { remarque: "call after 5pm" }) || {};
    for (const key of ["customerName", "phone", "phone2", "address", "note"]) {
      assert.equal(key in changes, false, `${key} must stay redacted`);
    }
  });

  it("still syncs those fields for a normal order", () => {
    const normal = { ...base, customerName: "someone", phone: "0550000000" };
    const changes = parcelChangesFor(normal, parcel);
    assert.equal(changes.customerName, "anouar");
    assert.equal(changes.phone, "0654833050");
    assert.equal(changes.phone2, "0770112233");
    assert.equal(changes.address, "Rue 1, Ouargla");
  });
});
