// Publishes the default form template to the storefront.
// The config is stored in an app-data metafield on the app installation,
// and the theme app extension reads it with: app.metafields.cod.config.value

export async function publishConfig(admin, config) {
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
    mutation CodPublishConfig($metafields: [MetafieldsSetInput!]!) {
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
            key: "config",
            type: "multi_line_text_field",
            value: JSON.stringify(config),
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