/**
 * Validation fiche restaurant (propriétaire).
 */

"use strict";

var { z } = require("zod");
var { parseBody, parseParams } = require("./helpers");
var { parseWhatsappOptional, positiveIntId, parseBoolTinyint, BOOL_TINYINT_MESSAGE } = require("./common");
var { normalizeStoredImageUrl } = require("../utils/imageUrlValidation");

var updateRestaurantSchema = z
  .object({
    name: z.string().optional(),
    restaurantName: z.string().optional(),
    description: z.union([z.string(), z.null()]).optional(),
    whatsapp: z.union([z.string(), z.null()]).optional(),
    logo_url: z.union([z.string(), z.null()]).optional(),
    logoUrl: z.union([z.string(), z.null()]).optional(),
    banner_url: z.union([z.string(), z.null()]).optional(),
    bannerUrl: z.union([z.string(), z.null()]).optional(),
    theme_color: z.union([z.string(), z.null()]).optional(),
    themeColor: z.union([z.string(), z.null()]).optional(),
  })
  .superRefine(function (data, ctx) {
    var name = String(data.name || data.restaurantName || "").trim();
    if (!name) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Le nom du restaurant est requis.",
        path: ["name"],
      });
    }
    var wa = parseWhatsappOptional(data.whatsapp);
    if (!wa.ok) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: wa.message, path: ["whatsapp"] });
    }
    var logoUrl = normalizeStoredImageUrl(data.logo_url || data.logoUrl);
    var bannerUrl = normalizeStoredImageUrl(data.banner_url || data.bannerUrl);
    if (logoUrl === false || bannerUrl === false) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Image invalide. Utilisez une image uploadée par AfricaMenu.",
        path: ["logo_url"],
      });
    }
    var themeRaw = data.theme_color || data.themeColor || "#FF7A00";
    var themeText = themeRaw == null ? "" : String(themeRaw).trim();
    if (themeText && !/^#[0-9A-Fa-f]{6}$/.test(themeText)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Couleur de thème invalide. Exemple : #FF7A00",
        path: ["theme_color"],
      });
    }
  })
  .transform(function (data) {
    var name = String(data.name || data.restaurantName || "").trim().slice(0, 255);
    var desc =
      data.description == null ? null : String(data.description).trim().slice(0, 5000) || null;
    var wa = parseWhatsappOptional(data.whatsapp);
    var themeRaw = data.theme_color || data.themeColor || "#FF7A00";
    var themeText = themeRaw == null ? "" : String(themeRaw).trim();
    // Champ absent du corps => undefined => le contrôleur conserve la valeur
    // actuelle. Avant, un PUT partiel (ex. nom seul) effaçait logo, bannière,
    // description et WhatsApp, et supprimait les fichiers images du disque.
    // Une valeur explicite (null ou "") continue de vider le champ.
    function provided(a, b) {
      return data[a] !== undefined || (b !== undefined && data[b] !== undefined);
    }
    return {
      name: name,
      description: provided("description") ? desc : undefined,
      whatsapp: provided("whatsapp") ? (wa.ok ? wa.value : null) : undefined,
      logoUrl: provided("logo_url", "logoUrl")
        ? normalizeStoredImageUrl(data.logo_url || data.logoUrl)
        : undefined,
      bannerUrl: provided("banner_url", "bannerUrl")
        ? normalizeStoredImageUrl(data.banner_url || data.bannerUrl)
        : undefined,
      themeColor: provided("theme_color", "themeColor")
        ? themeText
          ? themeText.toUpperCase()
          : "#FF7A00"
        : undefined,
    };
  });

function parseUpdateRestaurantBody(body) {
  return parseBody(updateRestaurantSchema, body);
}

var restaurantIdParamsSchema = z.object({
  id: positiveIntId,
});

var menuSuspendedSchema = z
  .object({
    suspended: z.union([z.boolean(), z.number(), z.string()]).optional(),
    menu_suspended: z.union([z.boolean(), z.number(), z.string()]).optional(),
  })
  .superRefine(function (data, ctx) {
    var hasSuspended = data.suspended !== undefined && data.suspended !== null;
    var hasMenuSuspended = data.menu_suspended !== undefined && data.menu_suspended !== null;
    if (!hasSuspended && !hasMenuSuspended) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Indiquez suspended ou menu_suspended.",
      });
      return;
    }
    var raw = hasSuspended ? data.suspended : data.menu_suspended;
    if (parseBoolTinyint(raw) === null) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: BOOL_TINYINT_MESSAGE,
      });
    }
  })
  .transform(function (data) {
    var raw = data.suspended != null ? data.suspended : data.menu_suspended;
    return parseBoolTinyint(raw);
  });

function parseRestaurantIdParams(params) {
  return parseParams(restaurantIdParamsSchema, params);
}

function parseMenuSuspendedBody(body) {
  return parseBody(menuSuspendedSchema, body);
}

module.exports = {
  parseUpdateRestaurantBody: parseUpdateRestaurantBody,
  parseRestaurantIdParams: parseRestaurantIdParams,
  parseMenuSuspendedBody: parseMenuSuspendedBody,
};
