// Publishes data to the storefront.
// Values are stored in app-data metafields on the app installation, and the
// theme app extension reads them in Liquid:
//   app.metafields.cod.config.value   (the default form template)
//   app.metafields.cod.rates.value    (shipping prices per wilaya)

async function publishMetafield(admin, key, value) {
  const idResponse = await admin.graphql(
    `#graphql
    query CodAppInstallation {
      currentAppInstallation {
        id
      }
    }`,
  );
  const idJson = await idResponse.json();
  const installationId = idJson.data.currentAppInstallation.id;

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
        metafields: [
          {
            ownerId: installationId,
            namespace: "cod",
            key,
            type: "multi_line_text_field",
            value: JSON.stringify(value),
          },
        ],
      },
    },
  );

  const json = await response.json();
  const errors = json.data?.metafieldsSet?.userErrors ?? [];
  if (errors.length > 0) {
    throw new Error(errors[0].message);
  }
}

export function publishConfig(admin, config) {
  return publishMetafield(admin, "config", config);
}

// rates: { "16": { home: 450, desk: 300 }, "12": { home: 900, desk: null } }
export function publishRates(admin, rates) {
  return publishMetafield(admin, "rates", rates);
}