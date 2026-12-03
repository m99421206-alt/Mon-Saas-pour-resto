/**
 * Prix maximum d'un plat ou d'une taille de plat (décision fondateur, déc. 2026).
 *
 * Sans limite, une valeur trop grande dépassait la colonne DECIMAL(10,2) et
 * l'API répondait « 500 Erreur serveur ». La limite bloque aussi les fautes de
 * frappe (un zéro de trop). Valeur reprise dans frontend/js/mes-plats.js
 * (MAX_PRODUCT_PRICE_CFA) : garder les deux identiques (vérifié par les tests).
 */

"use strict";

var MAX_PRODUCT_PRICE_CFA = 500000;

module.exports = {
  MAX_PRODUCT_PRICE_CFA: MAX_PRODUCT_PRICE_CFA,
};
