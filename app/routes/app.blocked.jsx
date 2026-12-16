/* eslint-disable react/prop-types */
import { useEffect, useState } from "react";
import {
  useFetcher,
  useLoaderData,
  useRouteError,
  useSearchParams,
} from "react-router";
import { useAppBridge } from "@shopify/app-bridge-react";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { authenticate } from "../shopify.server";
import {
  BlockedError,
  addBlocked,
  listBlocked,
  removeBlocked,
} from "../models/blocked.server";
import {
  PSearchField,
  PSelect,
  PTextField,
} from "../components/PolarisControls";
import { PageIntro, SectionHeader } from "../components/ui";

function formatDate(date) {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "Africa/Algiers",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
}

export const loader = async ({ request }) => {
  const { session } = await authenticate.admin(request);
  const url = new URL(request.url);
  const q = url.searchParams.get("q") || "";
  const type = url.searchParams.get("type") || "";

  const result = await listBlocked({ shop: session.shop, q, type });
  return {
    items: result.items.map((item) => ({
      id: item.id,
      type: item.type,
      value: item.value,
      reason: item.reason,
      createdAt: formatDate(item.createdAt),
    })),
    counts: result.counts,
    filters: { q, type },
  };
};

export const action = async ({ request }) => {
  const { session } = await authenticate.admin(request);
  const form = await request.formData();
  const intent = String(form.get("intent") || "");

  if (intent === "add") {
    try {
      const entry = await addBlocked({
        shop: session.shop,
        type: String(form.get("type") || "phone"),
        value: String(form.get("value") || ""),
        reason: String(form.get("reason") || ""),
      });
      return {
        ok: true,
        intent,
        message: `Blocked ${entry.type === "ip" ? "IP" : "phone"} ${entry.value}`,
      };
    } catch (error) {
      if (error instanceof BlockedError) {
        return { ok: false, intent, error: error.message };
      }
      throw error;
    }
  }

  if (intent === "remove") {
    const removed = await removeBlocked({
      shop: session.shop,
      id: String(form.get("id") || ""),
    });
    if (!removed) return { ok: false, intent, error: "Entry not found." };
    return { ok: true, intent, message: "Removed from blocklist" };
  }

  return { ok: false, error: "Unsupported action" };
};

