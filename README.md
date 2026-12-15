# CODTrack (`cod-form`) — Shopify Cash-on-Delivery App

CODTrack is an embedded Shopify app for Cash-on-Delivery (COD) merchants (tailored for Algeria / MENA 58-wilaya commerce). It provides a visual COD form builder, storefront theme app extension, smart offers & upsells, order management with Ecotrack carrier integration, wilaya/commune shipping rates, multi-platform pixel + CAPI tracking, and anti-fraud blocking.

## Tech Stack

- **Framework:** React Router v7 + Shopify App React Router (`@shopify/shopify-app-react-router`)
- **Admin UI:** Shopify App Bridge v4 + Polaris Web Components (`<s-page>`, `<s-section>`, wrapped via `app/components/PolarisControls.jsx`)
- **Database:** Prisma ORM + PostgreSQL (`prisma/schema.prisma`)
- **Storefront:** Shopify Theme App Extension (`extensions/cod-form-block/`) fed by Shopify App-Data Metafields (`app.metafields.cod.*`) and App Proxy (`/apps/cod/*`)
- **Testing:** Node.js built-in test runner (`npm test`), ESLint (`npm run lint`), TypeScript (`npm run typecheck`)

## Development Commands

```bash
npm run dev        # Start Shopify CLI dev server & tunnel
npm run build      # Build React Router app
npm test           # Run unit & integration test suite
npm run lint       # Run ESLint
npm run typecheck  # Run react-router typegen + tsc --noEmit
```

---

## System Architecture & Page-by-Page Behavior

> This section is maintained page-by-page as each admin module and its backend/storefront flow is audited.

| # | Page / Module | Route(s) | Audit Status |
| --- | --- | --- | --- |
| 1 | **COD Form Builder** | `/app/builder`, `/app/templates/:id` | Verified & Hardened |
| 2 | Home Dashboard | `/app` | Pending |
| 3 | Smart Offers & Upsells | `/app/offers` | Pending |
| 4 | Orders & Carrier Sync | `/app/orders`, `/app/orders/:id` | Pending |
| 5 | Shipping & Delivery | `/app/shipping` | Pending |
| 6 | Pixels & Tracking (CAPI) | `/app/pixels` | Pending |
| 7 | Anti-Fraud / Blocked | `/app/blocked` | Pending |

---

## 1. COD Form Builder

### Files Involved

- **Routes:**
  - `app/routes/app.builder.jsx` — Entry route; authenticates the merchant, ensures a default template exists via `ensureDefaultTemplate(shop)`, and redirects to `/app/templates/:id`.
  - `app/routes/app.templates.$id.jsx` — Main visual builder page (loader, action, state management, tabs, reset confirmation modal, App Bridge save bar).
- **UI Components:**
  - `app/components/builder/PresetsPicker.jsx` — 4 one-click design preset cards.
  - `app/components/builder/FieldEditorCard.jsx` — Expandable editor card for each built-in and custom form field.
  - `app/components/builder/LiveFormPreview.jsx` — Sticky live preview of the storefront form (also reused by Smart Offers).
  - `app/components/PolarisControls.jsx` — React 18 event/property wrappers for Polaris Web Components.
  - `app/components/ConfirmModal.jsx` — Confirmation dialog used for destructive resets.
- **Shared Schema & Defaults:**
  - `app/lib/defaultConfig.js` — Schema v2 defaults, `LANGUAGE_DEFAULTS` (`ar`, `fr`, `en`), `DESIGN_PRESETS`, `CUSTOM_FIELD_TYPES`, `MAX_CUSTOM_FIELDS` (`8`), and helper builders (`buildDefaultConfig`, `buildDefaultElements`, `createCustomField`, `isCustomElement`).
- **Backend & Persistence:**
  - `app/models/template.server.js` — `normalizeConfig`, `ensureDefaultTemplate`, `getTemplate`, `listTemplates`, `createTemplate`, `saveTemplate`.
  - `app/models/publish.server.js` — `publishConfig(admin, config)` writes JSON to the Shopify app installation metafield `app.metafields.cod.config` (`multi_line_text_field`).
  - `prisma/schema.prisma` — `FormTemplate` (`id`, `shop`, `name`, `isDefault`, `config` JSON string, `updatedAt`).
