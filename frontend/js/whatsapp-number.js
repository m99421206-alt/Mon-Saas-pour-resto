/**
 * Numéro WhatsApp → chiffres au format international pour https://wa.me/<chiffres>.
 *
 * wa.me exige l'indicatif pays, sans « + » ni « 00 ». Un numéro malien
 * enregistré en local (8 chiffres, ex. « 76 11 22 33 ») donnait wa.me/76112233,
 * que WhatsApp lit comme un autre pays : le message n'arrivait jamais.
 *
 * Règles :
 *  - « +223 76 11 22 33 », « 0022376112233 », « 223-76-11-22-33 » → 22376112233
 *  - 8 chiffres (numéro malien local)                             → 223 + numéro
 *  - tout numéro déjà international est conservé tel quel
 *  - vide / invalide (< 8 ou > 15 chiffres)                        → ""
 *
 * Utilisable dans le navigateur (window.AfricaMenuWhatsApp) et dans Node (tests).
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  } else {
    root.AfricaMenuWhatsApp = api;
  }
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  var DEFAULT_COUNTRY_CODE = "223";
  var LOCAL_LENGTH = 8;

  function toInternationalDigits(value) {
    if (value == null) return "";
    var text = String(value).trim();
    if (!text) return "";
    var digits = text.replace(/\D/g, "");
    if (/^\s*00/.test(text) || (text.charAt(0) !== "+" && digits.indexOf("00") === 0)) {
      digits = digits.replace(/^00/, "");
    }
    if (digits.length === LOCAL_LENGTH) {
      digits = DEFAULT_COUNTRY_CODE + digits;
    }
    if (digits.length < 10 || digits.length > 15) {
      return "";
    }
    return digits;
  }

  function buildWaUrl(value, message) {
    var digits = toInternationalDigits(value);
    if (!digits) return "";
    return (
      "https://wa.me/" +
      digits +
      (message ? "?text=" + encodeURIComponent(message) : "")
    );
  }

  return {
    DEFAULT_COUNTRY_CODE: DEFAULT_COUNTRY_CODE,
    toInternationalDigits: toInternationalDigits,
    buildWaUrl: buildWaUrl,
  };
});
