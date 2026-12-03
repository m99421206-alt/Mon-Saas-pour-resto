/**
 * Tests d'intégration sur une base de TEST (jamais la production).
 *  - nettoyage des images abandonnées (délai de grâce, images utilisées protégées, quota libéré) ;
 *  - formule unique : le catalogue tarifaire stocké en base n'est jamais réécrit.
 *
 * Lancer depuis backend/ :
 *   DB_NAME=africamenu_audit node --test test/integration-db.test.js
 * Refuse de s'exécuter si DB_NAME n'est pas une base d'audit / de test.
 */

"use strict";

process.env.DB_NAME = process.env.DB_NAME || "";
require("dotenv").config({ path: require("path").join(__dirname, "../.env") });

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");

const DB_NAME = String(process.env.DB_NAME || "");
if (!/(^|_)(audit|test)(_|$)/i.test(DB_NAME)) {
  console.error("Refus : DB_NAME=« " + DB_NAME + " » n'est pas une base de test (attendu : africamenu_audit).");
  process.exit(2);
}

const { getPool } = require("../src/config/database");
const { cleanupAbandonedUploads } = require("../src/services/abandonedUploadsCleanup");
const platformSettings = require("../src/services/platformSettings");

const pool = getPool();
const tmpUploads = fs.mkdtempSync(path.join(os.tmpdir(), "uploads-cleanup-"));
const created = { uploads: [], products: [], categories: [] };
let restaurantId;
let userId;

function fakeName(i) {
  return "1700000000" + String(100 + i) + "-" + String(900000 + i) + ".webp";
}

async function insertUpload(i, hoursAgo) {
  const filename = fakeName(i);
  const url = "/uploads/" + filename;
  fs.writeFileSync(path.join(tmpUploads, filename), "img");
  for (const w of [128, 400, 800]) {
    fs.writeFileSync(path.join(tmpUploads, filename.replace(/\.webp$/, "-" + w + "w.webp")), "v");
  }
  const [r] = await pool.query(
    "INSERT INTO upload_files (restaurant_id, user_id, filename, url, created_at) VALUES (?, ?, ?, ?, NOW() - INTERVAL ? HOUR)",
    [restaurantId, userId, filename, url, hoursAgo],
  );
  created.uploads.push(r.insertId);
  return { id: r.insertId, filename, url };
}

const exists = (name) => fs.existsSync(path.join(tmpUploads, name));
const countUploads = async (ids) =>
  (await pool.query("SELECT COUNT(*) n FROM upload_files WHERE id IN (?)", [ids]))[0][0].n;

// Restaurant dédié au test : le nettoyage est limité à ce restaurant (option restaurantId).
const clean = (extra) => cleanupAbandonedUploads(pool, Object.assign({ graceHours: 48, uploadsDir: tmpUploads, audit: false, restaurantId }, extra));

test.before(async () => {
  const tag = Date.now().toString(36);
  const [u] = await pool.query("INSERT INTO users (email, password) VALUES (?, ?)", ["cleanup-" + tag + "@test.local", "x"]);
  userId = u.insertId;
  const [r] = await pool.query("INSERT INTO restaurants (user_id, name, slug) VALUES (?, ?, ?)", [userId, "Test nettoyage", "test-nettoyage-" + tag]);
  restaurantId = r.insertId;
});

test.after(async () => {
  if (restaurantId) await pool.query("UPDATE restaurants SET logo_url = NULL WHERE id = ?", [restaurantId]);
  if (created.products.length) await pool.query("DELETE FROM products WHERE id IN (?)", [created.products]);
  if (created.categories.length) await pool.query("DELETE FROM categories WHERE id IN (?)", [created.categories]);
  if (created.uploads.length) await pool.query("DELETE FROM upload_files WHERE id IN (?)", [created.uploads]);
  if (restaurantId) await pool.query("DELETE FROM restaurants WHERE id = ?", [restaurantId]);
  if (userId) await pool.query("DELETE FROM users WHERE id = ?", [userId]);
  fs.rmSync(tmpUploads, { recursive: true, force: true });
  await pool.end();
});

