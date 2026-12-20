import assert from "node:assert/strict";
import test from "node:test";
import { isPendingPlatformUser } from "../app/admin-users.ts";

test("les comptes sans métier apparaissent parmi les utilisateurs, sans masquer les vraies demandes", () => {
  const user = { id: "user-1", role: "En attente" };
  assert.equal(isPendingPlatformUser(user, []), false);
  assert.equal(isPendingPlatformUser({ ...user, hasPendingMembershipRequest: true }, []), true);
  assert.equal(isPendingPlatformUser(user, [{ accountUserId: "user-1" }]), true);
  assert.equal(isPendingPlatformUser(user, [{ accountUserId: "user-2" }]), false);
  assert.equal(isPendingPlatformUser({ ...user, role: "Admin métier", hasPendingMembershipRequest: true }, []), false);
});