- **Storefront & Order Integration:**
  - `extensions/cod-form-block/blocks/cod_form.liquid` — Reads `app.metafields.cod.config.value` and passes it in `data-config` on `.cod-form-root`.
  - `extensions/cod-form-block/assets/cod-form.js` & `cod-form.css` — Renders the inline/popup COD form, applies CSS custom properties, validates visible/required fields, handles custom fields (including client-side image resizing to JPEG), submits to `/apps/cod/submit`, and executes post-purchase Thank You behavior.
  - `app/models/order.server.js` — Reads the shop's default `FormTemplate` (`templateFieldsOf`) so server-side validation of `name`, `phone`, `wilaya`, `commune`, and custom `image` uploads matches the merchant's visibility and required settings.

### Frontend Behavior

The builder uses a two-column layout: **configuration tabs on the left** and a **sticky Live Storefront Preview on the right**.

1. **Dirty-State Tracking & Saving:**
   - Compares `JSON.stringify(config)` against `savedSnapshot`.
   - When dirty, displays the App Bridge `<ui-save-bar>` (Save & Publish / Discard), enables the primary **Save & Publish** button, and attaches a `beforeunload` warning.
   - **Discard** restores `config` from `savedSnapshot`.
   - **Save & Publish** posts `{ name, config }` via `useFetcher()` (`POST` to `/app/templates/:id`) and displays a success or error toast.

2. **Tab 1 — Presets & Layout:**
   - **1-Click Design Presets:** *Bold Conversion* (emerald CTA + pulse), *Clean Modern* (slate + dark CTA), *Minimal Luxury* (monochrome sharp card), and *Dark Express* (dark surface + emerald CTA). Clicking a preset merges its `design` properties into `config.design`.
   - **Display Mode (`appearance`):** `direct` (inline form on product page) or `popup` (Buy trigger button opening a modal dialog).
   - **Form Language (`language`):** `ar` (RTL), `fr` (LTR), or `en` (LTR). Switching language updates direction and built-in storefront strings without overwriting custom copy; clicking **Apply default copy for [Language]** replaces heading, subtitle, built-in field labels/placeholders, submit button label, trust badges, and confirmation text with `LANGUAGE_DEFAULTS[lang]`.
   - **Copy fields:** Form heading (`title`), Form subtitle (`subtitle`), and Submit button label (`button.text`).

3. **Tab 2 — Fields (`FieldEditorCard`):**
   - **Built-in fields:** `name`, `phone`, `wilaya`, `commune`, `delivery`, `variant`, `quantity`, plus an initial hidden custom field (`custom`).
   - **Controls per field:** Expand/collapse editor, Show/Hide toggle (`visible`), Move Up/Down reordering (`↑`/`↓`), Label editing, Placeholder editing (for carrier core fields and placeholder-capable custom types), and `Require customer answer` (`required`) for carrier core fields (`name`, `phone`, `wilaya`, `commune`) and custom fields.
   - **Hidden carrier-core notice:** Hiding `name`, `phone`, `wilaya`, or `commune` displays an inline note reminding the merchant that Ecotrack parcel uploads require those details later on the Orders page.
   - **Custom fields:** Merchants can add up to `MAX_CUSTOM_FIELDS = 8` custom fields (IDs `custom` and `custom_<timestamp>_<rand>`) and delete them. Supported types:
     - `text` (Short text)
     - `textarea` (Long text)
     - `number` (Number — validated via regex on storefront)
     - `select` (Dropdown list — up to 20 deduplicated options, max 80 chars each)
     - `radio` (Radio choices)
     - `checkboxes` (Multiple checkboxes)
     - `checkbox` (Single Yes/No checkbox)
     - `image` (Photo upload — JPG/PNG/WEBP, resized client-side up to 1280px JPEG and stored in `Upload` table upon order creation)

