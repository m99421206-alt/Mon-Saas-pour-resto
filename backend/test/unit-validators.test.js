/**
 * Tests unitaires (sans base de données) des corrections de décembre 2026.
 * Lancer depuis backend/ : node --test test/unit-validators.test.js
 */

"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { normalizeWhatsapp } = require("../src/utils/whatsappNormalize");
const waFront = require("../../frontend/js/whatsapp-number.js");
const { parseProductBody } = require("../src/validators/product");
const { parseUpdateRestaurantBody } = require("../src/validators/restaurant");
const { MAX_PRODUCT_PRICE_CFA } = require("../src/config/productPricing");
const { getOfficialPlansCatalog, OFFICIAL_SUBSCRIPTION_PLAN } = require("../src/config/subscriptionPricing");
const { resolvePlanLabel } = require("../src/utils/subscriptionLabels");
const platformSettings = require("../src/services/platformSettings");
const { SITEMAP_RESTAURANT_SLUGS, isSitemapExcludedSlug } = require("../src/controllers/sitemapController");
const versionAssets = require("../scripts/version-assets");

const ROOT = path.resolve(__dirname, "../..");

// ------------------------------------------------------------------ 1. WhatsApp

const WA_CASES = [
  // [saisie, attendu backend (stocké), attendu wa.me (chiffres)]
  ["76112233", "+22376112233", "22376112233"],
  ["76 11 22 33", "+22376112233", "22376112233"],
  ["76-11-22-33", "+22376112233", "22376112233"],
  ["76.11.22.33", "+22376112233", "22376112233"],
  ["(76) 11 22 33", "+22376112233", "22376112233"],
  [" 92420251 ", "+22392420251", "22392420251"],
  ["+22376112233", "+22376112233", "22376112233"],
  ["+223 76 11 22 33", "+22376112233", "22376112233"],
  ["22376112233", "+22376112233", "22376112233"],
  ["0022376112233", "+22376112233", "22376112233"],
  ["00 223 76 11 22 33", "+22376112233", "22376112233"],
  ["+33 6 12 34 56 78", "+33612345678", "33612345678"],
  ["+225 07 07 07 07 07", "+2250707070707", "2250707070707"],
  ["+221 77 123 45 67", "+221771234567", "221771234567"],
  ["+1 202 555 0143", "+12025550143", "12025550143"],
];

test("WhatsApp backend : numéros maliens locaux complétés, indicatifs existants conservés", () => {
  for (const [input, stored] of WA_CASES) {
    assert.equal(normalizeWhatsapp(input), stored, "saisie " + JSON.stringify(input));
  }
});

test("WhatsApp backend : vide → null, invalide → false (refusé)", () => {
  for (const v of ["", "   ", null, undefined]) assert.equal(normalizeWhatsapp(v), null);
  for (const v of ["abc", "1234567", "+2237611", "7611 22", "1".repeat(18), "76112233abc"]) {
    assert.equal(normalizeWhatsapp(v), false, JSON.stringify(v));
  }
});

test("WhatsApp backend : idempotent (un numéro déjà normalisé n'est jamais modifié)", () => {
  for (const [, stored] of WA_CASES) assert.equal(normalizeWhatsapp(stored), stored);
});

test("WhatsApp front (liens wa.me) : toujours au format international", () => {
  for (const [input, , digits] of WA_CASES) {
    assert.equal(waFront.toInternationalDigits(input), digits, "saisie " + JSON.stringify(input));
  }
  // anciens numéros déjà stockés en base sans indicatif (cas des 3 menus en production)
  assert.equal(waFront.toInternationalDigits("66778899"), "22366778899");
  for (const v of ["", null, undefined, "abc", "1234567"]) assert.equal(waFront.toInternationalDigits(v), "");
});

test("WhatsApp front : buildWaUrl encode le message et refuse un numéro invalide", () => {
  assert.equal(waFront.buildWaUrl("76112233", "Bonjour & merci"), "https://wa.me/22376112233?text=Bonjour%20%26%20merci");
  assert.equal(waFront.buildWaUrl("+22392420251"), "https://wa.me/22392420251");
  assert.equal(waFront.buildWaUrl("123"), "");
});

test("WhatsApp : numéro du support inchangé (+223 92 42 02 51)", () => {
  const config = fs.readFileSync(path.join(ROOT, "frontend/js/config.js"), "utf8");
  assert.match(config, /22392420251/);
  const landing = fs.readFileSync(path.join(ROOT, "assets/js/main.js"), "utf8");
  assert.match(landing, /22392420251/);
});

test("WhatsApp : les pages qui construisent des liens wa.me chargent le module partagé", () => {
  for (const page of ["mon-menu", "admin-dashboard", "admin-installation-requests", "admin-subscriptions"]) {
    const html = fs.readFileSync(path.join(ROOT, "frontend/pages", page + ".html"), "utf8");
    const helper = html.indexOf("/frontend/js/whatsapp-number.js");
    const main = html.indexOf("/frontend/js/" + page + ".js");
    assert.ok(helper !== -1 && helper < main, page + ".html doit charger whatsapp-number.js avant " + page + ".js");
  }
});

