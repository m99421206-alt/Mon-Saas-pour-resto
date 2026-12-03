/**
 * Validation produits menu.
 */

"use strict";

var { z } = require("zod");
var { parseBody, parseParams } = require("./helpers");
var { positiveIntId, boolTinyintInput, optionalBoolTinyintField } = require("./common");
var { normalizeStoredImageUrl } = require("../utils/imageUrlValidation");
var { MAX_PRODUCT_PRICE_CFA } = require("../config/productPricing");

var PRICE_TYPE_MESSAGE = "Le prix doit être un nombre positif ou nul.";
var PRICE_MIN_MESSAGE = "Le prix ne peut pas être négatif.";
var PRICE_MAX_MESSAGE =
  "Le prix ne doit pas dépasser " +
  MAX_PRODUCT_PRICE_CFA.toLocaleString("fr-FR").replace(/\s/g, " ") +
  " F CFA. Vérifiez qu’il n’y a pas un zéro de trop.";

/** Prix d'un plat ou d'une taille : nombre fini, 0 ≤ prix ≤ MAX_PRODUCT_PRICE_CFA. */
function priceField() {
  return z.coerce
    .number({ error: PRICE_TYPE_MESSAGE })
    .finite(PRICE_TYPE_MESSAGE)
    .min(0, PRICE_MIN_MESSAGE)
    .max(MAX_PRODUCT_PRICE_CFA, PRICE_MAX_MESSAGE);
}

var variantSchema = z.object({
  name: z.string().trim().min(1).max(100),
  price: priceField(),
  image: z.union([z.string(), z.null()]).optional(),
});

var productBodySchema = z
  .object({
    name: z
      .string({ required_error: "Le nom du produit est requis." })
      .trim()
      .min(1, "Le nom du produit est requis.")
      .max(255, "Le nom ne doit pas dépasser 255 caractères."),
    description: z.union([z.string(), z.null()]).optional(),
    price: priceField(),
    category_id: positiveIntId,
    image: z.union([z.string(), z.null()]).optional(),
    has_sizes: optionalBoolTinyintField,
    is_visible: optionalBoolTinyintField,
    variants: z.array(variantSchema).max(24).optional(),
  })
  .superRefine(function (data, ctx) {
    var image = normalizeStoredImageUrl(data.image);
    if (image === false) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Image invalide. Utilisez une image uploadée par AfricaMenu.",
        path: ["image"],
      });
    }
  })
  .transform(function (data) {
    var description =
      data.description == null
        ? null
        : String(data.description).trim().slice(0, 5000) || null;
    var hasSizes = data.has_sizes != null ? data.has_sizes : 1;
    var variants = [];
    if (Array.isArray(data.variants)) {
      data.variants.forEach(function (item) {
        if (
          item &&
          item.name &&
          Number.isFinite(item.price) &&
          item.price >= 0
        ) {
          variants.push({
            name: item.name.trim().slice(0, 100),
            price: Number(Number(item.price).toFixed(2)),
            image: null,
            sort_order: variants.length,
          });
        }
      });
    }
    if (hasSizes && !variants.length) {
      hasSizes = 0;
    }
    return {
      name: data.name.trim(),
      description: description,
      price: Number(Number(data.price).toFixed(2)),
      categoryId: data.category_id,
      image: normalizeStoredImageUrl(data.image),
      hasSizes: hasSizes,
      isVisible: data.is_visible != null ? data.is_visible : 1,
      variants: variants,
    };
  });

var productVisibilityBodySchema = z
  .object({
    is_visible: boolTinyintInput,
  })
  .transform(function (data) {
    return {
      isVisible: data.is_visible,
    };
  });

var productIdParamsSchema = z.object({
  id: positiveIntId,
});

function parseProductBody(body) {
  return parseBody(productBodySchema, body);
}

function parseProductVisibilityBody(body) {
  return parseBody(productVisibilityBodySchema, body);
}

function parseProductIdParams(params) {
  return parseParams(productIdParamsSchema, params);
}

module.exports = {
  parseProductBody: parseProductBody,
  parseProductVisibilityBody: parseProductVisibilityBody,
  parseProductIdParams: parseProductIdParams,
};