4. **Tab 3 — Styling:**
   - **Color pickers (7):** Card background (`bg`), Field background (`fieldBg`), Text color (`textColor`), Accent color (`accentColor`), Border color (`borderColor`), CTA button color (`buttonColor`), CTA text color (`buttonTextColor`).
   - **Sliders (4):** Card corner radius (`0–24px`), Field corner radius (`0–20px`), Field height (`40–60px`), Card shadow depth (`0–6`).
   - **Submit button animation:** `none`, `pulse`, or `shake` (respects `prefers-reduced-motion`).

5. **Tab 4 — Conversion:**
   - **Order summary card:** Master toggle (`summary.enabled`), product thumbnail/title/variant strip (`summary.showProduct`), and live shipping cost row (`summary.showShipping`).
   - **Sticky mobile buy bar:** Toggle (`stickyBar.enabled`) + optional custom CTA text (`stickyBar.text`, falls back to main submit button text). On storefront mobile viewports (`< 768px`), pins to bottom and scrolls to the inline form or opens the popup modal.
   - **Trust badges:** Toggle (`trustBadges.enabled`) + textarea for up to 3 badges (max 48 chars each) rendered beneath the CTA button.

6. **Tab 5 — Thank You (Post-Purchase Behavior):**
   - `message` — Replaces form with a rich confirmation card displaying the order reference (`#1001`) and `thankYou.text`.
   - `page` — Waits `600ms` (allowing browser tracking pixels to finish firing) then redirects to `thankYou.pageUrl` (falls back to confirmation card if empty).
   - `whatsapp` — Waits `600ms` then redirects to `https://wa.me/<digits>?text=<orderName>`.

7. **Scoped Resets (`ConfirmModal`):**
   - Section-level resets (**Reset fields**, **Reset styling**, **Reset conversion**, **Reset Thank You**) and global **Reset to default** (preserving current language). All resets require modal confirmation and only persist once the merchant clicks **Save & Publish**.

### Backend & Storefront Data Flow

1. **Load (`GET /app/templates/:id`):**
   - Authenticates admin session and loads `FormTemplate` scoped by `(id, shop)` (returns `404` if missing).
   - `normalizeConfig()` upgrades legacy v1 configs to `schemaVersion: 2`: drops removed legacy built-ins (`address`, `note`), inserts missing built-ins in default order, preserves up to 8 custom fields with sanitized types/options, maps removed `thankYou.mode === "shopify"` to `"message"`, and merges missing `design`/`summary`/`stickyBar`/`trustBadges`/`thankYou` keys from `defaultConfig`.
2. **Save & Publish (`POST /app/templates/:id`):**
   - Parses `name` (max 80 chars) and JSON `config` from form data (rejecting non-object/array payloads).
   - Validates `thankYou.pageUrl` when `mode === "page"` (must be empty, `https://`, `http://`, or single-slash relative `/path`).
   - Normalizes via `normalizeConfig(config)` before saving to `FormTemplate` (`saveTemplate`), returning an error if no matching shop template was updated.
   - If `saved.isDefault` is true, publishes `toPublishedConfig(normalized)` (stripping admin-only `optionsText` and enforcing Shopify's 60 KB metafield byte limit + GraphQL error checks) to `currentAppInstallation` metafield `cod.config` (`multi_line_text_field`). If publishing fails, returns `{ ok: false, error }` while keeping the DB save and leaving the UI dirty so the merchant can retry publishing.
3. **Storefront Rendering (`cod_form.liquid` + `cod-form.js`):**
   - Liquid injects `app.metafields.cod.config.value` into `data-config` (escaped) alongside product variants, options, shipping rates, locations, pixels, and smart offers.
   - `cod-form.js` maps `config.design` onto CSS custom properties (`--cod-*`, including brand-colored focus rings and pulse animations), renders visible fields in configured order interleaved with Smart Offer slots, skips `commune` automatically if `wilaya` is hidden, keeps the sticky mobile CTA bar synced with initial offers/totals (and hidden after checkout completion), validates inputs client-side, posts to `/apps/cod/submit`, emits `cod:form_view`, `cod:checkout_start`, and `cod:order_created` events for `cod-pixels.js`, and safely executes the configured `thankYou` action (falling back to the confirmation card on empty/unsafe redirect URLs or non-numeric WhatsApp inputs).
