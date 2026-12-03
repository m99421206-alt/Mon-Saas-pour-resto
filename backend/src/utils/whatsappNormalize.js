/**
 * Normalise le numéro WhatsApp pour commandes clients (aligné sur restaurantController).
 *
 * Les liens https://wa.me/<numéro> exigent le format international SANS « + ».
 * Un numéro malien saisi en local (8 chiffres, ex. « 76 11 22 33 ») produisait
 * wa.me/76112233, que WhatsApp interprète comme un autre pays : les commandes
 * n'arrivaient jamais. On complète donc l'indicatif par défaut (223, Mali).
 *
 * Formats acceptés : « +223 76 11 22 33 », « 00223 76112233 », « 223-76-11-22-33 »,
 * « 76 11 22 33 », « (76) 11.22.33 ».
 *
 * @returns {string|null} numéro au format +<indicatif><numéro>, null si vide
 * @returns {false} si saisi mais invalide
 */

"use strict";

var DEFAULT_COUNTRY_CODE = String(process.env.DEFAULT_WHATSAPP_COUNTRY_CODE || "223").replace(/\D/g, "") || "223";
var LOCAL_NUMBER_LENGTH = 8;

function normalizeWhatsapp(value) {
  if (value == null) {
    return null;
  }
  var text = String(value).trim();
  if (!text.length) {
    return null;
  }
  // Séparateurs courants : espaces, tirets, points, parenthèses
  var cleaned = text.replace(/[\s().-]+/g, "");
  if (!/^(\+|00)?[0-9]{8,20}$/.test(cleaned)) {
    return false;
  }
  var digits = cleaned.replace(/^\+/, "").replace(/^00/, "");
  if (digits.length === LOCAL_NUMBER_LENGTH) {
    digits = DEFAULT_COUNTRY_CODE + digits;
  }
  if (digits.length < 10 || digits.length > 15) {
    // E.164 : 15 chiffres maximum indicatif compris
    return false;
  }
  return "+" + digits;
}

module.exports = {
  normalizeWhatsapp: normalizeWhatsapp,
  DEFAULT_COUNTRY_CODE: DEFAULT_COUNTRY_CODE,
};
