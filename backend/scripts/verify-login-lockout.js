/**
 * Vérifie le verrouillage des connexions (utils/loginLockout.js) derrière nginx.
 *
 * - 5 échecs → verrouillage (429)
 * - un X-Forwarded-For forgé ne permet pas de contourner le verrouillage
 * - un attaquant ne peut pas verrouiller une victime en usurpant son IP
 * - les journaux (audit + console) enregistrent l'IP réelle
 *
 * Aucune base de données (pool MySQL simulé en mémoire), aucun .env lu,
 * aucun réseau externe : serveur de test sur 127.0.0.1, port aléatoire.
 *
 * Usage (depuis la racine du projet) : node backend/scripts/verify-login-lockout.js
 * Usage (depuis backend/)            : node scripts/verify-login-lockout.js
 */

"use strict";

var path = require("path");
var http = require("http");

// Variables propres à ce processus de test (aucun .env n'est lu ni modifié).
process.env.JWT_SECRET = "verify_login_lockout_" + "x".repeat(40);
process.env.ADMIN_EMAILS = "admin@example.test";
delete process.env.NODE_ENV;
delete process.env.LOGIN_MAX_ATTEMPTS;
delete process.env.LOGIN_LOCKOUT_MINUTES;

var SRC = path.join(__dirname, "../src");
var bcrypt = require("bcryptjs");
var express = require("express");

// --- Base de données simulée : remplace config/database.js dans le cache de require ---
var GOOD_PASSWORD = "BonMotDePasse!1";
var PASSWORD_HASH = bcrypt.hashSync(GOOD_PASSWORD, 4);
var auditDetails = [];

var fakePool = {
  query: async function (sql, params) {
    if (/FROM users WHERE email/.test(sql)) {
      var email = params[0];
      if (email.endsWith("@example.test") && email.indexOf("inconnu") !== 0) {
        return [[{
          id: email.length,
          email: email,
          full_name: null,
          phone: null,
          password: PASSWORD_HASH,
          account_status: "active",
        }]];
      }
      return [[]];
    }
    if (/FROM restaurants r WHERE r.user_id/.test(sql)) {
      return [[]];
    }
    if (/INSERT INTO audit_logs/.test(sql)) {
      auditDetails.push(params[3]);
      return [{}];
    }
    return [[]];
  },
};

var dbPath = require.resolve(path.join(SRC, "config/database.js"));
require.cache[dbPath] = {
  id: dbPath,
  filename: dbPath,
  loaded: true,
  exports: {
    getPool: function () { return fakePool; },
    ping: async function () { return { ok: 1 }; },
  },
};

var authController = require(path.join(SRC, "controllers/authController.js"));
var logAdminAccessDenied = require(path.join(SRC, "utils/platformAdmin.js")).logAdminAccessDenied;

// --- Application de test : même réglage "trust proxy" que server.js en production ---
var app = express();
app.set("trust proxy", 1);
app.use(express.json());
app.post("/api/auth/login", authController.login);
app.get("/admin-probe", function (req, res) {
  logAdminAccessDenied(req, "x@example.test", "test");
  res.end();
});

/**
 * Simule nginx : proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for
 * → "<valeur envoyée par le client>, <IP réelle>".
 */
function send(port, opts) {
  var xff = opts.spoofXff ? opts.spoofXff + ", " + opts.realIp : opts.realIp;
  var method = opts.method || "POST";
  var body = method === "POST" ? JSON.stringify({ email: opts.email, password: opts.password }) : "";
  return new Promise(function (resolve, reject) {
    var req = http.request(
      {
        host: "127.0.0.1",
        port: port,
        path: opts.path || "/api/auth/login",
        method: method,
        headers: {
          "Content-Type": "application/json",
          "Content-Length": Buffer.byteLength(body),
          "X-Forwarded-For": xff,
        },
      },
      function (res) {
        res.resume();
        res.on("end", function () { resolve(res.statusCode); });
      },
    );
    req.on("error", reject);
    req.end(body);
  });
}

var passed = 0;
var failed = 0;
function check(name, condition, info) {
  if (condition) passed += 1; else failed += 1;
  console.log("  " + (condition ? "OK   " : "ÉCHEC") + " " + name + (info ? "  — " + info : ""));
}

