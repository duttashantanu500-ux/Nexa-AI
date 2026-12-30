import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

const source = (path) => readFile(join(process.cwd(), path), "utf8");

test("e-commerce batch nine defines the ten catalogue stores", async () => {
  const commerce = await source("src/lib/nexa/ecommerceConnectors.ts");
  const catalog = await source("src/lib/composio/launchIntegrations.ts");
  for (const slug of [
    "shopify", "woocommerce", "amazonsellercentral", "etsy", "bigcommerce",
    "wix", "squarespace", "magento", "prestashop", "ecwid",
  ]) {
    assert.ok(commerce.includes('slug: "' + slug + '"'), slug + " commerce profile missing");
    assert.ok(catalog.includes('slug: "' + slug + '"'), slug + " catalogue connector missing");
  }
  assert.ok(commerce.includes("ECOMMERCE_BATCH_NINE_SLUGS"));
});

test("store rules protect variants, marketplace context, inventory and order operations", async () => {
  const commerce = await source("src/lib/nexa/ecommerceConnectors.ts");
  assert.ok(commerce.includes("Product IDs and variant IDs are not interchangeable"));
  assert.ok(commerce.includes("seller SKU"));
  assert.ok(commerce.includes("provider-resolved inventory location ID"));
  assert.ok(commerce.toLowerCase().includes("never assume a full refund or stock quantity"));
  assert.ok(commerce.includes("Never perform bulk product, inventory, refund or order operations"));
  assert.ok(commerce.includes("Never claim an order shipped, refund issued"));
});

test("e-commerce action classifier separates reads, product, inventory and order writes", async () => {
  const commerce = await source("src/lib/nexa/ecommerceConnectors.ts");
  for (const action of ["read", "create_product", "update_product", "inventory", "fulfill", "refund", "cancel", "unknown"]) {
    assert.ok(commerce.includes('"' + action + '"'), action + " action missing");
  }
  assert.ok(commerce.includes("export function getEcommerceAction"));
});

test("e-commerce arguments are schema-limited and require exact identifiers and values", async () => {
  const commerce = await source("src/lib/nexa/ecommerceConnectors.ts");
  assert.ok(commerce.includes("Object.keys(schema.properties)"));
  assert.ok(commerce.includes("schema.required.filter"));
  assert.ok(commerce.includes("the exact product, variant or seller SKU identifier"));
  assert.ok(commerce.includes("the exact order or receipt ID"));
  assert.ok(commerce.includes("provider-resolved inventory location ID or source code"));
  assert.ok(commerce.includes("the exact shipment tracking number"));
  assert.ok(commerce.includes("a positive exact refund amount and currency"));
  assert.ok(commerce.includes("the reason for the refund"));
  assert.ok(commerce.includes("bulk store operations are not supported"));
});

test("e-commerce chat uses provider rules and temporary image/document references", async () => {
  const chat = await source("src/app/api/nexa/chat/route.ts");
  const page = await source("src/app/chat/[slug]/page.tsx");
  assert.ok(chat.includes("ecommerceConnectorPrompt(connector.slug)"));
  assert.ok(chat.includes("isEcommerceConnector(connector.slug)"));
  assert.ok(page.includes("ecommerceConnectorPrompt(slug)"));
  assert.ok(page.includes("isEcommerceConnector(slug)"));
  assert.ok(page.includes("const isEcommerceText"));
  assert.ok(page.includes("documents: (isCrmConnector(slug)"));
  assert.ok(page.includes("isEcommerceConnector(slug) && turnAttachments.some"));
});

test("e-commerce writes require approval, previews and safe reads", async () => {
  const planner = await source("src/lib/nexa/executionPlan.ts");
  const read = await source("src/app/api/nexa/read-app/route.ts");
  const exec = await source("src/app/api/nexa/execute-step/route.ts");
  assert.ok(planner.includes("if (write && isEcommerceConnector(app.slug))"));
  assert.ok(planner.includes("scoreEcommerceTool(app.slug, text, b)"));
  assert.ok(planner.includes("buildEcommerceToolArgs(text, tool, app.slug)"));
  assert.ok(planner.includes("requiresApproval: true"));
  assert.ok(planner.includes("E-commerce action preview:"));
  assert.ok(read.includes("isEcommerceConnector(match.toolkit)"));
  assert.ok(read.includes("getEcommerceAction(message) !== \"read\""));
  assert.ok(read.includes("scoreEcommerceTool(match.toolkit, message, b)"));
  assert.ok(exec.includes("const stepSaved = await updateStepResult"));
  assert.ok(exec.includes("await syncLinkedTeamTask"));
  const store = await source("src/lib/nexa/taskStore.ts");
  assert.ok(store.includes('steps.every((step) => step.status === "completed" && step.verified === true)'));
});

