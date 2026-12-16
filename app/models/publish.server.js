// Publishes data to the storefront.
// Values are stored in app-data metafields on the app installation, and the
// theme app extension reads them in Liquid:
//   app.metafields.cod.config.value     the default form
//   app.metafields.cod.shipping.value   delivery settings and prices per wilaya
//   app.metafields.cod.locations.value  wilayas, communes and stop desks
import { scriptSafeJson } from "../lib/shippingRules";

// text metafields are limited to 64 KB
const MAX_BYTES = 60000;

async function installationId(admin) {
  const response = await admin.graphql(
    `#graphql
    query CodAppInstallation {
      currentAppInstallation {
        id
      }
    }`,
  );
  const json = await response.json();
  if (Array.isArray(json.errors) && json.errors.length > 0) {
    throw new Error(json.errors[0].message || "Shopify GraphQL error");
  }
  const id = json.data?.currentAppInstallation?.id;
  if (!id) throw new Error("Could not resolve Shopify app installation");
  return id;
}

async function setMetafields(admin, entries) {
  const ownerId = await installationId(admin);
  const response = await admin.graphql(
    `#graphql
    mutation CodPublish($metafields: [MetafieldsSetInput!]!) {
      metafieldsSet(metafields: $metafields) {
        metafields {
          id
        }
        userErrors {
          field
          message
        }
      }
    }`,
    {
      variables: {
        metafields: entries.map(({ key, value }) => ({
          ownerId,
          namespace: "cod",
          key,
          type: "multi_line_text_field",
          value,
        })),
      },
    },
  );
  const json = await response.json();
  if (Array.isArray(json.errors) && json.errors.length > 0) {
    throw new Error(json.errors[0].message || "Shopify GraphQL error");
  }
  const errors = json.data?.metafieldsSet?.userErrors ?? [];
  if (errors.length > 0) throw new Error(errors[0].message);
}

async function deleteMetafields(admin, keys) {
  const ownerId = await installationId(admin);
  await admin.graphql(
    `#graphql
    mutation CodUnpublish($metafields: [MetafieldIdentifierInput!]!) {
      metafieldsDelete(metafields: $metafields) {
        deletedMetafields {
          key
        }
        userErrors {
          message
        }
      }
    }`,
    {
      variables: {
        metafields: keys.map((key) => ({ ownerId, namespace: "cod", key })),
      },
    },
  );
}

export function configTooLarge(config) {
  return Buffer.byteLength(JSON.stringify(config), "utf8") > MAX_BYTES;
}

export async function publishConfig(admin, config) {
  if (configTooLarge(config)) {
    throw new Error("Form configuration is too large to publish to the storefront.");
  }
  return setMetafields(admin, [{ key: "config", value: JSON.stringify(config) }]);
}

// What the storefront uses right now for one of our keys (the raw metafield
// value), or null when nothing is published under it.
async function readPublished(admin, key) {
  const response = await admin.graphql(
    `#graphql
    query CodPublishedValue($key: String!) {
      currentAppInstallation {
        metafield(namespace: "cod", key: $key) {
          value
        }
      }
    }`,
    { variables: { key } },
  );
  const json = await response.json();
  if (Array.isArray(json.errors) && json.errors.length > 0) {
    throw new Error(json.errors[0].message || "Shopify GraphQL error");
  }
  return json.data?.currentAppInstallation?.metafield?.value ?? null;
}

export function readPublishedConfig(admin) {
  return readPublished(admin, "config");
}

export function readPublishedOffers(admin) {
  return readPublished(admin, "offers");
}

export function readPublishedShipping(admin) {
  return readPublished(admin, "shipping");
}

// shipping: { mode, labels, rates }   locations: [{ code, name, communes, desk }]
export async function publishShipping(admin, { shipping, locations }) {
  const entries = [{ key: "shipping", value: scriptSafeJson(shipping) }];
  const hasLocations = Array.isArray(locations) && locations.length > 0;
  if (hasLocations) {
    const value = scriptSafeJson(locations);
    if (Buffer.byteLength(value, "utf8") > MAX_BYTES) {
      throw new Error(
        "The list of communes is too large to publish to the storefront.",
      );
    }
    entries.push({ key: "locations", value });
  }
  await setMetafields(admin, entries);
  if (!hasLocations) await deleteMetafields(admin, ["locations"]);
}

// back to "nothing configured": the form uses its built-in list and free delivery
export function clearShipping(admin) {
  return deleteMetafields(admin, ["shipping", "locations"]);
}

// Publishes ONLY public non-secret pixel IDs & event flags to app.metafields.cod.pixels
export async function publishPixels(admin, pixels) {
  if (!Array.isArray(pixels) || pixels.length === 0) {
    await deleteMetafields(admin, ["pixels"]);
    return;
  }
  await setMetafields(admin, [
    { key: "pixels", value: scriptSafeJson(pixels) },
  ]);
}

// Publishes Smart Offers (quantity breaks, upsell order bump, active promo rules)
export async function publishOffers(admin, offers) {
  if (!offers) {
    await deleteMetafields(admin, ["offers"]);
    return;
  }
  await setMetafields(admin, [
    { key: "offers", value: scriptSafeJson(offers) },
  ]);
}
