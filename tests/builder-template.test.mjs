import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  builderConfigProblem,
  defaultConfig,
  isSafeRedirectUrl,
  isValidWhatsappNumber,
} from "../app/lib/defaultConfig.js";
import {
  normalizeConfig,
  publishStatus,
  toPublishedConfig,
} from "../app/models/template.server.js";
import {
  configTooLarge,
  publishConfig,
  readPublishedConfig,
} from "../app/models/publish.server.js";

const customChoice = (patch) => ({
  id: "custom_1",
  type: "radio",
  label: "Gift wrap",
  options: [],
  required: true,
  visible: true,
  ...patch,
});

describe("Builder save validation (builderConfigProblem)", () => {
  it("accepts the default config", () => {
    assert.equal(builderConfigProblem(defaultConfig), "");
  });

  it("requires a safe, non-empty URL in Thank You page mode", () => {
    const page = (pageUrl) => ({ ...defaultConfig, thankYou: { mode: "page", pageUrl } });
    assert.match(builderConfigProblem(page("")), /Enter the Thank You page URL/);
    assert.match(builderConfigProblem(page("   ")), /Enter the Thank You page URL/);
    assert.match(builderConfigProblem(page("javascript:alert(1)")), /must start with/);
    assert.equal(builderConfigProblem(page("/pages/merci")), "");
    // an empty URL is fine when another mode is selected
    assert.equal(builderConfigProblem({ ...defaultConfig, thankYou: { mode: "message", pageUrl: "" } }), "");
  });

  it("requires an international WhatsApp number in WhatsApp mode", () => {
    assert.equal(isValidWhatsappNumber("+213780392055"), true);
    assert.equal(isValidWhatsappNumber("213 780 39 20 55"), true);
    assert.equal(isValidWhatsappNumber("0780392055"), false);
    assert.equal(isValidWhatsappNumber("00213780392055"), false);
    assert.equal(isValidWhatsappNumber(""), false);
    assert.equal(isValidWhatsappNumber("+21"), false);
    const wa = (whatsappNumber) => ({ ...defaultConfig, thankYou: { mode: "whatsapp", whatsappNumber } });
    assert.match(builderConfigProblem(wa("0780392055")), /international format/);
    assert.equal(builderConfigProblem(wa("+213780392055")), "");
  });

  it("refuses a visible, required choice field with no choices", () => {
    const withField = (field) => ({ ...defaultConfig, elements: [...defaultConfig.elements, field] });
    assert.match(builderConfigProblem(withField(customChoice())), /"Gift wrap" is required but has no choices/);
    assert.match(builderConfigProblem(withField(customChoice({ type: "select", options: [" ", ""] }))), /no choices/);
    assert.equal(builderConfigProblem(withField(customChoice({ options: ["Yes"] }))), "");
    assert.equal(builderConfigProblem(withField(customChoice({ required: false }))), "");
    assert.equal(builderConfigProblem(withField(customChoice({ visible: false }))), "");
    assert.equal(builderConfigProblem(withField(customChoice({ type: "text" }))), "");
  });
});

describe("Builder publish status", () => {
  const saved = normalizeConfig({ ...defaultConfig, title: "Hello" });

  it("is 'never' when nothing is published", () => {
    assert.equal(publishStatus(saved, null), "never");
    assert.equal(publishStatus(saved, ""), "never");
  });

  it("is 'live' when the storefront has the same config, whatever the key order", () => {
    const value = JSON.stringify(toPublishedConfig(saved));
    assert.equal(publishStatus(saved, value), "live");
    const reordered = Object.fromEntries(Object.entries(JSON.parse(value)).reverse());
    assert.equal(publishStatus(saved, JSON.stringify(reordered)), "live");
    // normalizing again does not change anything (the loader normalizes the DB row)
    assert.equal(publishStatus(normalizeConfig(saved), value), "live");
  });

  it("is 'stale' when the storefront has another version or junk", () => {
    const older = JSON.stringify(toPublishedConfig({ ...defaultConfig, title: "Old" }));
    assert.equal(publishStatus(saved, older), "stale");
    assert.equal(publishStatus(saved, "{not json"), "stale");
  });

  it("readPublishedConfig returns the metafield value, null when unset, and throws on GraphQL errors", async () => {
    const admin = (payload) => ({ graphql: async () => ({ json: async () => payload }) });
    assert.equal(
      await readPublishedConfig(admin({ data: { currentAppInstallation: { metafield: { value: "{\"a\":1}" } } } })),
      "{\"a\":1}",
    );
    assert.equal(await readPublishedConfig(admin({ data: { currentAppInstallation: { metafield: null } } })), null);
    await assert.rejects(readPublishedConfig(admin({ errors: [{ message: "Access denied" }] })), /Access denied/);
  });

  it("configTooLarge flags configs over the metafield budget", () => {
    assert.equal(configTooLarge(defaultConfig), false);
    assert.equal(configTooLarge({ ...defaultConfig, title: "x".repeat(65000) }), true);
  });
});