export default function BlockedPage() {
  const { items, counts, filters } = useLoaderData();
  const [searchParams, setSearchParams] = useSearchParams();
  const addFetcher = useFetcher();
  const removeFetcher = useFetcher();
  const shopify = useAppBridge();

  const [type, setType] = useState("phone");
  const [value, setValue] = useState("");
  const [reason, setReason] = useState("");
  const [searchInput, setSearchInput] = useState(filters.q);

  useEffect(() => {
    setSearchInput(filters.q);
  }, [filters.q]);

  useEffect(() => {
    const res = addFetcher.data;
    if (!res) return;
    if (res.ok) {
      shopify.toast.show(res.message);
      setValue("");
      setReason("");
    }
  }, [addFetcher.data, shopify]);

  useEffect(() => {
    const res = removeFetcher.data;
    if (res?.ok && res.message) shopify.toast.show(res.message);
    if (res && !res.ok && res.error) {
      shopify.toast.show(res.error, { isError: true });
    }
  }, [removeFetcher.data, shopify]);

  const setFilter = (patch) => {
    const next = new URLSearchParams(searchParams);
    Object.entries(patch).forEach(([k, v]) => {
      if (v) next.set(k, v);
      else next.delete(k);
    });
    setSearchParams(next);
  };

  const handleAdd = (e) => {
    e.preventDefault();
    addFetcher.submit(
      { intent: "add", type, value, reason },
      { method: "POST" },
    );
  };

  const adding = addFetcher.state !== "idle";

  return (
    <s-page heading="Anti-fraud & Blocklist">
      <s-section>
        <PageIntro icon="shield" tone="green" title="Built-in storefront protection is active">
          Your COD form automatically blocks duplicate orders from the same
          phone within 10 minutes, filters bot submissions with a hidden
          honeypot, and enforces rate limits per IP and shop. Add repeat fake
          buyers below to stop them permanently.
        </PageIntro>
      </s-section>

      <s-section>
        <SectionHeader icon="ban" tone="red" title="Block a phone number or IP" subtitle="Orders from it are refused on your storefront." />
        {addFetcher.data && !addFetcher.data.ok && (
          <s-box paddingBlockEnd="base">
            <s-banner tone="critical">{addFetcher.data.error}</s-banner>
          </s-box>
        )}

        <form onSubmit={handleAdd}>
          <s-grid
            gridTemplateColumns="repeat(auto-fit, minmax(min(100%, 200px), 1fr))"
            gap="base"
            alignItems="end"
          >
            <PSelect
              label="Block type"
              value={type}
              onChange={(val) => setType(val)}
            >
              <s-option value="phone">Phone number (DZ)</s-option>
              <s-option value="ip">IP address</s-option>
            </PSelect>

            <PTextField
              label={type === "phone" ? "Phone number" : "IP address"}
              value={value}
              placeholder={type === "phone" ? "0555 12 34 56" : "197.200.10.5"}
              onChange={(val) => setValue(val)}
            />

            <PTextField
              label="Reason (optional)"
              value={reason}
              placeholder="Fake order / refused delivery"
              onChange={(val) => setReason(val)}
            />

            <div>
              <s-button
                type="submit"
                variant="primary"
                loading={adding || undefined}
                disabled={adding || undefined}
              >
                Add to blocklist
              </s-button>
            </div>
          </s-grid>
        </form>
      </s-section>

      <s-section>
        <SectionHeader icon="shield" tone="gray" title="Blocked entries" subtitle="Phones and IPs that cannot order." />
        <s-stack
          direction="inline"
          gap="small"
          alignItems="center"
          justifyContent="space-between"
          paddingBlockEnd="base"
        >
          <s-stack direction="inline" gap="small">
            {[
              { key: "", label: `All (${counts.all})` },
              { key: "phone", label: `Phones (${counts.phone})` },
              { key: "ip", label: `IPs (${counts.ip})` },
            ].map((tab) => (
              <s-button
                key={tab.key || "all"}
                variant={filters.type === tab.key ? "primary" : "secondary"}
                onClick={() => setFilter({ type: tab.key })}
              >
                {tab.label}
              </s-button>
            ))}
          </s-stack>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              setFilter({ q: searchInput.trim() });
            }}
          >
            <s-stack direction="inline" gap="small" alignItems="center">
              <PSearchField
                label="Search blocked entries"
                labelAccessibilityVisibility="exclusive"
                placeholder="Search phone, IP or reason..."
                value={searchInput}
                onChange={(val) => setSearchInput(val)}
              />
              <s-button type="submit" variant="secondary">
                Search
              </s-button>
              {filters.q && (
                <s-button
                  variant="tertiary"
                  onClick={() => {
                    setSearchInput("");
                    setFilter({ q: "" });
                  }}
                >
                  Clear
                </s-button>
              )}
            </s-stack>
          </form>
        </s-stack>

        {items.length === 0 ? (
          <s-empty-state heading="No blocked customers yet">
            <s-paragraph>
              Blocked phone numbers and IPs cannot submit new COD orders from
              your storefront form. You can also block a customer in one click
              directly from the Orders page.
            </s-paragraph>
          </s-empty-state>
        ) : (
          <s-table>
            <s-table-header-row slot="header">
              <s-table-header>Type</s-table-header>
              <s-table-header>Value</s-table-header>
              <s-table-header>Reason</s-table-header>
              <s-table-header>Blocked on</s-table-header>
              <s-table-header format="numeric">Action</s-table-header>
            </s-table-header-row>
            <s-table-body>
              {items.map((item) => (
                <s-table-row key={item.id}>
                  <s-table-cell>
                    <s-badge tone={item.type === "phone" ? "critical" : "warning"}>
                      {item.type === "phone" ? "Phone" : "IP"}
                    </s-badge>
                  </s-table-cell>
                  <s-table-cell>
                    <s-text fontWeight="semibold">{item.value}</s-text>
                  </s-table-cell>
                  <s-table-cell>
                    <s-text color="subdued">{item.reason || "—"}</s-text>
                  </s-table-cell>
                  <s-table-cell>{item.createdAt}</s-table-cell>
                  <s-table-cell>
                    <s-button
                      variant="tertiary"
                      tone="critical"
                      onClick={() =>
                        removeFetcher.submit(
                          { intent: "remove", id: item.id },
                          { method: "POST" },
                        )
                      }
                    >
                      Unblock
                    </s-button>
                  </s-table-cell>
                </s-table-row>
              ))}
            </s-table-body>
          </s-table>
        )}
      </s-section>
    </s-page>
  );
}

export function ErrorBoundary() {
  return boundary.error(useRouteError());
}

export const headers = (headersArgs) => boundary.headers(headersArgs);