test("e-commerce draft-only requests stay out of provider write actions", async () => {
  const ts = await import("typescript");
  const moduleSource = await source("src/lib/nexa/ecommerceConnectors.ts");
  const compiled = ts.transpileModule(moduleSource, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const moduleUrl = "data:text/javascript;base64," + Buffer.from(compiled).toString("base64");
  const loaded = await import(moduleUrl);
  assert.equal(loaded.getEcommerceAction("draft a product listing"), "unknown");
  assert.equal(loaded.getEcommerceAction("write product copy"), "unknown");
  assert.notEqual(loaded.getEcommerceAction("publish a product listing"), "unknown");
});


test("e-commerce identifiers are mapped only to matching provider schema fields", async () => {
  const ts = await import("typescript");
  const moduleSource = await source("src/lib/nexa/ecommerceConnectors.ts");
  const compiled = ts.transpileModule(moduleSource, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const moduleUrl = "data:text/javascript;base64," + Buffer.from(compiled).toString("base64");
  const loaded = await import(moduleUrl);
  const tool = { parameters: { type: "object", properties: {
    product_id: { type: "string" }, listing_id: { type: "string" },
    item_id: { type: "string" }, variant_id: { type: "string" },
    sku: { type: "string" }, order_id: { type: "string" },
    receipt_id: { type: "string" }, purchase_id: { type: "string" },
  }, required: [] } };
  const skuOnly = loaded.buildEcommerceToolArgs("update product sku: SKU-42", tool);
  assert.equal(skuOnly.args.sku, "SKU-42");
  assert.equal(skuOnly.args.product_id, undefined);
  assert.equal(skuOnly.args.listing_id, undefined);
  assert.equal(skuOnly.args.variant_id, undefined);
  const variantOnly = loaded.buildEcommerceToolArgs("update product variant id: var_42", tool);
  assert.equal(variantOnly.args.variant_id, "var_42");
  assert.equal(variantOnly.args.product_id, undefined);
  const listingOnly = loaded.buildEcommerceToolArgs("update product listing id: list_42", tool);
  assert.equal(listingOnly.args.listing_id, "list_42");
  assert.equal(listingOnly.args.product_id, undefined);
  const receiptOnly = loaded.buildEcommerceToolArgs("refund order receipt id: receipt_42 refund amount: 5 USD reason: duplicate charge", tool);
  assert.equal(receiptOnly.args.receipt_id, "receipt_42");
  assert.equal(receiptOnly.args.order_id, undefined);
});


test("e-commerce refunds fail closed without provider-verified refundable balance", async () => {
  const ts = await import("typescript");
  const moduleSource = await source("src/lib/nexa/ecommerceConnectors.ts");
  const compiled = ts.transpileModule(moduleSource, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const moduleUrl = "data:text/javascript;base64," + Buffer.from(compiled).toString("base64");
  const loaded = await import(moduleUrl);
  const tool = { parameters: { type: "object", properties: {
    order_id: { type: "string" }, amount: { type: "number" }, currency: { type: "string" }, reason: { type: "string" },
  }, required: ["order_id", "amount", "currency", "reason"] } };
  const refund = loaded.buildEcommerceToolArgs(
    "refund order id: order_123 refund amount: 25 USD reason: duplicate order",
    tool,
  );
  assert.equal(refund.args.order_id, "order_123");
  assert.equal(refund.args.amount, 25);
  assert.equal(refund.args.currency, "USD");
  assert.ok(refund.missingRequired.some((item) => item.includes("provider-read refundable balance")));
  const zeroRefund = loaded.buildEcommerceToolArgs(
    "refund order id: order_123 refund amount: 0 USD reason: duplicate order",
    tool,
  );
  assert.ok(zeroRefund.missingRequired.some((item) => item.includes("positive exact refund amount")));
});


test("e-commerce inventory updates require exact location IDs or source codes", async () => {
  const ts = await import("typescript");
  const moduleSource = await source("src/lib/nexa/ecommerceConnectors.ts");
  const compiled = ts.transpileModule(moduleSource, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const moduleUrl = "data:text/javascript;base64," + Buffer.from(compiled).toString("base64");
  const loaded = await import(moduleUrl);
  const tool = { parameters: { type: "object", properties: {
    product_id: { type: "string" }, location_id: { type: "string" },
    source_code: { type: "string" }, quantity: { type: "number" },
  }, required: [] } };
  const displayName = loaded.buildEcommerceToolArgs(
    "adjust inventory product id: prod_123 location: Main Warehouse quantity: 5",
    tool,
  );
  assert.equal(displayName.args.location_id, undefined);
  assert.ok(displayName.missingRequired.some((item) => item.includes("provider-resolved inventory location ID")));
  const exactLocation = loaded.buildEcommerceToolArgs(
    "adjust inventory product id: prod_123 location id: loc_123 quantity: 5",
    tool,
  );
  assert.equal(exactLocation.args.location_id, "loc_123");
  assert.equal(exactLocation.missingRequired.length, 0);
});


test("e-commerce shipping requires explicit dispatch intent and a supported fulfillment schema", async () => {
  const ts = await import("typescript");
  const moduleSource = await source("src/lib/nexa/ecommerceConnectors.ts");
  const compiled = ts.transpileModule(moduleSource, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const moduleUrl = "data:text/javascript;base64," + Buffer.from(compiled).toString("base64");
  const loaded = await import(moduleUrl);
  assert.equal(loaded.getEcommerceAction("ship order id: order_123"), "unknown");
  assert.equal(loaded.getEcommerceAction("dispatch order id: order_123"), "fulfill");
  const unsupported = loaded.buildEcommerceToolArgs(
    "dispatch order id: order_123 tracking number: TRACK12345 carrier: UPS",
    { parameters: { type: "object", properties: { order_id: { type: "string" } }, required: [] } },
  );
  assert.ok(unsupported.missingRequired.some((item) => item.includes("provider-supported fulfillment tool schema")));
});

test("Amazon and Magento writes require exact store and marketplace context", async () => {
  const ts = await import("typescript");
  const moduleSource = await source("src/lib/nexa/ecommerceConnectors.ts");
  const compiled = ts.transpileModule(moduleSource, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const moduleUrl = "data:text/javascript;base64," + Buffer.from(compiled).toString("base64");
  const loaded = await import(moduleUrl);
  const tool = { parameters: { type: "object", properties: {
    product_id: { type: "string" }, store_id: { type: "string" }, marketplace_id: { type: "string" },
    store_view_id: { type: "string" }, source_code: { type: "string" }, location_id: { type: "string" },
    quantity: { type: "number" },
  }, required: [] } };
  const amazon = loaded.buildEcommerceToolArgs(
    "adjust inventory product id: prod_123 location id: loc_123 quantity: 5",
    tool,
    "amazon",
  );
  assert.ok(amazon.missingRequired.some((item) => item.includes("Amazon seller/store account ID")));
  assert.ok(amazon.missingRequired.some((item) => item.includes("Amazon marketplace ID")));
  const canonicalAmazon = loaded.buildEcommerceToolArgs(
    "adjust inventory product id: prod_123 location id: loc_123 quantity: 5",
    tool,
    "amazonsellercentral",
  );
  assert.ok(canonicalAmazon.missingRequired.some((item) => item.includes("Amazon seller/store account ID")));
  assert.ok(canonicalAmazon.missingRequired.some((item) => item.includes("Amazon marketplace ID")));
  const magento = loaded.buildEcommerceToolArgs(
    "adjust inventory product id: prod_123 location id: loc_123 quantity: 5",
    tool,
    "magento",
  );
  assert.ok(magento.missingRequired.some((item) => item.includes("Magento store view ID")));
  assert.ok(magento.missingRequired.some((item) => item.includes("Magento inventory source code")));
});


test("e-commerce resource identifiers require explicit typed IDs and never cross-map", async () => {
  const ts = await import("typescript");
  const moduleSource = await source("src/lib/nexa/ecommerceConnectors.ts");
  const compiled = ts.transpileModule(moduleSource, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const moduleUrl = "data:text/javascript;base64," + Buffer.from(compiled).toString("base64");
  const loaded = await import(moduleUrl);
  const tool = { parameters: { type: "object", properties: {
    product_id: { type: "string" }, variant_id: { type: "string" }, order_id: { type: "string" },
    listing_id: { type: "string" }, item_id: { type: "string" }, purchase_id: { type: "string" },
  }, required: [] } };
  const namesOnly = loaded.buildEcommerceToolArgs(
    "update product: Winter jacket variant: Blue large",
    tool,
    "shopify",
  );
  assert.equal(namesOnly.args.product_id, undefined);
  assert.equal(namesOnly.args.variant_id, undefined);
  const typed = loaded.buildEcommerceToolArgs(
    "update product id: prod_123 variant id: var_456",
    tool,
    "shopify",
  );
  assert.equal(typed.args.product_id, "prod_123");
  assert.equal(typed.args.variant_id, "var_456");
  assert.equal(typed.args.order_id, undefined);
});
