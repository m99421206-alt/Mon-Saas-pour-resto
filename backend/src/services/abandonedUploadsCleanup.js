/**
 * Nettoyage des images téléversées puis abandonnées.
 *
 * Problème : chaque upload est inscrit dans upload_files (quota de 100 images
 * par restaurant). Si le restaurateur annule son formulaire, l'image reste sur
 * le disque ET dans le registre : elle consomme le quota pour toujours.
 *
 * Règles de sécurité :
 *  1. Seules les images INSCRITES dans upload_files sont candidates (jamais un
 *     fichier inconnu du registre, ni un fichier hors du dossier uploads).
 *  2. Délai de grâce : l'image doit avoir plus de `graceHours` heures (défaut 48 h),
 *     pour ne jamais supprimer une image en cours d'utilisation dans un formulaire.
 *  3. Non utilisée nulle part : ni logo, ni bannière, ni plat, ni taille de plat,
 *     quel que soit le restaurant. La vérification est refaite juste avant
 *     chaque suppression (si l'image vient d'être utilisée, elle est conservée).
 *  4. Nom de fichier conforme au format généré par l'upload (sinon ignoré).
 *  5. Simulation par défaut : rien n'est supprimé sans `apply: true`.
 *
 * Suppression = fichier principal + miniatures -128w/-400w/-800w + ligne du
 * registre (le quota est libéré même si le fichier avait déjà disparu).
 * Chaque opération est journalisée (logger) et un résumé est inscrit dans
 * audit_logs (action media.orphan_cleanup).
 */

"use strict";

var fs = require("fs/promises");
var path = require("path");
var { deleteVariantsForUploadUrl } = require("../utils/uploadImageVariants");
var { appendAudit, AUDIT_ACTIONS, ACTOR_TYPES } = require("../utils/auditLog");

var DEFAULT_GRACE_HOURS = 48;
var DEFAULT_LIMIT = 500;
var SAFE_UPLOAD_FILENAME = /^[0-9]{10,16}-[0-9]{1,10}\.(webp|jpg|jpeg|png)$/i;
var DEFAULT_UPLOADS_DIR = path.join(__dirname, "../../uploads");

var REFERENCE_CONDITIONS =
  "NOT EXISTS (SELECT 1 FROM products p WHERE p.image = f.url) " +
  "AND NOT EXISTS (SELECT 1 FROM product_variants v WHERE v.image = f.url) " +
  "AND NOT EXISTS (SELECT 1 FROM restaurants r WHERE r.logo_url = f.url OR r.banner_url = f.url)";

async function findAbandonedUploads(pool, options) {
  var graceHours = Number(options && options.graceHours);
  if (!Number.isFinite(graceHours) || graceHours < 0) graceHours = DEFAULT_GRACE_HOURS;
  var limit = Math.min(5000, Math.max(1, Math.round(Number(options && options.limit) || DEFAULT_LIMIT)));
  var rid = Number(options && options.restaurantId);
  var byRestaurant = Number.isInteger(rid) && rid > 0;
  var [rows] = await pool.query(
    "SELECT f.id, f.restaurant_id, f.filename, f.url, f.created_at FROM upload_files f " +
      "WHERE f.created_at < (NOW() - INTERVAL ? MINUTE) AND " +
      (byRestaurant ? "f.restaurant_id = ? AND " : "") +
      REFERENCE_CONDITIONS +
      " ORDER BY f.id ASC LIMIT ?",
    byRestaurant ? [Math.round(graceHours * 60), rid, limit] : [Math.round(graceHours * 60), limit],
  );
  return rows;
}

async function isStillUnused(pool, uploadId) {
  var [rows] = await pool.query(
    "SELECT f.id FROM upload_files f WHERE f.id = ? AND " + REFERENCE_CONDITIONS + " LIMIT 1",
    [uploadId],
  );
  return rows.length === 1;
}

