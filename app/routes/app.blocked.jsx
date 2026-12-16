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
import { PageIntro, SectionHeader, Segmented } from "../components/ui";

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
        <PageIntro title="Built-in storefront protection is active">
          Your COD form automatically blocks duplicate orders from the same
          phone within 10 minutes, filters bot submissions with a hidden
          honeypot, and enforces rate limits per IP and shop. Add repeat fake
          buyers below to stop them permanently.
        </PageIntro>
      </s-section>

      <s-section>
        <SectionHeader title="Block a phone number or IP" subtitle="Orders from it are refused on your storefront." />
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
        <SectionHeader title="Blocked entries" subtitle="Phones and IPs that cannot order." />
        <div className="ct-split" style={{ marginBottom: 16 }}>
          <Segmented
            label="Blocked type"
            value={filters.type || ""}
            onChange={(key) => setFilter({ type: key })}
            options={[
              { value: "", label: "All", count: counts.all },
              { value: "phone", label: "Phones", count: counts.phone },
              { value: "ip", label: "IPs", count: counts.ip },
            ]}
          />

          <form
            onSubmit={(e) => {
              e.preventDefault();
              setFilter({ q: searchInput.trim() });
            }}
            style={{ display: "flex", gap: 8, alignItems: "center", flex: "1 1 260px", maxWidth: 480 }}
          >
            <div style={{ flex: 1, minWidth: 0 }}>
              <PSearchField
                label="Search blocked entries"
                labelAccessibilityVisibility="exclusive"
                placeholder="Search phone, IP or reason..."
                value={searchInput}
                onChange={(val) => setSearchInput(val)}
              />
            </div>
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
          </form>
        </div>

        {items.length === 0 ? (
          <s-empty-state heading="No blocked customers yet">
            <s-paragraph>
              Blocked phone numbers and IPs cannot submit new COD orders from
              your storefront form. You can also block a customer in one click
              directly from the Orders page.
            </s-paragraph>
          </s-empty-state>
        ) : (
          <>
          <div className="ct-hide-phone">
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
          </div>

          {/* phones: Polaris folds its table into stacked blocks, so one row
              per entry instead */}
          <ul className="ct-show-phone ct-rows">
            {items.map((item) => (
              <li key={item.id} className="ct-row">
                <div className="ct-row__main">
                  <div className="ct-row__title">
                    <s-badge tone={item.type === "phone" ? "critical" : "warning"}>
                      {item.type === "phone" ? "Phone" : "IP"}
                    </s-badge>
                    <span className="ct-row__value">{item.value}</span>
                  </div>
                  <div className="ct-row__sub">
                    {[item.reason, item.createdAt].filter(Boolean).join(" · ")}
                  </div>
                </div>
                <s-button
                  variant="tertiary"
                  tone="critical"
                  accessibilityLabel={`Unblock ${item.value}`}
                  onClick={() =>
                    removeFetcher.submit(
                      { intent: "remove", id: item.id },
                      { method: "POST" },
                    )
                  }
                >
                  Unblock
                </s-button>
              </li>
            ))}
          </ul>
          </>
        )}
      </s-section>
    </s-page>
  );
}

export function ErrorBoundary() {
  return boundary.error(useRouteError());
}

export const headers = (headersArgs) => boundary.headers(headersArgs);