// ------------------------------------------------------------------ 2. Formule unique

test("Abonnement : une seule formule officielle, 3 500 F CFA / mois", () => {
  assert.deepEqual(getOfficialPlansCatalog(), [{ id: "basic", name: "Basic", price_cfa: 3500, months: 1 }]);
  assert.ok(Object.isFrozen(OFFICIAL_SUBSCRIPTION_PLAN));
  assert.deepEqual(platformSettings.getSubscriptionPlansCatalog(), getOfficialPlansCatalog());
  const snap = platformSettings.getSnapshot();
  assert.equal(snap.subscription_plans_locked, true);
  assert.equal(snap.subscription_plans.length, 1);
});

test("Abonnement : anciennes clés de plan toujours lisibles dans l'historique", () => {
  const catalog = getOfficialPlansCatalog();
  assert.equal(resolvePlanLabel("basic", catalog), "Basic");
  assert.equal(resolvePlanLabel("pro", catalog), "Pro");
  assert.equal(resolvePlanLabel("business", catalog), "Business");
  assert.equal(resolvePlanLabel("starter", catalog), "Starter");
  assert.equal(resolvePlanLabel("trial", catalog), "Essai gratuit");
});

test("Abonnement : la landing affiche 3 500 F CFA / mois et l'installation reste « À partir de 35 000 F CFA »", () => {
  // Texte visible : balises retirées, espaces insécables normalisés.
  const index = fs
    .readFileSync(path.join(ROOT, "index.html"), "utf8")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;| | /g, " ")
    .replace(/\s+/g, " ");
  assert.match(index, /3 500 F CFA \/ mois/);
  assert.match(index, /À partir de 35 000 F CFA/);
  assert.doesNotMatch(index, /15 000 F CFA|\bBusiness\b|\bPro\b|\bStarter\b/);
});

test("Abonnement : attribution — seules Basic (3 500 F) et l'essai sont acceptés", () => {
  const { resolvePlanAssignment, isLegacyPlanKey } = require("../src/config/subscriptionPricing");
  const r = (requestedKey, amount, grantsNewPeriod) => resolvePlanAssignment({ requestedKey, amount, grantsNewPeriod });
  // anciennes formules et clés inconnues refusées, avec ou sans montant
  for (const key of ["pro", "business", "starter", "PRO", "premium"]) {
    for (const amount of [undefined, 3500, 15000]) {
      const d = r(key, amount, true);
      assert.equal(d.ok, false, key + " / " + amount);
      assert.match(d.message, /n’est plus proposée/);
    }
  }
  // Basic : montant forcé à 3 500, tout autre montant refusé
  assert.deepEqual(r("basic", undefined, true), { ok: true, planKey: "basic", amount: 3500 });
  assert.deepEqual(r("basic", 3500, false), { ok: true, planKey: "basic", amount: 3500 });
  for (const amount of [0, 1, 3499, 3501, 7000, 15000, 35000]) {
    assert.equal(r("basic", amount, true).ok, false, "basic / " + amount);
    assert.equal(r(null, amount, true).ok, false, "sans clé / " + amount);
  }
  // sans clé : nouvelle période => Basic 3 500 ; simple réactivation => rien ne change
  assert.deepEqual(r(null, undefined, true), { ok: true, planKey: "basic", amount: 3500 });
  assert.deepEqual(r(null, null, false), { ok: true });
  // essai gratuit préservé, sans montant
  assert.deepEqual(r("trial", undefined, true), { ok: true, planKey: "trial", amount: 0 });
  assert.deepEqual(r("trial", 0, true), { ok: true, planKey: "trial", amount: 0 });
  assert.equal(r("trial", 3500, true).ok, false);
  // anciennes clés reconnues comme telles (historique)
  for (const k of ["pro", "business", "starter"]) assert.equal(isLegacyPlanKey(k), true);
  for (const k of ["basic", "trial", "", null]) assert.equal(isLegacyPlanKey(k), false);
});

