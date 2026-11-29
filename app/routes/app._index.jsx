import { useFetcher, useLoaderData } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { authenticate } from "../shopify.server";
import {
  createTemplate,
  ensureDefaultTemplate,
  listTemplates,
} from "../models/template.server";

export const loader = async ({ request }) => {
  const { session } = await authenticate.admin(request);
  await ensureDefaultTemplate(session.shop);
  const templates = await listTemplates(session.shop);
  return {
    templates: templates.map((t) => ({
      id: t.id,
      name: t.name,
      isDefault: t.isDefault,
      updatedAt: t.updatedAt.toISOString().slice(0, 10),
    })),
  };
};

export const action = async ({ request }) => {
  const { session, redirect } = await authenticate.admin(request);
  const t = await createTemplate(session.shop, "New template");
  return redirect(`/app/templates/${t.id}`);
};

export default function Index() {
  const { templates } = useLoaderData();
  const fetcher = useFetcher();

  return (
    <s-page heading="Form templates">
      <s-button
        slot="primary-action"
        onClick={() => fetcher.submit({}, { method: "POST" })}
      >
        Create template
      </s-button>

      <s-section heading="Your templates">
        <s-stack direction="block" gap="base">
          {templates.map((t) => (
            <s-box
              key={t.id}
              padding="base"
              borderWidth="base"
              borderRadius="base"
            >
              <s-stack
                direction="inline"
                gap="base"
                alignItems="center"
                justifyContent="space-between"
              >
                <s-stack direction="inline" gap="small" alignItems="center">
                  <s-link href={`/app/templates/${t.id}`}>{t.name}</s-link>
                  {t.isDefault && <s-badge tone="success">Default</s-badge>}
                </s-stack>
                <s-text>Updated {t.updatedAt}</s-text>
              </s-stack>
            </s-box>
          ))}
        </s-stack>
      </s-section>
    </s-page>
  );
}

export const headers = (headersArgs) => {
  return boundary.headers(headersArgs);
};