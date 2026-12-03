/**
 * Réglages plateforme — persistance clef plateform_config (JSON).
 * Cache mémoire aligné uploads + maintenance menu public sans requête par requête.
 */

var { getPool } = require("../config/database");
var { getOfficialPlansCatalog } = require("../config/subscriptionPricing");

var KEY = "platform_config";

/**
 * Catalogue d'abonnements tel qu'enregistré en base (jamais réécrit par le
 * code) : conservé pour ne modifier aucune donnée tarifaire stockée.
 * L'application, elle, n'expose que la formule officielle (subscriptionPricing.js).
 */
var storedSubscriptionPlans;

function getDefaults() {
  return {
    maintenance_mode: false,
    subscription_plans: getOfficialPlansCatalog(),
    /** Durée d’essai gratuit à l’inscription (jours), appliquée aux nouveaux restaurants. */
    trial_period_days: 30,
    upload_max_mb: 5,
  };
}

function deepClone(obj) {
  return JSON.parse(JSON.stringify(obj || {}));
}

/** État fusionné défaut + BD (mémoire). */
var CACHE = deepClone(getDefaults());

function rebuildFromStored(storedRaw) {
  var base = getDefaults();
  var stored = {};
  if (storedRaw != null && String(storedRaw).trim()) {
    try {
      stored = typeof storedRaw === "string" ? JSON.parse(storedRaw) : storedRaw;
      if (!stored || typeof stored !== "object") {
        stored = {};
      }
    } catch (e) {
      stored = {};
    }
  }

  CACHE.maintenance_mode = Boolean(stored.maintenance_mode === true || stored.maintenance_mode === 1 || stored.maintenance_mode === "1");

  // Formule unique imposée : le catalogue stocké est mémorisé mais pas exposé.
  storedSubscriptionPlans =
    stored.subscription_plans !== undefined ? deepClone(stored.subscription_plans) : undefined;
  CACHE.subscription_plans = getOfficialPlansCatalog();

  var tpd = Number(stored.trial_period_days);
  if (!Number.isFinite(tpd)) tpd = base.trial_period_days;
  CACHE.trial_period_days = Math.min(365, Math.max(1, Math.round(tpd)));

  var umb = Number(stored.upload_max_mb);
  if (!Number.isFinite(umb)) umb = base.upload_max_mb;
  CACHE.upload_max_mb = Math.min(64, Math.max(1, Math.round(umb)));
}

/**
 * Charge ou recharge la BD.
 */
async function refresh() {
  var pool = getPool();
  var [rows] = await pool.query("SELECT setting_value FROM platform_settings WHERE setting_key = ? LIMIT 1", [KEY]);

  var raw = rows.length ? rows[0].setting_value : null;
  if (typeof raw === "object" && raw !== null) {
    raw = JSON.stringify(raw);
  }
  rebuildFromStored(raw);
}

/**
 * Fusionne avec la validation puis persiste tout l’état CACHE.
 */
async function savePartial(patch) {
  if (!patch || typeof patch !== "object") {
    return { snapshot: getSnapshot(), persisted: false };
  }

  // patch.subscription_plans est ignoré : formule unique imposée par le code.
  var touch =
    patch.maintenance_mode !== undefined ||
    patch.trial_period_days !== undefined ||
    patch.upload_max_mb !== undefined;

  if (!touch) {
    return { snapshot: getSnapshot(), persisted: false };
  }

  if (patch.maintenance_mode !== undefined) {
    CACHE.maintenance_mode = Boolean(
      patch.maintenance_mode === true || patch.maintenance_mode === 1 || patch.maintenance_mode === "1",
    );
  }

  if (patch.trial_period_days !== undefined) {
    var tpd2 = Number(patch.trial_period_days);
    if (Number.isFinite(tpd2)) {
      CACHE.trial_period_days = Math.min(365, Math.max(1, Math.round(tpd2)));
    }
  }

  if (patch.upload_max_mb !== undefined) {
    var umb = Number(patch.upload_max_mb);
    if (Number.isFinite(umb)) {
      CACHE.upload_max_mb = Math.min(64, Math.max(1, Math.round(umb)));
    }
  }

  // Le catalogue stocké en base est réécrit à l'identique (ou absent s'il
  // n'existait pas) : enregistrer un autre réglage ne modifie aucun tarif.
  var toStore = deepClone(CACHE);
  if (storedSubscriptionPlans !== undefined) {
    toStore.subscription_plans = storedSubscriptionPlans;
  } else {
    delete toStore.subscription_plans;
  }
  var json = JSON.stringify(toStore);

  var pool = getPool();
  await pool.query(
    "INSERT INTO platform_settings (setting_key, setting_value) VALUES (?, ?) " +
      "ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)",
    [KEY, json],
  );

  rebuildFromStored(json);
  return { snapshot: getSnapshot(), persisted: true };
}

/** Snapshot JSON envoyé au front admin. */
function getSnapshot() {
  return deepClone({
    maintenance_mode: CACHE.maintenance_mode,
    subscription_plans: CACHE.subscription_plans,
    /** Catalogue non modifiable depuis l'admin (formule unique imposée). */
    subscription_plans_locked: true,
    trial_period_days: CACHE.trial_period_days,
    upload_max_mb: CACHE.upload_max_mb,
  });
}

/** Lecture synchrone (cache déjà chargé au boot / après refresh admin). */
function getTrialPeriodDays() {
  var d = Number(CACHE.trial_period_days);
  if (!Number.isFinite(d) || d < 1) {
    return 30;
  }
  return Math.min(365, Math.round(d));
}

function getSubscriptionPlansCatalog() {
  return deepClone(CACHE.subscription_plans);
}

/** Menu public synchrone. */
function isMaintenanceEnabled() {
  return Boolean(CACHE.maintenance_mode === true || CACHE.maintenance_mode === 1 || CACHE.maintenance_mode === "1");
}

/** Multer synchrone — octets. */
function getUploadMaxBytes() {
  var mb = Number(CACHE.upload_max_mb);
  if (!Number.isFinite(mb) || mb < 1) {
    mb = 5;
  }
  mb = Math.min(64, mb);
  return Math.round(mb * 1024 * 1024);
}

module.exports = {
  KEY: KEY,
  refresh: refresh,
  savePartial: savePartial,
  getSnapshot: getSnapshot,
  isMaintenanceEnabled: isMaintenanceEnabled,
  getUploadMaxBytes: getUploadMaxBytes,
  getTrialPeriodDays: getTrialPeriodDays,
  getSubscriptionPlansCatalog: getSubscriptionPlansCatalog,
};
