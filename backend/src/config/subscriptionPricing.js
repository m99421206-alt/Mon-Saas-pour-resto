/**
 * Formule d'abonnement officielle AfricaMenu (décision fondateur, déc. 2026) :
 * une seule formule, 3 500 F CFA par mois. Ni Starter, ni Pro, ni Business.
 *
 * Ce catalogue est imposé par le code : un catalogue plus large éventuellement
 * enregistré en base (platform_settings) est conservé tel quel mais ignoré.
 * Ne pas confondre avec le tarif d'installation (installationPricing.js).
 */

"use strict";

var OFFICIAL_SUBSCRIPTION_PLAN = Object.freeze({
  id: "basic",
  name: "Basic",
  price_cfa: 3500,
  months: 1,
});

/**
 * Libellés des anciennes formules, pour afficher correctement l'historique
 * d'un restaurant qui aurait encore une de ces clés (aucune donnée modifiée).
 */
var LEGACY_PLAN_LABELS = Object.freeze({
  starter: "Starter",
  pro: "Pro",
  business: "Business",
});

function getOfficialPlansCatalog() {
  return [Object.assign({}, OFFICIAL_SUBSCRIPTION_PLAN)];
}

/** Clé de l'essai gratuit (aucun montant). */
var TRIAL_PLAN_KEY = "trial";

function normalizePlanKey(value) {
  if (value == null) return null;
  var k = String(value).trim().toLowerCase();
  return k === "" ? null : k;
}

/** Ancienne formule (ou clé inconnue) : ni Basic, ni essai, ni absence de clé. */
function isLegacyPlanKey(value) {
  var k = normalizePlanKey(value);
  return k !== null && k !== OFFICIAL_SUBSCRIPTION_PLAN.id && k !== TRIAL_PLAN_KEY;
}

function planNotAvailableMessage(key) {
  return (
    "La formule « " +
    key +
    " » n’est plus proposée. Seule la formule Basic (3 500 F CFA / mois) ou l’essai gratuit peuvent être attribués."
  );
}

var AMOUNT_FIXED_MESSAGE =
  "Le montant de la formule Basic est fixé à 3 500 F CFA par mois : aucun autre montant n’est accepté.";
var TRIAL_AMOUNT_MESSAGE = "L’essai gratuit ne comporte aucun montant.";

/**
 * Règle d'attribution d'une formule lors d'une activation ou d'un renouvellement admin.
 *
 * @param {{ requestedKey: string|null, amount: number|null|undefined, grantsNewPeriod: boolean }} input
 *   requestedKey : clé demandée (null = non précisée) ;
 *   amount       : montant demandé (null/undefined = non précisé) ;
 *   grantsNewPeriod : true si l'opération ouvre une nouvelle période payante.
 * @returns {{ ok: true, planKey?: string, amount?: number } | { ok: false, message: string }}
 *   planKey / amount absents = valeurs actuelles conservées (simple réactivation).
 */
function resolvePlanAssignment(input) {
  var key = normalizePlanKey(input && input.requestedKey);
  var amount = input && input.amount != null ? Number(input.amount) : null;
  var price = OFFICIAL_SUBSCRIPTION_PLAN.price_cfa;

  if (key === TRIAL_PLAN_KEY) {
    if (amount !== null && amount !== 0) return { ok: false, message: TRIAL_AMOUNT_MESSAGE };
    return { ok: true, planKey: TRIAL_PLAN_KEY, amount: 0 };
  }
  if (key !== null && key !== OFFICIAL_SUBSCRIPTION_PLAN.id) {
    return { ok: false, message: planNotAvailableMessage(key) };
  }
  if (amount !== null && amount !== price) {
    return { ok: false, message: AMOUNT_FIXED_MESSAGE };
  }
  if (key === OFFICIAL_SUBSCRIPTION_PLAN.id || amount !== null || (input && input.grantsNewPeriod)) {
    return { ok: true, planKey: OFFICIAL_SUBSCRIPTION_PLAN.id, amount: price };
  }
  // Réactivation sans nouvelle période ni formule précisée : rien ne change.
  return { ok: true };
}

module.exports = {
  OFFICIAL_SUBSCRIPTION_PLAN: OFFICIAL_SUBSCRIPTION_PLAN,
  LEGACY_PLAN_LABELS: LEGACY_PLAN_LABELS,
  TRIAL_PLAN_KEY: TRIAL_PLAN_KEY,
  AMOUNT_FIXED_MESSAGE: AMOUNT_FIXED_MESSAGE,
  TRIAL_AMOUNT_MESSAGE: TRIAL_AMOUNT_MESSAGE,
  getOfficialPlansCatalog: getOfficialPlansCatalog,
  normalizePlanKey: normalizePlanKey,
  isLegacyPlanKey: isLegacyPlanKey,
  planNotAvailableMessage: planNotAvailableMessage,
  resolvePlanAssignment: resolvePlanAssignment,
};