async function unlinkIfPresent(filePath) {
  try {
    await fs.unlink(filePath);
    return true;
  } catch (err) {
    if (err && err.code === "ENOENT") return false;
    throw err;
  }
}

/**
 * @param {import("mysql2/promise").Pool} pool
 * @param {{ apply?: boolean, graceHours?: number, limit?: number, uploadsDir?: string, restaurantId?: number,
 *           logger?: (line: string) => void, audit?: boolean }} options
 */
async function cleanupAbandonedUploads(pool, options) {
  var opts = options || {};
  var apply = opts.apply === true;
  var uploadsDir = opts.uploadsDir || DEFAULT_UPLOADS_DIR;
  var log = typeof opts.logger === "function" ? opts.logger : function () {};
  var graceHours = Number.isFinite(Number(opts.graceHours)) ? Number(opts.graceHours) : DEFAULT_GRACE_HOURS;

  var candidates = await findAbandonedUploads(pool, {
    graceHours: graceHours,
    limit: opts.limit,
    restaurantId: opts.restaurantId,
  });
  var summary = {
    mode: apply ? "suppression" : "simulation",
    grace_hours: graceHours,
    candidates: candidates.length,
    deleted: 0,
    missing_files: 0,
    skipped_now_used: 0,
    skipped_unsafe_name: 0,
    errors: 0,
    by_restaurant: {},
  };

  for (var i = 0; i < candidates.length; i += 1) {
    var row = candidates[i];
    var filename = path.basename(String(row.filename || ""));
    var label = "upload #" + row.id + " resto #" + row.restaurant_id + " " + filename;

    if (!SAFE_UPLOAD_FILENAME.test(filename) || String(row.url) !== "/uploads/" + filename) {
      summary.skipped_unsafe_name += 1;
      log("IGNORÉ (nom non conforme) " + label);
      continue;
    }

    if (!apply) {
      log("À SUPPRIMER (simulation) " + label + " créé le " + new Date(row.created_at).toISOString());
      continue;
    }

    try {
      // Revérification juste avant suppression (course avec un enregistrement en cours).
      if (!(await isStillUnused(pool, row.id))) {
        summary.skipped_now_used += 1;
        log("CONSERVÉ (utilisé entre-temps) " + label);
        continue;
      }
      var existed = await unlinkIfPresent(path.join(uploadsDir, filename));
      await deleteVariantsForUploadUrl(row.url, uploadsDir);
      await pool.query("DELETE FROM upload_files WHERE id = ? LIMIT 1", [row.id]);
      summary.deleted += 1;
      if (!existed) summary.missing_files += 1;
      var rid = String(row.restaurant_id);
      summary.by_restaurant[rid] = (summary.by_restaurant[rid] || 0) + 1;
      log("SUPPRIMÉ " + label + (existed ? "" : " (fichier déjà absent, quota libéré)"));
    } catch (err) {
      summary.errors += 1;
      log("ERREUR " + label + " : " + (err && err.message ? err.message : err));
    }
  }

  if (apply && summary.deleted > 0 && opts.audit !== false) {
    await appendAudit({
      userId: null,
      restaurantId: null,
      actorType: ACTOR_TYPES.SYSTEM,
      action: AUDIT_ACTIONS.UPLOAD_ORPHAN_CLEANUP,
      detail:
        "Nettoyage automatique : " +
        summary.deleted +
        " image(s) abandonnée(s) supprimée(s) (délai de grâce " +
        graceHours +
        " h) — par restaurant : " +
        JSON.stringify(summary.by_restaurant),
    });
  }

  return summary;
}

module.exports = {
  DEFAULT_GRACE_HOURS: DEFAULT_GRACE_HOURS,
  SAFE_UPLOAD_FILENAME: SAFE_UPLOAD_FILENAME,
  findAbandonedUploads: findAbandonedUploads,
  cleanupAbandonedUploads: cleanupAbandonedUploads,
};