test("Nettoyage : seules les images abandonnées depuis plus de 48 h sont supprimées", async () => {
  const old = await insertUpload(1, 72); // abandonnée depuis 3 jours → supprimée
  const recent = await insertUpload(2, 2); // il y a 2 h (formulaire en cours) → conservée
  const used = await insertUpload(3, 200); // ancienne mais photo d'un plat → conservée
  const logo = await insertUpload(4, 200); // ancienne, utilisée comme logo → conservée

  const [cat] = await pool.query("INSERT INTO categories (restaurant_id, name) VALUES (?, ?)", [restaurantId, "Test nettoyage"]);
  created.categories.push(cat.insertId);
  const [prod] = await pool.query(
    "INSERT INTO products (restaurant_id, category_id, name, price, image) VALUES (?, ?, ?, ?, ?)",
    [restaurantId, cat.insertId, "Plat test nettoyage", 1000, used.url],
  );
  created.products.push(prod.insertId);
  await pool.query("UPDATE restaurants SET logo_url = ? WHERE id = ?", [logo.url, restaurantId]);

  {
    const lines = [];
    const dry = await clean({ logger: (l) => lines.push(l) });
    const dryIds = lines.filter((l) => /simulation/.test(l)).join("\n");
    assert.equal(dry.deleted, 0, "simulation : rien n'est supprimé");
    assert.match(dryIds, new RegExp("#" + old.id + " "));
    assert.ok(exists(old.filename));

    const sum = await clean({ apply: true, logger: (l) => lines.push(l) });
    assert.equal(sum.deleted, 1);
    assert.ok(!exists(old.filename), "fichier abandonné supprimé");
    assert.ok(!exists(old.filename.replace(".webp", "-400w.webp")), "miniatures supprimées");
    assert.equal(await countUploads([old.id]), 0, "ligne du registre supprimée → quota libéré");

    assert.ok(exists(recent.filename), "image récente conservée (délai de grâce)");
    assert.ok(exists(used.filename), "photo de plat conservée");
    assert.equal(await countUploads([recent.id, used.id]), 2);
    assert.ok(exists(logo.filename), "logo utilisé conservé");
    assert.equal(await countUploads([logo.id]), 1);
    assert.ok(lines.some((l) => l.indexOf("SUPPRIMÉ upload #" + old.id + " ") === 0), "opération journalisée");
  }
});

test("Nettoyage : fichier déjà absent du disque → quota quand même libéré", async () => {
  const ghost = await insertUpload(5, 100);
  fs.unlinkSync(path.join(tmpUploads, ghost.filename));
  const sum = await clean({ apply: true });
  assert.ok(sum.missing_files >= 1);
  assert.equal(await countUploads([ghost.id]), 0);
});

test("Nettoyage : nom de fichier non conforme jamais supprimé", async () => {
  const [r] = await pool.query(
    "INSERT INTO upload_files (restaurant_id, user_id, filename, url, created_at) VALUES (?, ?, ?, ?, NOW() - INTERVAL 100 HOUR)",
    [restaurantId, userId, "../index.html", "/uploads/../index.html"],
  );
  created.uploads.push(r.insertId);
  const sum = await clean({ apply: true });
  assert.ok(sum.skipped_unsafe_name >= 1);
  assert.equal(await countUploads([r.insertId]), 1);
});

test("Formule unique : le catalogue stocké en base n'est jamais réécrit", async () => {
  const [prev] = await pool.query("SELECT setting_value FROM platform_settings WHERE setting_key = ?", [platformSettings.KEY]);
  const legacy = {
    maintenance_mode: false,
    subscription_plans: [
      { id: "basic", name: "Basic", price_cfa: 3500, months: 1 },
      { id: "pro", name: "Pro", price_cfa: 15000, months: 1 },
    ],
    trial_period_days: 30,
    upload_max_mb: 5,
  };
  await pool.query(
    "INSERT INTO platform_settings (setting_key, setting_value) VALUES (?, ?) ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)",
    [platformSettings.KEY, JSON.stringify(legacy)],
  );
  try {
    await platformSettings.refresh();
    assert.deepEqual(platformSettings.getSubscriptionPlansCatalog(), [{ id: "basic", name: "Basic", price_cfa: 3500, months: 1 }]);

    await platformSettings.savePartial({ trial_period_days: 31, subscription_plans: [{ id: "business", name: "Business", price_cfa: 35000, months: 1 }] });
    const [[row]] = await pool.query("SELECT setting_value FROM platform_settings WHERE setting_key = ?", [platformSettings.KEY]);
    const stored = typeof row.setting_value === "string" ? JSON.parse(row.setting_value) : row.setting_value;
    assert.deepEqual(stored.subscription_plans, legacy.subscription_plans, "tarifs stockés inchangés");
    assert.equal(stored.trial_period_days, 31, "les autres réglages restent enregistrables");
    assert.equal(platformSettings.getSubscriptionPlansCatalog().length, 1);
  } finally {
    if (prev.length) {
      await pool.query("UPDATE platform_settings SET setting_value = ? WHERE setting_key = ?", [prev[0].setting_value, platformSettings.KEY]);
    } else {
      await pool.query("DELETE FROM platform_settings WHERE setting_key = ?", [platformSettings.KEY]);
    }
    await platformSettings.refresh();
  }
});
