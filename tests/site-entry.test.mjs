import assert from "node:assert/strict";
import test from "node:test";
import { isApplicationEntry } from "../app/site-entry.ts";

test("l’accueil reste public sans intercepter les liens de connexion existants", () => {
  const sections = ["Accueil", "Utilisateurs", "Ma boîte à outils"];
  assert.equal(isApplicationEntry("", "", sections), false);
  assert.equal(isApplicationEntry("", "#fonctionnalites", sections), false);
  assert.equal(isApplicationEntry("", "#plateforme", sections), false);
  assert.equal(isApplicationEntry("", "#gestion-projet", sections), false);
  assert.equal(isApplicationEntry("", "#abonnements", sections), false);
  assert.equal(isApplicationEntry("?auth=recovery", "#access_token=secret&type=recovery", sections), true);
  assert.equal(isApplicationEntry("?auth=verify", "", sections), true);
  assert.equal(isApplicationEntry("", "#error_code=otp_expired", sections), true);
  assert.equal(isApplicationEntry("", "#Ma%20bo%C3%AEte%20%C3%A0%20outils", sections), true);
});
