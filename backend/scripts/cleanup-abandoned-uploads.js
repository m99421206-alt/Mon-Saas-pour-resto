/**
 * Supprime les images téléversées puis abandonnées (jamais utilisées comme logo,
 * bannière, photo de plat ou de taille) après un délai de grâce, et libère le
 * quota d'images du restaurant. Détails et règles : src/services/abandonedUploadsCleanup.js
 *
 * Usage (depuis backend/) :
 *   node scripts/cleanup-abandoned-uploads.js                     # simulation (rien n'est supprimé)
 *   node scripts/cleanup-abandoned-uploads.js --yes               # suppression réelle
 *   node scripts/cleanup-abandoned-uploads.js --yes --grace-hours=72 --limit=200
 *
 * Planification proposée (cron quotidien, à valider avant installation sur le VPS) :
 *   30 3 * * * cd /var/www/africamenu/backend && /usr/bin/node scripts/cleanup-abandoned-uploads.js --yes >> /var/log/africamenu/uploads-cleanup.log 2>&1
 *
 * Code de sortie : 0 succès, 1 erreur(s) pendant le nettoyage, 2 configuration invalide.
 */

"use strict";

require("dotenv").config({ path: require("path").join(__dirname, "../.env") });

var { getPool } = require("../src/config/database");
var { cleanupAbandonedUploads, DEFAULT_GRACE_HOURS } = require("../src/services/abandonedUploadsCleanup");

var MIN_GRACE_HOURS = 24;

function readArg(name) {
  var prefix = "--" + name + "=";
  var hit = process.argv.find(function (a) {
    return a.indexOf(prefix) === 0;
  });
  return hit ? hit.slice(prefix.length) : undefined;
}

function stamp() {
  return new Date().toISOString();
}

async function main() {
  var apply = process.argv.indexOf("--yes") !== -1;
  var grace = readArg("grace-hours");
  var graceHours = grace === undefined ? Number(process.env.UPLOAD_ORPHAN_GRACE_HOURS || DEFAULT_GRACE_HOURS) : Number(grace);
  if (!Number.isFinite(graceHours) || graceHours < MIN_GRACE_HOURS) {
    console.error(stamp() + " [uploads-cleanup] Délai de grâce invalide (minimum " + MIN_GRACE_HOURS + " h).");
    process.exitCode = 2;
    return;
  }
  var limit = Number(readArg("limit") || 500);

  console.log(
    stamp() +
      " [uploads-cleanup] Début — mode " +
      (apply ? "SUPPRESSION" : "SIMULATION") +
      ", base « " +
      process.env.DB_NAME +
      " », délai de grâce " +
      graceHours +
      " h",
  );

  var pool = getPool();
  try {
    var summary = await cleanupAbandonedUploads(pool, {
      apply: apply,
      graceHours: graceHours,
      limit: limit,
      logger: function (line) {
        console.log(stamp() + " [uploads-cleanup] " + line);
      },
    });
    console.log(stamp() + " [uploads-cleanup] Résumé " + JSON.stringify(summary));
    if (!apply && summary.candidates > 0) {
      console.log(stamp() + " [uploads-cleanup] Simulation : relancez avec --yes pour supprimer.");
    }
    if (summary.errors > 0) {
      process.exitCode = 1;
    }
  } finally {
    await pool.end();
  }
}

main().catch(function (err) {
  console.error(stamp() + " [uploads-cleanup] Échec : " + (err && err.message ? err.message : err));
  process.exitCode = 1;
});