async function run(port) {
  // TEST 1 — cinq échecs déclenchent le verrouillage
  console.log("TEST 1 : cinq échecs déclenchent le verrouillage");
  var s1 = [];
  for (var i = 0; i < 6; i += 1) {
    s1.push(await send(port, { realIp: "203.0.113.10", email: "t1@example.test", password: "faux" }));
  }
  check("essais 1-4 → 401", s1.slice(0, 4).every(function (s) { return s === 401; }), s1.join(","));
  check("essai 5 → 429 (verrouillage)", s1[4] === 429);
  check("essai 6 → 429 (toujours verrouillé)", s1[5] === 429);
  var during = await send(port, { realIp: "203.0.113.10", email: "t1@example.test", password: GOOD_PASSWORD });
  check("bon mot de passe pendant le verrouillage → 429", during === 429, "HTTP " + during);

  // TEST 2 — changer X-Forwarded-For ne contourne pas le verrouillage
  console.log("TEST 2 : X-Forwarded-For différent à chaque essai (même attaquant réel)");
  var s2 = [];
  for (var j = 1; j <= 7; j += 1) {
    s2.push(await send(port, { realIp: "203.0.113.20", spoofXff: "10.66.0." + j, email: "t2@example.test", password: "faux" }));
  }
  check("verrouillage atteint malgré l'en-tête forgé (429 dès le 5e essai)", s2[4] === 429 && s2[6] === 429, s2.join(","));

  // TEST 3 — un attaquant ne peut pas verrouiller une victime en usurpant son IP
  console.log("TEST 3 : l'attaquant (203.0.113.30) se fait passer pour l'IP de la victime (198.51.100.7)");
  for (var k = 0; k < 6; k += 1) {
    await send(port, { realIp: "203.0.113.30", spoofXff: "198.51.100.7", email: "victime@example.test", password: "faux" });
  }
  var victim = await send(port, { realIp: "198.51.100.7", email: "victime@example.test", password: GOOD_PASSWORD });
  check("la victime se connecte normalement depuis sa vraie IP → 200", victim === 200, "HTTP " + victim);
  var attacker = await send(port, { realIp: "203.0.113.30", email: "victime@example.test", password: GOOD_PASSWORD });
  check("seul l'attaquant (sa vraie IP) est verrouillé → 429", attacker === 429, "HTTP " + attacker);

  // TEST 4 — les journaux enregistrent l'IP réelle
  console.log("TEST 4 : IP enregistrée dans les journaux");
  auditDetails.length = 0;
  await send(port, { realIp: "203.0.113.40", spoofXff: "6.6.6.6", email: "inconnu4@example.test", password: "faux" });
  var loginAudit = auditDetails.find(function (d) { return /inconnu4/.test(d || ""); }) || "";
  check("audit échec de connexion : ip=203.0.113.40 (pas 6.6.6.6)", /ip=203\.0\.113\.40$/.test(loginAudit), loginAudit);

  var warnings = [];
  var originalWarn = console.warn;
  console.warn = function (msg) { warnings.push(String(msg)); };
  auditDetails.length = 0;
  try {
    await send(port, { realIp: "203.0.113.41", spoofXff: "6.6.6.6", method: "GET", path: "/admin-probe" });
    await new Promise(function (r) { setTimeout(r, 50); });
  } finally {
    console.warn = originalWarn;
  }
  var consoleLine = warnings.find(function (m) { return /Accès admin refusé/.test(m); }) || "";
  check("log console accès admin refusé : ip=203.0.113.41", /ip=203\.0\.113\.41 /.test(consoleLine), (consoleLine.match(/ip=[^ ]+/) || [""])[0]);
  var adminAudit = auditDetails.find(function (d) { return /Accès admin refusé/.test(d || ""); }) || "";
  check("audit accès admin refusé : ip=203.0.113.41", /ip=203\.0\.113\.41,/.test(adminAudit), (adminAudit.match(/ip=[^,]+/) || [""])[0]);
}

var server = app.listen(0, "127.0.0.1", function () {
  run(server.address().port)
    .catch(function (err) {
      failed += 1;
      console.error("[verify-login-lockout] Erreur inattendue :", err && err.message ? err.message : err);
    })
    .finally(function () {
      server.close();
      console.log("Résultat : " + passed + " OK, " + failed + " échec(s)");
      process.exitCode = failed ? 1 : 0;
    });
});