test("Abonnement : l'interface admin ne propose plus de saisie libre de formule ou de montant", () => {
  const js = fs.readFileSync(path.join(ROOT, "frontend/js/admin-subscriptions.js"), "utf8");
  assert.doesNotMatch(js, /promptOptionalAmount|Montant CFA \/ période/);
  assert.doesNotMatch(js, /window\.prompt\(/);
  assert.doesNotMatch(js, /subscription_amount_cfa = manualAmt/);
});

// ------------------------------------------------------------------ 4. Prix maximum

test("Prix : maximum 500 000 F CFA identique côté serveur et côté formulaire", () => {
  assert.equal(MAX_PRODUCT_PRICE_CFA, 500000);
  const front = fs.readFileSync(path.join(ROOT, "frontend/js/mes-plats.js"), "utf8");
  assert.match(front, /var MAX_PRODUCT_PRICE_CFA = 500000;/);
  const html = fs.readFileSync(path.join(ROOT, "frontend/pages/mes-plats.html"), "utf8");
  assert.match(html, /id="plats-price"[\s\S]{0,200}max="500000"/);
});

test("Prix : bornes et messages en français (plat et tailles)", () => {
  const base = { name: "Poulet", category_id: 1 };
  assert.equal(parseProductBody({ ...base, price: 500000 }).ok, true);
  assert.equal(parseProductBody({ ...base, price: 0 }).ok, true);
  assert.equal(parseProductBody({ ...base, price: "3500" }).data.price, 3500);
  for (const price of [500001, 1e8, 1e12, "9999999999"]) {
    const r = parseProductBody({ ...base, price });
    assert.equal(r.ok, false);
    assert.match(r.message, /ne doit pas dépasser 500 000 F CFA/);
  }
  assert.match(parseProductBody({ ...base, price: -1 }).message, /négatif/);
  assert.match(parseProductBody({ ...base, price: "abc" }).message, /nombre/);
  assert.match(parseProductBody({ ...base, price: "Infinity" }).message, /nombre/);
  const variants = parseProductBody({ ...base, price: 1000, has_sizes: 1, variants: [{ name: "G", price: 600000 }] });
  assert.equal(variants.ok, false);
  assert.match(variants.message, /500 000 F CFA/);
});

// ------------------------------------------------------------------ 5. Mise à jour partielle

test("Restaurant : un champ absent reste « non fourni » (undefined), null = retrait explicite", () => {
  const onlyName = parseUpdateRestaurantBody({ name: "Chez Awa" });
  assert.equal(onlyName.ok, true);
  for (const key of ["description", "whatsapp", "logoUrl", "bannerUrl", "themeColor"]) {
    assert.equal(onlyName.data[key], undefined, key + " doit rester undefined");
  }
  const removeLogo = parseUpdateRestaurantBody({ name: "Chez Awa", logo_url: null });
  assert.equal(removeLogo.data.logoUrl, null);
  assert.equal(removeLogo.data.bannerUrl, undefined);
  const waOnly = parseUpdateRestaurantBody({ name: "Chez Awa", whatsapp: "76 11 22 33" });
  assert.equal(waOnly.data.whatsapp, "+22376112233");
  assert.equal(waOnly.data.logoUrl, undefined);
});

// ------------------------------------------------------------------ 6. Sitemap

test("Sitemap : seul le menu « africamenu » est proposé à Google", () => {
  assert.deepEqual(SITEMAP_RESTAURANT_SLUGS, ["africamenu"]);
  assert.equal(isSitemapExcludedSlug("africamenu"), false);
  for (const slug of ["bamako", "elown", "le-souk", "le-king", "urban-table", "test-2", ""]) {
    assert.equal(isSitemapExcludedSlug(slug), true, slug);
  }
});

// ------------------------------------------------------------------ 7. Versionnage JS / CSS

test("Cache : toutes les références JS/CSS locales portent une version à jour", () => {
  const result = versionAssets.run({ check: true });
  assert.deepEqual(result.problems, []);
  assert.deepEqual(result.changed, [], "lancer : node scripts/version-assets.js");
});

test("Cache : pages critiques (menu public, connexion, QR) entièrement versionnées", () => {
  for (const page of ["frontend/pages/mon-menu.html", "frontend/pages/login.html", "frontend/pages/qr-code.html", "index.html"]) {
    const html = fs.readFileSync(path.join(ROOT, page), "utf8");
    const refs = html.match(/(?:src|href)="\/(?:frontend|assets)\/[^"?]+\.(?:js|css)(?:\?[^"]*)?"/g) || [];
    assert.ok(refs.length > 0, page);
    for (const ref of refs) assert.match(ref, /\?v=[0-9a-f]{10}"/, page + " : " + ref);
  }
});

test("Cache : l'empreinte ne dépend pas des fins de ligne (Windows / VPS)", () => {
  const dir = fs.mkdtempSync(path.join(require("os").tmpdir(), "assets-"));
  fs.writeFileSync(path.join(dir, "a.js"), "var a = 1;\r\nvar b = 2;\r\n");
  fs.writeFileSync(path.join(dir, "b.js"), "var a = 1;\nvar b = 2;\n");
  fs.writeFileSync(path.join(dir, "c.js"), "var a = 1;\nvar b = 3;\n");
  assert.equal(versionAssets.contentHash(path.join(dir, "a.js")), versionAssets.contentHash(path.join(dir, "b.js")));
  assert.notEqual(versionAssets.contentHash(path.join(dir, "b.js")), versionAssets.contentHash(path.join(dir, "c.js")));
  fs.rmSync(dir, { recursive: true, force: true });
});