describe("Builder Redirect URL Validation", () => {
  it("allows empty, https, http, and single-slash relative paths", () => {
    assert.equal(isSafeRedirectUrl(""), true);
    assert.equal(isSafeRedirectUrl("   "), true);
    assert.equal(isSafeRedirectUrl("https://shop.example.com/pages/thanks"), true);
    assert.equal(isSafeRedirectUrl("http://shop.example.com/thanks"), true);
    assert.equal(isSafeRedirectUrl("/pages/thank-you"), true);
  });

  it("rejects javascript:, data:, protocol-relative //, and schemeless URLs", () => {
    assert.equal(isSafeRedirectUrl("javascript:alert(1)"), false);
    assert.equal(isSafeRedirectUrl("JAVASCRIPT:void(0)"), false);
    assert.equal(isSafeRedirectUrl("data:text/html,<script>alert(1)</script>"), false);
    assert.equal(isSafeRedirectUrl("//evil.example.com/phish"), false);
    assert.equal(isSafeRedirectUrl("shop.example.com/thanks"), false);
  });
});

describe("Builder Config Normalization & Publishing", () => {
  it("guards against null, array, and invalid enum values", () => {
    const fromArray = normalizeConfig(["bad"]);
    assert.equal(fromArray.schemaVersion, 2);
    assert.equal(fromArray.appearance, "direct");
    assert.equal(fromArray.language, "ar");

    const sanitized = normalizeConfig({
      schemaVersion: 2,
      appearance: "invalid_mode",
      language: "es",
      design: { buttonAnimation: "spin" },
      trustBadges: { enabled: true, items: ["  ", "Fast ", "", "Safe", "Extra", "4th"] },
      thankYou: {
        mode: "unknown",
        pageUrl: "javascript:alert(1)",
        whatsappNumber: " +213550123456 ",
      },
      elements: defaultConfig.elements.filter((e) => e.id !== "custom"),
    });

    assert.equal(sanitized.appearance, "direct");
    assert.equal(sanitized.language, "ar");
    assert.equal(sanitized.design.buttonAnimation, "pulse");
    assert.deepEqual(sanitized.trustBadges.items, ["Fast", "Safe", "Extra"]);
    assert.equal(sanitized.thankYou.mode, "message");
    assert.equal(sanitized.thankYou.pageUrl, "");
    assert.equal(sanitized.thankYou.whatsappNumber, "+213550123456");
    // v2 config with all custom fields deleted should stay deleted
    assert.equal(
      sanitized.elements.some((e) => e.id === "custom"),
      false,
    );
  });

  it("preserves safe thankYou.pageUrl and strips optionsText in toPublishedConfig", () => {
    const published = toPublishedConfig({
      schemaVersion: 2,
      thankYou: {
        mode: "page",
        pageUrl: "https://artiggiano.dz/pages/merci",
      },
      elements: [
        ...defaultConfig.elements.filter((e) => e.id !== "custom"),
        {
          id: "custom_1",
          type: "select",
          label: "Color",
          options: ["Red", "Blue"],
          optionsText: "Red\nBlue",
          required: true,
          visible: true,
        },
      ],
    });

    assert.equal(published.thankYou.mode, "page");
    assert.equal(published.thankYou.pageUrl, "https://artiggiano.dz/pages/merci");
    const customEl = published.elements.find((e) => e.id === "custom_1");
    assert.deepEqual(customEl.options, ["Red", "Blue"]);
    assert.equal("optionsText" in customEl, false);
  });

  it("rejects oversized configs and surfaces GraphQL errors in publishConfig", async () => {
    const huge = {
      ...defaultConfig,
      title: "x".repeat(65000),
    };
    const unusedAdmin = { graphql: async () => { throw new Error("should not run"); } };
    await assert.rejects(
      publishConfig(unusedAdmin, huge),
      /too large to publish/i,
    );

    const failingAdmin = {
      graphql: async () => ({
        json: async () => ({ errors: [{ message: "Access denied" }] }),
      }),
    };
    await assert.rejects(
      publishConfig(failingAdmin, defaultConfig),
      /Access denied/,
    );

    const writes = [];
    const okAdmin = {
      graphql: async (query, opts) => {
        if (query.includes("currentAppInstallation")) {
          return { json: async () => ({ data: { currentAppInstallation: { id: "gid://shopify/AppInstallation/1" } } }) };
        }
        writes.push(opts.variables.metafields);
        return { json: async () => ({ data: { metafieldsSet: { metafields: [{ id: "1" }], userErrors: [] } } }) };
      },
    };
    await publishConfig(okAdmin, defaultConfig);
    assert.equal(writes.length, 1);
    assert.equal(writes[0][0].namespace, "cod");
    assert.equal(writes[0][0].key, "config");
  });
});
