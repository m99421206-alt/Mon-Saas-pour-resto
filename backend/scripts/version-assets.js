/**
 * Versionnage des fichiers JS / CSS par empreinte de contenu (cache-busting).
 *
 * nginx sert /frontend/ et /assets/ avec « expires 30d » : sans paramètre de
 * version, un navigateur peut garder jusqu'à 30 jours une ancienne version d'un
 * script après une mise en production. Ce script ajoute ou met à jour
 * « ?v=<empreinte> » sur chaque référence locale à un .js ou .css :
 *   - <script src> et <link href> des pages HTML ;
 *   - @import url("...") des fichiers CSS ;
 *   - chaînes "/frontend/js/....js?v=..." chargées dynamiquement par un script.
 * L'empreinte = 10 premiers caractères du SHA-256 du contenu (fins de ligne
 * normalisées en LF : même valeur sous Windows et sur le VPS). Un fichier
 * inchangé garde donc la même URL (cache conservé) ; un fichier modifié change
 * d'URL (téléchargé de nouveau). Aucune modification nginx nécessaire.
 *
 * Usage (depuis backend/) :
 *   node scripts/version-assets.js           # met à jour les références
 *   node scripts/version-assets.js --check   # vérifie seulement (code 1 si à refaire)
 * À lancer après toute modification d'un fichier JS / CSS, avant le commit.
 */

"use strict";

var fs = require("fs");
var path = require("path");
var crypto = require("crypto");

var ROOT = path.resolve(__dirname, "../..");
var SCAN_DIRS = ["frontend/pages", "frontend/css", "frontend/js", "assets/css", "assets/js"];
var ROOT_FILES = ["index.html"];
var SKIP_DIRS = new Set(["node_modules", "vendor"]);

function listFiles() {
  var out = ROOT_FILES.map(function (f) {
    return path.join(ROOT, f);
  }).filter(function (f) {
    return fs.existsSync(f);
  });
  function walk(dir) {
    if (!fs.existsSync(dir)) return;
    fs.readdirSync(dir, { withFileTypes: true }).forEach(function (entry) {
      var full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (!SKIP_DIRS.has(entry.name)) walk(full);
      } else if (/\.(html|css|js)$/i.test(entry.name)) {
        out.push(full);
      }
    });
  }
  SCAN_DIRS.forEach(function (d) {
    walk(path.join(ROOT, d));
  });
  return out;
}

/** Contenu courant d'un fichier : version en mémoire (store) si déjà réécrite, sinon disque. */
function readText(absPath, store) {
  if (store && store.has(absPath)) return store.get(absPath);
  return fs.readFileSync(absPath, "utf8");
}

function contentHash(absPath, store) {
  var text = readText(absPath, store).replace(/\r\n/g, "\n");
  return crypto.createHash("sha256").update(text, "utf8").digest("hex").slice(0, 10);
}

/** Résout une référence (absolue « /frontend/... » ou relative) vers un fichier du dépôt. */
function resolveRef(ref, fromFile) {
  var clean = ref.split("?")[0].split("#")[0];
  var abs = clean.charAt(0) === "/" ? path.join(ROOT, clean) : path.resolve(path.dirname(fromFile), clean);
  if (abs.indexOf(ROOT) !== 0 || !fs.existsSync(abs) || !fs.statSync(abs).isFile()) return null;
  return abs;
}

// 1 = préfixe, 2 = chemin, 3 = query éventuelle, 4 = suffixe
var PATTERNS = {
  html: [/(<(?:script|link)\b[^>]*?\s(?:src|href)=")((?:\/(?:frontend|assets)\/)[^"?#]+\.(?:js|css))(\?[^"#]*)?(")/gi],
  css: [/(@import\s+url\(\s*["']?)([^"')?#]+\.css)(\?[^"')#]*)?(["']?\s*\))/gi],
  js: [/(["'])(\/(?:frontend|assets)\/[^"'?#\s]+\.(?:js|css))(\?[^"'#\s]*)?(["'])/g],
};

function withVersion(query, hash) {
  var params = (query || "").replace(/^\?/, "").split("&").filter(function (p) {
    return p && p.indexOf("v=") !== 0;
  });
  params.unshift("v=" + hash);
  return "?" + params.join("&");
}

function processFile(absPath, hashes, problems, store) {
  var ext = path.extname(absPath).slice(1).toLowerCase();
  var patterns = PATTERNS[ext];
  if (!patterns) return false;
  var original = readText(absPath, store);
  var updated = original;
  patterns.forEach(function (re) {
    updated = updated.replace(re, function (all, pre, ref, query, post) {
      var target = resolveRef(ref, absPath);
      if (!target) {
        problems.push(path.relative(ROOT, absPath) + " → fichier introuvable : " + ref);
        return all;
      }
      if (!hashes.has(target)) hashes.set(target, contentHash(target, store));
      return pre + ref + withVersion(query, hashes.get(target)) + post;
    });
  });
  if (updated !== original) {
    store.set(absPath, updated);
    return true;
  }
  return false;
}

function run(options) {
  var check = Boolean(options && options.check);
  var files = listFiles();
  var changed = new Set();
  var problems = [];
  // Tout est calculé en mémoire ; les fichiers ne sont écrits qu'à la fin,
  // et jamais en mode --check.
  var store = new Map();

  // Itère jusqu'à stabilité : modifier une référence change l'empreinte du
  // fichier qui la contient (ex. CSS importé → CSS parent → page HTML).
  for (var pass = 0; pass < 6; pass += 1) {
    var hashes = new Map();
    var passChanged = 0;
    problems.length = 0;
    files.forEach(function (f) {
      if (processFile(f, hashes, problems, store)) {
        changed.add(f);
        passChanged += 1;
      }
    });
    if (!passChanged) break;
  }

  if (!check) {
    changed.forEach(function (f) {
      fs.writeFileSync(f, store.get(f), "utf8");
    });
  }

  return {
    changed: Array.from(changed).map(function (f) {
      return path.relative(ROOT, f).replace(/\\/g, "/");
    }),
    problems: problems.slice(),
  };
}

if (require.main === module) {
  var check = process.argv.indexOf("--check") !== -1;
  var result = run({ check: check });
  result.problems.forEach(function (p) {
    console.error("[assets] " + p);
  });
  if (check) {
    if (result.changed.length) {
      console.error("[assets] Versions obsolètes dans : " + result.changed.join(", "));
      console.error("[assets] Lancez : node scripts/version-assets.js");
      process.exitCode = 1;
    } else {
      console.log("[assets] Toutes les références JS/CSS sont à jour.");
    }
  } else {
    console.log("[assets] " + result.changed.length + " fichier(s) mis à jour" + (result.changed.length ? " : " + result.changed.join(", ") : "."));
  }
  if (result.problems.length) process.exitCode = 1;
}

module.exports = { run: run, contentHash: contentHash };
