/* eslint-disable @typescript-eslint/no-explicit-any */
import { canUploadProjectArea, classRank, invoiceTransitionAllowed, isMissionEligible } from "./policy.ts";

export interface V1Env {
  DB: D1Database;
  BUCKET: R2Bucket;
  AUTH_USER_ID?: string;
  OWNER_BOOTSTRAP_EMAIL?: string;
  OWNER_BOOTSTRAP_TOKEN?: string;
  EUREKA_TEST_MODE?: string;
  EUREKA_LOCAL_READ_ONLY?: string;
}

type Role = "freelance" | "mandataire" | "admin_metier" | "admin_eureka";
type Auth = { id: string; subject: string; email: string; name: string; globalAdmin: boolean };
type Membership = { id: string; trade_id: string; role: Exclude<Role, "admin_eureka"> | "specialiste_metier"; status: string; project_class: string | null; credits: number; reserved_credits: number; rating: number };

const jsonHeaders = { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" };
const allowedProjectAreas = new Set(["cahier_des_charges", "mission", "documents", "suivi"]);
const allowedExtensions = new Set(["doc", "docx", "xls", "xlsx", "pdf", "one", "onepkg", "step", "stp", "ipt", "iam", "dwg", "dxf", "zip"]);
const maxUploadBytes = 20 * 1024 * 1024;
// Documents d'inscription professionnelle
const maxRegistrationUploadBytes = 10 * 1024 * 1024;

const registrationDocumentExtensions = {
  cv: new Set(["pdf", "docx"]),
  diploma: new Set(["pdf", "jpg", "jpeg", "png"]),
  professional_proof: new Set(["pdf", "jpg", "jpeg", "png"]),
  additional_document: new Set(["pdf", "docx", "jpg", "jpeg", "png"]),
};
// Cloudflare Workers currently caps WebCrypto PBKDF2 at 100,000 iterations.
// Keep this value centralized so registration and password changes stay compatible.
const passwordIterations = 100_000;
const defaultTypography = {
  title: 28,
  subtitle: 20,
  body: 14,
  secondary: 12,
  button: 13,
  tab: 13,
  input: 14,
  table: 13,
  card: 15,
};

function defaultSpecification(title: string) {
  return {
    projectName: title, reference: "", client: "", manager: "", createdAt: now().slice(0, 10), version: "1.0",
    need: "", context: "", problem: "", mainObjective: "", secondaryObjectives: "", expectedResults: "",
    included: "", excluded: "", limits: "", functionalRequirements: "", technicalRequirements: "",
    designConstraints: "", manufacturingConstraints: "", costConstraints: "", scheduleConstraints: "",
    plans: "", technicalDocuments: "", prototypes: "", otherDeliverables: "",
    mainSteps: "", plannedDates: "", validationMilestones: "",
    successConditions: "", acceptanceCriteria: "", validationOwner: "",
    observations: "", referenceDocuments: "",
  };
}

function reply(data: unknown, status = 200) { return new Response(JSON.stringify(data), { status, headers: jsonHeaders }); }
function fail(error: string, status: number, code = "request_rejected") { return reply({ error, code }, status); }
function id(prefix: string) { return `${prefix}_${crypto.randomUUID()}`; }
function now() { return new Date().toISOString(); }
function cleanText(value: unknown, max = 160) { return typeof value === "string" ? value.trim().replace(/[\u0000-\u001f\u007f]/g, "").slice(0, max) : ""; }
function email(value: string) { return value.trim().toLowerCase(); }
function isClass(value: unknown): value is string { return typeof value === "string" && Object.hasOwn(classRank, value); }
function int(value: unknown, min: number, max: number) { const n = Number(value); return Number.isInteger(n) && n >= min && n <= max ? n : null; }
function cents(value: unknown) { const n = Number(value); return Number.isInteger(n) && n >= 0 && n <= 1_000_000_000 ? n : null; }
async function body(request: Request) { try { return await request.json() as Record<string, unknown>; } catch { return null; } }
function identifierBase(value: string) { return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, ".").replace(/^\.|\.$/g, "").slice(0, 48) || "utilisateur"; }
async function generateEurekaEmail(env: V1Env, displayName: string) { const base = identifierBase(displayName); for (let suffix = 0; suffix < 1000; suffix++) { const candidate = `${base}${suffix ? `.${suffix + 1}` : ""}@eureka.test`; if (!await env.DB.prepare("SELECT 1 ok FROM users WHERE eureka_email=? COLLATE NOCASE").bind(candidate).first()) return candidate; } throw new Error("eureka_identifier_exhausted"); }
async function ensureEurekaEmail(env: V1Env, userId: string, displayName: string, current?: unknown) { if (typeof current === "string" && current) return current; const value = await generateEurekaEmail(env, displayName); await env.DB.prepare("UPDATE users SET eureka_email=?,updated_at=? WHERE id=? AND eureka_email IS NULL").bind(value, now(), userId).run(); return (await env.DB.prepare("SELECT eureka_email FROM users WHERE id=?").bind(userId).first<{ eureka_email: string }>())?.eureka_email || value; }

function bytesToBase64Url(bytes: Uint8Array) {
  let binary = ""; for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}
function randomToken(size = 32) { const bytes = new Uint8Array(size); crypto.getRandomValues(bytes); return bytesToBase64Url(bytes); }
async function digest(value: string) { const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)); return bytesToBase64Url(new Uint8Array(bytes)); }
async function passwordHash(password: string, salt: string, iterations = passwordIterations) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: new TextEncoder().encode(salt), iterations }, key, 256);
  return bytesToBase64Url(new Uint8Array(bits));
}
function validPassword(value: unknown): value is string { return typeof value === "string" && value.length >= 10 && value.length <= 128 && /[A-Za-zÀ-ÿ]/.test(value) && /\d/.test(value); }
function cookieValue(request: Request, name: string) { const value = request.headers.get("cookie") || ""; for (const part of value.split(";")) { const [key, ...rest] = part.trim().split("="); if (key === name) return decodeURIComponent(rest.join("=")); } return ""; }
function sessionCookie(token: string, maxAge: number) { return `eureka_session=${encodeURIComponent(token)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`; }
function replyWithCookie(data: unknown, status: number, cookie: string) { const headers = { ...jsonHeaders, "set-cookie": cookie }; return new Response(JSON.stringify(data), { status, headers }); }
function sameOrigin(request: Request) { const origin = request.headers.get("origin"); return !origin || origin === new URL(request.url).origin; }
async function requestFingerprint(request: Request) { const ip = request.headers.get("cf-connecting-ip") || request.headers.get("x-forwarded-for") || "unknown"; return digest(ip); }
async function logSecurity(env: V1Env, userId: string | null, eventType: string, outcome: string, request: Request, metadata?: unknown) {
  await env.DB.prepare("INSERT INTO security_log (id,user_id,event_type,outcome,request_id,ip_hash,metadata_json) VALUES (?,?,?,?,?,?,?)").bind(id("sec"), userId, eventType, outcome, request.headers.get("cf-ray"), await requestFingerprint(request), metadata ? JSON.stringify(metadata).slice(0, 1000) : null).run();
}
async function pendingAdminInvitation(env: V1Env, normalizedEmail: string, invitationCode: string) {
  if (!invitationCode) return null;
  const tokenHash = await digest(invitationCode);
  return env.DB.prepare("SELECT id,trade_id,role FROM admin_invitations WHERE email=? COLLATE NOCASE AND token_hash=? AND status='pending' AND role IN ('admin_eureka','admin_metier') AND (expires_at IS NULL OR expires_at>?)").bind(normalizedEmail, tokenHash, now()).first<Record<string, unknown>>();
}
async function createSession(env: V1Env, userId: string) {
  const token = randomToken(); const expires = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString();
  await env.DB.prepare("INSERT INTO auth_sessions (id,user_id,token_hash,expires_at) VALUES (?,?,?,?)").bind(id("ses"), userId, await digest(token), expires).run();
  return token;
}

async function authenticate(request: Request, env: V1Env): Promise<Auth | Response> {
  if (env.AUTH_USER_ID) {
    const row = await env.DB.prepare("SELECT id,auth_subject,email,display_name,status FROM users WHERE supabase_auth_id=?").bind(env.AUTH_USER_ID).first<Record<string, unknown>>();
    if (!row) return fail("Compte Eurêka introuvable.", 403, "account_not_linked");
    if (row.status !== "active") return fail("Ce compte n’est pas actif.", 403, "account_inactive");
    const globalRole = await env.DB.prepare("SELECT 1 ok FROM global_roles WHERE user_id=? AND role='admin_eureka'").bind(row.id).first();
    return { id: String(row.id), subject: String(row.auth_subject), email: String(row.email), name: String(row.display_name), globalAdmin: Boolean(globalRole) };
  }
  const token = cookieValue(request, "eureka_session");
  if (!token) return fail("Authentification requise.", 401, "authentication_required");
  const tokenHash = await digest(token);
  const row = await env.DB.prepare("SELECT u.id,u.auth_subject,u.email,u.display_name,u.status,s.id session_id FROM auth_sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=? AND s.revoked_at IS NULL AND s.expires_at>?").bind(tokenHash, now()).first<Record<string, unknown>>();
  if (!row) return replyWithCookie({ error: "Session expirée.", code: "authentication_required" }, 401, sessionCookie("", 0));
  if (row.status !== "active") return replyWithCookie({ error: "Ce compte n’est pas actif.", code: "account_inactive" }, 403, sessionCookie("", 0));
  await env.DB.prepare("UPDATE auth_sessions SET last_seen_at=? WHERE id=?").bind(now(), row.session_id).run();
  const globalRole = await env.DB.prepare("SELECT 1 ok FROM global_roles WHERE user_id=? AND role='admin_eureka'").bind(row.id).first();
  return { id: String(row.id), subject: String(row.auth_subject), email: String(row.email), name: String(row.display_name), globalAdmin: Boolean(globalRole) };
}

async function handleAuth(request: Request, env: V1Env, action: string) {
  if (!sameOrigin(request)) return fail("Origine de la requête refusée.", 403, "csrf_rejected");
  if (action === "register" && request.method === "POST") {
    const input = await body(request); if (!input) return fail("Données invalides.", 400);
    const normalizedEmail = email(cleanText(input.email, 254)); const displayName = cleanText(input.name, 120); const password = typeof input.password === "string" ? input.password : ""; const ownerCode = cleanText(input.ownerCode, 200); const invitationCode = cleanText(input.invitationCode, 200);
    if (!normalizedEmail.includes("@") || !displayName || !validPassword(password)) return fail("Nom, e-mail et mot de passe valide sont obligatoires (10 caractères, dont un chiffre).", 400, "validation_error");
    const adminInvitation = invitationCode ? await pendingAdminInvitation(env, normalizedEmail, invitationCode) : null;
    if (invitationCode && !adminInvitation) return fail("Le code d’invitation administrateur est invalide, expiré ou ne correspond pas à cette adresse e-mail.", 403, "admin_invitation_invalid");
    const ownerEmail = email(env.OWNER_BOOTSTRAP_EMAIL || ""); const configuredOwnerCode = cleanText(env.OWNER_BOOTSTRAP_TOKEN, 200); const wantsOwner = Boolean(ownerEmail && normalizedEmail === ownerEmail);
    const existing = await env.DB.prepare("SELECT u.id,ac.user_id credential_user_id,gr.role global_role FROM users u LEFT JOIN account_credentials ac ON ac.user_id=u.id LEFT JOIN global_roles gr ON gr.user_id=u.id AND gr.role='admin_eureka' WHERE u.email=? COLLATE NOCASE").bind(normalizedEmail).first<Record<string, unknown>>();
    if (wantsOwner) {
      if (!configuredOwnerCode || await digest(ownerCode) !== await digest(configuredOwnerCode)) return fail("Le code d’activation propriétaire est invalide.", 403, "owner_code_invalid");
      const globalAdminCount = await env.DB.prepare("SELECT COUNT(*) count FROM global_roles WHERE role='admin_eureka'").first<{ count: number }>();
      const claimsExistingOwner = Boolean(existing?.global_role === "admin_eureka" && !existing?.credential_user_id);
      if (Number(globalAdminCount?.count || 0) > 0 && !claimsExistingOwner) return fail("L’activation propriétaire initiale a déjà été utilisée.", 409, "owner_bootstrap_closed");
    }
    if (existing?.credential_user_id) return fail("Un compte existe déjà avec cette adresse.", 409, "duplicate_account");
    if (existing && !wantsOwner) return fail("Cette adresse est déjà associée à un compte.", 409, "duplicate_account");
    const userId = existing ? String(existing.id) : id("usr"); const salt = randomToken(18); const hash = await passwordHash(password, salt); const eurekaEmail = await generateEurekaEmail(env, displayName);
    if (existing) {
      await env.DB.batch([
        env.DB.prepare("UPDATE users SET display_name=?,eureka_email=COALESCE(eureka_email,?),status='active',updated_at=? WHERE id=?").bind(displayName, eurekaEmail, now(), userId),
        env.DB.prepare("INSERT INTO account_credentials (user_id,password_hash,password_salt,password_iterations) VALUES (?,?,?,?)").bind(userId, hash, salt, passwordIterations)
      ]);
    } else {
      await env.DB.batch([
        env.DB.prepare("INSERT INTO users (id,auth_subject,email,eureka_email,display_name,email_verified,last_login_at) VALUES (?,?,?,?,?,0,?)").bind(userId, `eureka:${userId}`, normalizedEmail, eurekaEmail, displayName, now()),
        env.DB.prepare("INSERT INTO profiles (user_id) VALUES (?)").bind(userId),
        env.DB.prepare("INSERT INTO account_credentials (user_id,password_hash,password_salt,password_iterations) VALUES (?,?,?,?)").bind(userId, hash, salt, passwordIterations)
      ]);
    }
    if (wantsOwner) await env.DB.prepare("INSERT OR IGNORE INTO global_roles (user_id,role) VALUES (?,'admin_eureka')").bind(userId).run();
    const token = await createSession(env, userId); await logSecurity(env, userId, "account.registered", "success", request, { owner: wantsOwner });
    return replyWithCookie({ ok: true, userId, eurekaEmail, owner: wantsOwner, adminApprovalPending: Boolean(adminInvitation) }, 201, sessionCookie(token, 14 * 24 * 60 * 60));
  }
  if (action === "login" && request.method === "POST") {
    const input = await body(request); if (!input) return fail("Données invalides.", 400);
    const normalizedEmail = email(cleanText(input.email, 254)); const password = typeof input.password === "string" ? input.password : ""; const emailHash = await digest(normalizedEmail); const ipHash = await requestFingerprint(request); const since = new Date(Date.now() - 15 * 60 * 1000).toISOString();
    const attempts = await env.DB.prepare("SELECT COUNT(*) count FROM auth_attempts WHERE outcome='failure' AND created_at>? AND (email_hash=? OR ip_hash=?)").bind(since, emailHash, ipHash).first<{ count: number }>();
    if (Number(attempts?.count || 0) >= 5) { await env.DB.prepare("INSERT INTO auth_attempts (id,email_hash,ip_hash,outcome) VALUES (?,?,?,'blocked')").bind(id("att"), emailHash, ipHash).run(); return fail("Trop de tentatives. Réessayez dans 15 minutes.", 429, "rate_limited"); }
    const row = await env.DB.prepare("SELECT u.id,u.status,u.display_name,u.eureka_email,ac.password_hash,ac.password_salt,ac.password_iterations FROM users u JOIN account_credentials ac ON ac.user_id=u.id WHERE u.email=? COLLATE NOCASE OR u.eureka_email=? COLLATE NOCASE").bind(normalizedEmail, normalizedEmail).first<Record<string, unknown>>();
    const candidateHash = await passwordHash(password, row ? String(row.password_salt) : "invalid-account-salt", row ? Number(row.password_iterations) : passwordIterations);
    const valid = Boolean(row && row.status === "active" && candidateHash === row.password_hash);
    await env.DB.prepare("INSERT INTO auth_attempts (id,email_hash,ip_hash,outcome) VALUES (?,?,?,?)").bind(id("att"), emailHash, ipHash, valid ? "success" : "failure").run();
    if (!valid) { await logSecurity(env, row ? String(row.id) : null, "account.login", "failure", request); return fail("Adresse e-mail ou mot de passe incorrect.", 401, "invalid_credentials"); }
    await ensureEurekaEmail(env, String(row!.id), String(row!.display_name), row!.eureka_email); await env.DB.prepare("UPDATE users SET last_login_at=?,updated_at=? WHERE id=?").bind(now(), now(), row!.id).run();
    const token = await createSession(env, String(row!.id)); await logSecurity(env, String(row!.id), "account.login", "success", request);
    return replyWithCookie({ ok: true }, 200, sessionCookie(token, 14 * 24 * 60 * 60));
  }
  if (action === "logout" && request.method === "POST") {
    const token = cookieValue(request, "eureka_session"); if (token) await env.DB.prepare("UPDATE auth_sessions SET revoked_at=? WHERE token_hash=?").bind(now(), await digest(token)).run();
    return replyWithCookie({ ok: true }, 200, sessionCookie("", 0));
  }
  if (action === "forgot-password" && request.method === "POST") {
    const input = await body(request); const normalizedEmail = email(cleanText(input?.email, 254)); const row = await env.DB.prepare("SELECT id FROM users WHERE (email=? COLLATE NOCASE OR eureka_email=? COLLATE NOCASE) AND status='active'").bind(normalizedEmail, normalizedEmail).first<{ id: string }>();
    let resetCode: string | undefined;
    if (row) { resetCode = randomToken(18); await env.DB.batch([env.DB.prepare("UPDATE password_reset_tokens SET used_at=? WHERE user_id=? AND used_at IS NULL").bind(now(), row.id), env.DB.prepare("INSERT INTO password_reset_tokens (id,user_id,token_hash,expires_at) VALUES (?,?,?,?)").bind(id("rst"), row.id, await digest(resetCode), new Date(Date.now() + 30 * 60 * 1000).toISOString())]); await logSecurity(env, row.id, "password.reset_requested", "success", request); }
    return reply({ ok: true, message: "Si ce compte existe, une procédure de réinitialisation a été créée.", ...(env.EUREKA_TEST_MODE === "true" && resetCode ? { resetCode } : {}) });
  }
  if (action === "reset-password" && request.method === "POST") {
    const input = await body(request); const normalizedEmail = email(cleanText(input?.email, 254)); const code = cleanText(input?.code, 200); const password = typeof input?.password === "string" ? input.password : "";
    if (!code || !validPassword(password)) return fail("Code et nouveau mot de passe valide obligatoires.", 400);
    const tokenHash = await digest(code); const row = await env.DB.prepare("SELECT pr.id,pr.user_id FROM password_reset_tokens pr JOIN users u ON u.id=pr.user_id WHERE pr.token_hash=? AND pr.used_at IS NULL AND pr.expires_at>? AND (u.email=? COLLATE NOCASE OR u.eureka_email=? COLLATE NOCASE)").bind(tokenHash, now(), normalizedEmail, normalizedEmail).first<{ id: string; user_id: string }>();
    if (!row) return fail("Le code est invalide ou expiré.", 400, "invalid_reset_code");
    const salt = randomToken(18), hash = await passwordHash(password, salt); await env.DB.batch([env.DB.prepare("UPDATE account_credentials SET password_hash=?,password_salt=?,password_iterations=?,password_updated_at=? WHERE user_id=?").bind(hash, salt, passwordIterations, now(), row.user_id), env.DB.prepare("UPDATE password_reset_tokens SET used_at=? WHERE id=?").bind(now(), row.id), env.DB.prepare("UPDATE auth_sessions SET revoked_at=? WHERE user_id=? AND revoked_at IS NULL").bind(now(), row.user_id)]);
    await logSecurity(env, row.user_id, "password.reset", "success", request); return reply({ ok: true });
  }
  return fail("Méthode non autorisée.", 405);
}

async function memberships(env: V1Env, userId: string) {
  const rows = (await env.DB.prepare("SELECT id,trade_id,role,status,project_class,credits,reserved_credits,rating FROM trade_memberships WHERE user_id=? AND status='active' ORDER BY CASE WHEN role IN ('admin_metier','specialiste_metier') THEN 0 WHEN role='freelance' THEN 1 WHEN role='mandataire' THEN 2 ELSE 3 END, created_at").bind(userId).all<Membership>()).results;
  return rows.map(row => row.role === "specialiste_metier" ? { ...row, role: "admin_metier" as const } : row);
}
async function membership(env: V1Env, userId: string, tradeId: string, roles?: string[]) {
  const all = await memberships(env, userId);
  return all.find(m => m.trade_id === tradeId && (!roles || roles.includes(m.role))) || null;
}
async function requireTradeRole(env: V1Env, auth: Auth, tradeId: string, roles: string[]) {
  if (auth.globalAdmin) return { id: "global", trade_id: tradeId, role: "admin_eureka", status: "active", project_class: null, credits: 0, reserved_credits: 0, rating: 0 } as Membership;
  return membership(env, auth.id, tradeId, roles);
}
async function audit(env: V1Env, auth: Auth, action: string, targetType: string, targetId: string | null, tradeId: string | null, metadata?: unknown) {
  await env.DB.prepare("INSERT INTO admin_audit_log (id,trade_id,actor_user_id,action,target_type,target_id,metadata_json) VALUES (?,?,?,?,?,?,?)")
    .bind(id("aud"), tradeId, auth.id, action, targetType, targetId, metadata ? JSON.stringify(metadata).slice(0, 4000) : null).run();
}
async function notify(env: V1Env, userId: string, tradeId: string | null, kind: string, title: string, message: string, path?: string) {
  await env.DB.prepare("INSERT INTO notifications (id,trade_id,user_id,kind,title,message,target_path) VALUES (?,?,?,?,?,?,?)")
    .bind(id("not"), tradeId, userId, kind, title, message, path || null).run();
}
async function tradeAdminUsers(env: V1Env, tradeId: string) {
  return (await env.DB.prepare("SELECT tm.user_id FROM trade_memberships tm WHERE tm.trade_id=? AND tm.role='admin_metier' AND tm.status='active'").bind(tradeId).all<{ user_id: string }>()).results;
}

async function sessionSummary(env: V1Env, auth: Auth) {
  const queryRows = async<T,>(statement: string, bindings: unknown[] = []): Promise<T[]> => (await env.DB.prepare(statement).bind(...bindings).all<T>()).results;
  const [ownUser, ownMemberships] = await Promise.all([
    env.DB.prepare("SELECT eureka_email FROM users WHERE id=?").bind(auth.id).first<{ eureka_email: string | null }>(),
    memberships(env, auth.id),
  ]);
  const ownEurekaEmail = await ensureEurekaEmail(env, auth.id, auth.name, ownUser?.eureka_email);
  const tradeIds = auth.globalAdmin ? [] : (ownMemberships as Membership[]).map(item => item.trade_id);
  const [trades, pendingAdmin, membershipRequests] = await Promise.all([
    ownMemberships.length || auth.globalAdmin
      ? queryRows<Record<string, unknown>>(`SELECT id,name,status,created_at FROM trades WHERE ${auth.globalAdmin ? "1=1" : `id IN (${tradeIds.map(() => "?").join(",")})`} AND status!='archived' ORDER BY name`, tradeIds)
      : Promise.resolve([] as Record<string, unknown>[]),
    auth.globalAdmin ? Promise.resolve(null) : env.DB.prepare("SELECT ai.id,ai.role,ai.trade_id,t.name trade_name FROM admin_invitations ai LEFT JOIN trades t ON t.id=ai.trade_id WHERE ai.email=? COLLATE NOCASE AND ai.status='pending' AND ai.role IN ('admin_eureka','admin_metier') ORDER BY ai.created_at DESC LIMIT 1").bind(auth.email).first(),
    auth.globalAdmin || tradeIds.length ? Promise.resolve([] as Record<string, unknown>[]) : queryRows<Record<string, unknown>>("SELECT mr.*,u.display_name,u.email,t.name trade_name FROM membership_requests mr JOIN users u ON u.id=mr.user_id JOIN trades t ON t.id=mr.trade_id WHERE mr.user_id=? AND mr.status IN ('pending','needs_information') ORDER BY mr.created_at DESC", [auth.id]),
  ]);
  return { currentUser: { id: auth.id, email: auth.email, eurekaEmail: ownEurekaEmail, name: auth.name, globalAdmin: auth.globalAdmin }, memberships: ownMemberships, trades, membershipRequests, pendingAdminInvitation: pendingAdmin };
}

async function sessionState(env: V1Env, auth: Auth) {
  const queryRows = async<T,>(statement: string, bindings: unknown[] = []): Promise<T[]> => (await env.DB.prepare(statement).bind(...bindings).all<T>()).results;
  const queryFirst = async<T,>(statement: string, bindings: unknown[] = []): Promise<T | null> => env.DB.prepare(statement).bind(...bindings).first<T>();
  const [ownUser, ownMemberships] = await Promise.all([
    env.DB.prepare("SELECT eureka_email FROM users WHERE id=?").bind(auth.id).first<{ eureka_email: string | null }>(),
    memberships(env, auth.id),
  ]);
  const ownEurekaEmail = await ensureEurekaEmail(env, auth.id, auth.name, ownUser?.eureka_email);
  const tradeIds = auth.globalAdmin ? [] : ownMemberships.map(m => m.trade_id);
  const where = auth.globalAdmin ? "1=1" : tradeIds.length ? `id IN (${tradeIds.map(() => "?").join(",")})` : "0=1";
  const [trades, loadedUsers, loadedRequests, pendingAdmin, adminInvitations, notifications, globalProjects] = await Promise.all([
    ownMemberships.length || auth.globalAdmin
      ? queryRows<Record<string, unknown>>(`SELECT id,name,status,created_at FROM trades WHERE ${where} AND status!='archived' ORDER BY name`, tradeIds)
      : queryRows<Record<string, unknown>>("SELECT id,name,status,created_at FROM trades WHERE status='active' ORDER BY name"),
    (async () => {
      if (auth.globalAdmin) {
        const identifiers = (await env.DB.prepare("SELECT id,display_name,eureka_email FROM users ORDER BY created_at").all<{ id: string; display_name: string; eureka_email: string | null }>()).results;
        await Promise.all(identifiers.map((user: { id: string; display_name: string; eureka_email: string | null }) => ensureEurekaEmail(env, user.id, user.display_name, user.eureka_email)));
        return (await env.DB.prepare("SELECT u.id,u.display_name,u.email,u.eureka_email,u.status,tm.id membership_id,tm.status membership_status,tm.suspended_until,COALESCE(tm.trade_id,'all-trades') trade_id,CASE WHEN gr.role='admin_eureka' THEN 'Tous les métiers' WHEN t.name IS NOT NULL THEN t.name ELSE 'Adhésion en attente' END trade_name,COALESCE(tm.role,gr.role,'pending') role,tm.project_class,tm.credits,tm.reserved_credits,tm.rating,CASE WHEN EXISTS (SELECT 1 FROM membership_requests mr WHERE mr.user_id=u.id AND mr.status IN ('pending','needs_information')) THEN 1 ELSE 0 END has_pending_membership_request FROM users u LEFT JOIN trade_memberships tm ON tm.user_id=u.id AND tm.status='active' LEFT JOIN trades t ON t.id=tm.trade_id LEFT JOIN global_roles gr ON gr.user_id=u.id AND gr.role='admin_eureka' ORDER BY u.display_name").all()).results;
      }
      if (tradeIds.length) return queryRows<Record<string, unknown>>(`SELECT u.id,u.display_name,u.email,u.eureka_email,u.status,tm.id membership_id,tm.status membership_status,tm.suspended_until,tm.trade_id,t.name trade_name,tm.role,tm.project_class,tm.credits,tm.reserved_credits,tm.rating FROM trade_memberships tm JOIN users u ON u.id=tm.user_id JOIN trades t ON t.id=tm.trade_id WHERE tm.trade_id IN (${tradeIds.map(() => "?").join(",")}) AND tm.status!='archived' ORDER BY u.display_name`, tradeIds);
      return [];
    })(),
    auth.globalAdmin ? Promise.resolve([]) : tradeIds.length
      ? queryRows<Record<string, unknown>>(`SELECT mr.*,u.display_name,u.email,t.name trade_name FROM membership_requests mr JOIN users u ON u.id=mr.user_id JOIN trades t ON t.id=mr.trade_id WHERE mr.trade_id IN (${tradeIds.map(() => "?").join(",")}) AND mr.status IN ('pending','needs_information') ORDER BY mr.created_at DESC`, tradeIds)
      : queryRows<Record<string, unknown>>("SELECT mr.*,u.display_name,u.email,t.name trade_name FROM membership_requests mr JOIN users u ON u.id=mr.user_id JOIN trades t ON t.id=mr.trade_id WHERE mr.user_id=? AND mr.status IN ('pending','needs_information') ORDER BY mr.created_at DESC", [auth.id]),
    auth.globalAdmin ? Promise.resolve(null) : queryFirst<Record<string, unknown>>("SELECT ai.id,ai.role,ai.trade_id,t.name trade_name FROM admin_invitations ai LEFT JOIN trades t ON t.id=ai.trade_id WHERE ai.email=? COLLATE NOCASE AND ai.status='pending' AND ai.role IN ('admin_eureka','admin_metier') ORDER BY ai.created_at DESC LIMIT 1", [auth.email]),
    auth.globalAdmin
      ? queryRows<Record<string, unknown>>("SELECT ai.id,ai.display_name,ai.email,CASE WHEN ai.role='specialiste_metier' THEN 'admin_metier' ELSE ai.role END role,ai.trade_id,t.name trade_name,ai.status,ai.created_at,COALESCE((SELECT u.id FROM users u WHERE ai.email IS NOT NULL AND u.email=ai.email COLLATE NOCASE LIMIT 1),(SELECT u.id FROM users u WHERE lower(trim(u.display_name))=lower(trim(ai.display_name)) AND (SELECT COUNT(*) FROM users ux WHERE lower(trim(ux.display_name))=lower(trim(ai.display_name)))=1 LIMIT 1)) account_user_id FROM admin_invitations ai LEFT JOIN trades t ON t.id=ai.trade_id WHERE ai.status IN ('pending','awaiting_email') ORDER BY ai.created_at DESC")
      : Promise.resolve([]),
    queryRows<Record<string, unknown>>("SELECT id,kind,title,message,target_path,read_at,created_at FROM notifications WHERE user_id=? AND (kind!='global_session_reminder' OR created_at<=?) ORDER BY created_at DESC", [auth.id, now()]),
    auth.globalAdmin
      ? queryRows<Record<string, unknown>>("SELECT gp.*,u.display_name creator_name FROM global_projects gp JOIN users u ON u.id=gp.created_by WHERE gp.is_example=0 OR gp.created_by=? ORDER BY gp.created_at DESC", [auth.id])
      : queryRows<Record<string, unknown>>("SELECT gp.*,u.display_name creator_name FROM global_projects gp JOIN users u ON u.id=gp.created_by WHERE gp.created_by=? OR EXISTS (SELECT 1 FROM global_project_participants gpp WHERE gpp.project_id=gp.id AND gpp.user_id=?) ORDER BY gp.created_at DESC", [auth.id, auth.id]),
  ]);
  let users: unknown[] = loadedUsers;
  let requests = loadedRequests;
  const projectIds = globalProjects.map((project: Record<string, unknown>) => String(project.id));
  const projectIdSlots = projectIds.map(() => "?").join(",");
  const loadProjectRows = async<T>(query: string, extraBindings: unknown[] = []) => projectIds.length
    ? (await env.DB.prepare(query.replace("__PROJECT_IDS__", projectIdSlots)).bind(...projectIds, ...extraBindings).all<T>()).results
    : [] as T[];
  const [participantsRows, specificationRows, permissionRows, sessionRows, sessionDocumentRows, timeEntryRows, preferenceRows, milestoneRows, noteRows, subjectRows, folderRows, checklistRows, notebookRows, documentRows, taskRows] = await Promise.all([
    loadProjectRows<Record<string, unknown>>("SELECT gpp.project_id,gpp.user_id,u.display_name,u.email,gpp.status,gpp.invited_at,gpp.accepted_at,CASE WHEN EXISTS (SELECT 1 FROM global_roles gr WHERE gr.user_id=u.id AND gr.role='admin_eureka') THEN 'Admin Eurêka' WHEN EXISTS (SELECT 1 FROM trade_memberships tm WHERE tm.user_id=u.id AND tm.status='active' AND tm.role IN ('admin_metier','specialiste_metier')) THEN 'Admin métier' WHEN EXISTS (SELECT 1 FROM trade_memberships tm WHERE tm.user_id=u.id AND tm.status='active' AND tm.role='mandataire') THEN 'Mandataire' WHEN EXISTS (SELECT 1 FROM trade_memberships tm WHERE tm.user_id=u.id AND tm.status='active' AND tm.role='freelance') THEN 'Freelance' ELSE 'Membre' END role FROM global_project_participants gpp JOIN users u ON u.id=gpp.user_id WHERE gpp.project_id IN (__PROJECT_IDS__) ORDER BY gpp.project_id,CASE WHEN gpp.user_id=? THEN 0 ELSE 1 END,u.display_name", [auth.id]),
    loadProjectRows<Record<string, unknown>>("SELECT project_id,content_json,locked,locked_by,updated_at FROM global_project_specifications WHERE project_id IN (__PROJECT_IDS__)"),
    loadProjectRows<Record<string, unknown>>("SELECT project_id,user_id,can_modify,can_delete,can_import,can_export,can_move FROM global_project_permissions WHERE project_id IN (__PROJECT_IDS__)"),
    loadProjectRows<Record<string, unknown>>("SELECT project_id,id,title,objective,scheduled_at,status,session_type,participant_ids,report_json,report_status,report_author_id,report_submitted_at,report_validated_by,report_validated_at,created_at FROM global_project_sessions WHERE project_id IN (__PROJECT_IDS__) ORDER BY scheduled_at,id"),
    loadProjectRows<Record<string, unknown>>("SELECT d.project_id,d.source_id,d.id,d.original_name,d.mime_type,d.size_bytes,d.created_at,u.display_name uploaded_by FROM global_project_documents d LEFT JOIN users u ON u.id=d.uploaded_by WHERE d.source_kind='session' AND d.project_id IN (__PROJECT_IDS__) ORDER BY d.created_at,d.id"),
    loadProjectRows<Record<string, unknown>>("SELECT te.project_id,te.id,te.session_id,te.task_id,te.subject,te.person_id,u.display_name person_name,te.minutes,te.started_at,te.ended_at FROM global_project_time_entries te JOIN users u ON u.id=te.person_id WHERE te.project_id IN (__PROJECT_IDS__) ORDER BY te.started_at,te.id"),
    loadProjectRows<Record<string, unknown>>("SELECT project_id,widget_order FROM global_project_overview_preferences WHERE project_id IN (__PROJECT_IDS__) AND user_id=?", [auth.id]),
    loadProjectRows<Record<string, unknown>>("SELECT project_id,id,title,due_at,position,created_at FROM global_project_milestones WHERE project_id IN (__PROJECT_IDS__) ORDER BY position,created_at"),
    loadProjectRows<Record<string, unknown>>("SELECT n.project_id,n.id,n.title,n.subject,n.description,n.notebook_id,n.created_by author_user_id,COALESCE(u.display_name,'Utilisateur retiré') author_name,n.created_at,COALESCE(n.status,'todo') status FROM global_project_notes n LEFT JOIN users u ON u.id=n.created_by WHERE n.project_id IN (__PROJECT_IDS__) AND n.created_by=? ORDER BY n.created_at DESC,n.id DESC", [auth.id]),
    loadProjectRows<Record<string, unknown>>("SELECT project_id,id,name FROM global_project_task_subjects WHERE project_id IN (__PROJECT_IDS__) ORDER BY name"),
    loadProjectRows<Record<string, unknown>>("SELECT id,project_id,parent_id,name,created_at FROM global_project_folders WHERE project_id IN (__PROJECT_IDS__) ORDER BY parent_id,name"),
    loadProjectRows<Record<string, unknown>>("SELECT project_id,id,name,items_json,created_by,created_at,updated_at FROM global_project_checklists WHERE project_id IN (__PROJECT_IDS__) ORDER BY created_at DESC"),
    loadProjectRows<Record<string, unknown>>("SELECT project_id,id,name,created_by,created_at FROM global_project_notebooks WHERE project_id IN (__PROJECT_IDS__) ORDER BY created_at"),
    loadProjectRows<Record<string, unknown>>("SELECT d.id,d.project_id,d.folder_id,d.source_kind,d.source_id,d.original_name,d.mime_type,d.size_bytes,d.created_at,u.display_name uploaded_by FROM global_project_documents d LEFT JOIN users u ON u.id=d.uploaded_by WHERE d.project_id IN (__PROJECT_IDS__) ORDER BY d.created_at,d.id"),
    loadProjectRows<Record<string, unknown>>("SELECT t.id,t.project_id,t.title,t.subject,t.description,t.due_at,t.assignee_user_id,u.display_name assignee_name,t.status,t.priority,t.created_at,t.updated_at FROM global_project_tasks t LEFT JOIN users u ON u.id=t.assignee_user_id WHERE t.project_id IN (__PROJECT_IDS__) ORDER BY t.created_at,t.id"),
  ]);
  const taskIds = taskRows.map((task: Record<string, unknown>) => String(task.id));
  const taskIdSlots = taskIds.map(() => "?").join(",");
  const [taskDocumentRows, taskActivityRows] = taskIds.length ? await Promise.all([
    queryRows<Record<string, unknown>>(`SELECT d.source_id task_id,d.id,d.original_name,d.mime_type,d.size_bytes,d.uploaded_by,u.display_name uploaded_by_name,d.created_at FROM global_project_documents d LEFT JOIN users u ON u.id=d.uploaded_by WHERE d.source_kind='task' AND d.source_id IN (${taskIdSlots}) ORDER BY d.created_at,d.id`, taskIds),
    queryRows<Record<string, unknown>>(`SELECT e.task_id,e.id,e.event_type,e.summary,e.metadata_json,e.created_at,e.actor_user_id,COALESCE(u.display_name,'Utilisateur retiré') actor_name FROM global_project_task_events e LEFT JOIN users u ON u.id=e.actor_user_id WHERE e.task_id IN (${taskIdSlots}) ORDER BY e.created_at,e.id`, taskIds),
  ]) : [[], []] as [Record<string, unknown>[], Record<string, unknown>[]];
  const groupRows = (rows: Record<string, unknown>[], key: string) => {
    const grouped = new Map<string, Record<string, unknown>[]>();
    for (const row of rows) { const value = String(row[key] ?? ""); const items = grouped.get(value) || []; items.push(row); grouped.set(value, items) }
    return grouped;
  };
  const participantsByProject = groupRows(participantsRows, "project_id");
  const specificationsByProject = groupRows(specificationRows, "project_id");
  const permissionsByProject = groupRows(permissionRows, "project_id");
  const sessionsByProject = groupRows(sessionRows, "project_id");
  const sessionDocumentsById = groupRows(sessionDocumentRows, "source_id");
  const timeEntriesByProject = groupRows(timeEntryRows, "project_id");
  const preferencesByProject = groupRows(preferenceRows, "project_id");
  const milestonesByProject = groupRows(milestoneRows, "project_id");
  const notesByProject = groupRows(noteRows, "project_id");
  const subjectsByProject = groupRows(subjectRows, "project_id");
  const foldersByProject = groupRows(folderRows, "project_id");
  const checklistsByProject = groupRows(checklistRows, "project_id");
  const notebooksByProject = groupRows(notebookRows, "project_id");
  const documentsByProject = groupRows(documentRows, "project_id");
  const tasksByProject = groupRows(taskRows, "project_id");
  const taskDocumentsById = groupRows(taskDocumentRows, "task_id");
  const taskActivityById = groupRows(taskActivityRows, "task_id");
  for (const project of globalProjects) {
    const projectId = String(project.id);
    const participants = participantsByProject.get(projectId) || [];
    project.participants = participants;
    project.specification = specificationsByProject.get(projectId)?.[0] || null;
    project.permissions = permissionsByProject.get(projectId) || [];
    const sessions = sessionsByProject.get(projectId) || [];
    for (const session of sessions) {
      try { session.report = typeof session.report_json === "string" ? JSON.parse(session.report_json) : session.report_json || {} } catch { session.report = {} }
      delete session.report_json;
      session.documents = (sessionDocumentsById.get(String(session.id)) || []).map(document => ({ ...document, download_url: `/api/v1/global-project-documents/${document.id}/download` }));
    }
    project.sessions = sessions;
    project.time_entries = timeEntriesByProject.get(projectId) || [];
    project.overview_preferences = preferencesByProject.get(projectId)?.[0]?.widget_order || "";
    project.my_status = project.created_by === auth.id ? "accepted" : participants.find(participant => participant.user_id === auth.id)?.status || null;
    project.milestones = milestonesByProject.get(projectId) || [];
    project.notes = notesByProject.get(projectId) || [];
    const subjects = subjectsByProject.get(projectId) || [];
    project.task_subjects = subjects;
    project.folders = foldersByProject.get(projectId) || [];
    project.checklists = (checklistsByProject.get(projectId) || []).map(row => ({ ...row, items: typeof row.items_json === "string" ? JSON.parse(row.items_json) : [] }));
    project.notebooks = notebooksByProject.get(projectId) || [];
    project.documents = (documentsByProject.get(projectId) || []).map(document => ({ ...document, download_url: `/api/v1/global-project-documents/${document.id}/download` }));
    const tasks = tasksByProject.get(projectId) || [];
    const knownSubjects = new Set(subjects.map(subject => String(subject.name).toLocaleLowerCase("fr")));
    for (const task of tasks) {
      const subject = String(task.subject || "Général");
      if (!knownSubjects.has(subject.toLocaleLowerCase("fr"))) { subjects.push({ id: `legacy-${project.id}-${subject}`, name: subject }); knownSubjects.add(subject.toLocaleLowerCase("fr")); }
      task.documents = (taskDocumentsById.get(String(task.id)) || []).map(document => ({ ...document, download_url: `/api/v1/global-project-documents/${document.id}/download` }));
      task.activity = taskActivityById.get(String(task.id)) || [];
    }
    project.tasks = tasks;
  }
  const scope = auth.globalAdmin ? "1=1" : tradeIds.length ? `trade_id IN (${tradeIds.map(() => "?").join(",")})` : "0=1";
  const scopeBindings = auth.globalAdmin ? [] : tradeIds;
  const [globalNotes, typographyRow, quoteRequestRows, quoteRows, missionRows, applicationRows, projectRows, invoiceRows, tradeSettingRows, milestoneResults, shareFolderRows, shareDocumentRows, workflowDocumentRows] = await Promise.all([
    queryRows<Record<string, unknown>>("SELECT n.id,n.project_id,n.title,n.subject,n.description,n.created_by author_user_id,u.display_name author_name,n.created_at,COALESCE(n.status,'todo') status,gp.title project_title FROM global_project_notes n JOIN users u ON u.id=n.created_by LEFT JOIN global_projects gp ON gp.id=n.project_id WHERE n.created_by=? ORDER BY n.created_at DESC,n.id DESC", [auth.id]),
    env.DB.prepare("SELECT value_json FROM global_typography_settings WHERE setting_key='sitewide'").first<{ value_json: unknown }>(),
    queryRows<Record<string, unknown>>(`SELECT * FROM quote_requests WHERE ${scope} ORDER BY created_at DESC`, scopeBindings),
    queryRows<Record<string, unknown>>(`SELECT q.*,qr.mandataire_membership_id,qr.personal_number,p.status payment_status FROM quotes q JOIN quote_requests qr ON qr.id=q.quote_request_id LEFT JOIN simulated_quote_payments p ON p.quote_id=q.id WHERE ${scope.replaceAll("trade_id", "q.trade_id")} ORDER BY q.created_at DESC`, scopeBindings),
    queryRows<Record<string, unknown>>(`SELECT * FROM missions WHERE ${scope} ORDER BY created_at DESC`, scopeBindings),
    queryRows<Record<string, unknown>>(`SELECT a.*,u.id user_id,u.display_name,tm.project_class,tm.credits,tm.rating FROM applications a JOIN trade_memberships tm ON tm.id=a.freelancer_membership_id JOIN users u ON u.id=tm.user_id WHERE ${scope.replaceAll("trade_id", "a.trade_id")} ORDER BY a.created_at`, scopeBindings),
    queryRows<Record<string, unknown>>(`SELECT * FROM projects WHERE ${scope} ORDER BY created_at DESC`, scopeBindings),
    queryRows<Record<string, unknown>>(`SELECT i.*,p.title project_title FROM invoices i JOIN projects p ON p.id=i.project_id WHERE ${scope.replaceAll("trade_id", "i.trade_id")} ORDER BY i.created_at DESC`, scopeBindings),
    queryRows<Record<string, unknown>>(`SELECT * FROM trade_settings WHERE ${scope} AND status!='archived' ORDER BY setting_key`, scopeBindings),
    queryRows<Record<string, unknown>>(`SELECT * FROM milestones WHERE ${scope} ORDER BY position,created_at`, scopeBindings),
    queryRows<Record<string, unknown>>(`SELECT * FROM share_folders WHERE ${scope} AND status='active' ORDER BY created_at`, scopeBindings),
    queryRows<Record<string, unknown>>(`SELECT id,trade_id,share_folder_id,area,original_name,mime_type,size_bytes,visibility,created_at FROM documents WHERE ${scope} AND share_folder_id IS NOT NULL AND status='active' ORDER BY created_at`, scopeBindings),
    queryRows<Record<string, unknown>>(`SELECT id,trade_id,quote_request_id,quote_id,membership_request_id,area,original_name,mime_type,size_bytes,created_at FROM documents WHERE ${scope} AND (quote_request_id IS NOT NULL OR quote_id IS NOT NULL OR membership_request_id IS NOT NULL) AND status='active' ORDER BY created_at`, scopeBindings),
  ]);
  let quoteRequests = quoteRequestRows as Record<string, unknown>[];
  let quotes = quoteRows as Record<string, unknown>[];
  let missions = missionRows as Record<string, unknown>[];
  let applications = applicationRows as Record<string, unknown>[];
  let projects = projectRows as Record<string, unknown>[];
  let invoices = invoiceRows as Record<string, unknown>[];
  let tradeSettings = tradeSettingRows as Record<string, unknown>[];
  let milestones = milestoneResults as Record<string, unknown>[];
  let shareFolders = shareFolderRows as Record<string, unknown>[];
  let shareDocuments = (shareDocumentRows as Record<string, unknown>[]).map(row => ({ ...row, download_url: `/api/v1/documents/${row.id}/download` }));
  let workflowDocuments = (workflowDocumentRows as Record<string, unknown>[]).map(row => ({ ...row, download_url: `/api/v1/documents/${row.id}/download` }));
  let typography = defaultTypography;
  if (typographyRow?.value_json) {
    try {
      const stored = typeof typographyRow.value_json === "string" ? JSON.parse(typographyRow.value_json) : typographyRow.value_json;
      typography = { ...defaultTypography, ...stored };
    } catch (error) { console.error("global_typography_parse_error", error instanceof Error ? error.message : "unknown") }
  }
  const primary = ownMemberships[0];
  if (!auth.globalAdmin && primary) {
    if (primary.role === "freelance") {
      users = users.filter((user: any) => user.id === auth.id); requests = []; quoteRequests = []; quotes = [];
      missions = missions.filter((mission: any) => mission.status === "published" && classRank[String(primary.project_class || "D")] >= classRank[String(mission.required_class)] && primary.credits - primary.reserved_credits >= Number(mission.required_credits));
      applications = applications.filter((application: any) => application.freelancer_membership_id === primary.id); projects = projects.filter((project: any) => project.freelancer_membership_id === primary.id); invoices = []; tradeSettings = []; shareFolders = shareFolders.filter((folder: any) => folder.audience === "freelance"); const folderIds = new Set(shareFolders.map((folder: any) => folder.id)); shareDocuments = shareDocuments.filter((doc: any) => folderIds.has(doc.share_folder_id)); workflowDocuments = [];
    } else if (primary.role === "mandataire") {
      requests = []; quoteRequests = quoteRequests.filter((item: any) => item.mandataire_membership_id === primary.id); const requestIds = new Set(quoteRequests.map((item: any) => item.id)); quotes = quotes.filter((item: any) => requestIds.has(item.quote_request_id)); missions = missions.filter((mission: any) => mission.mandataire_membership_id === primary.id); const missionIds = new Set(missions.map((mission: any) => mission.id)); applications = applications.filter((application: any) => missionIds.has(application.mission_id)); const candidateIds = new Set(applications.map((application: any) => application.user_id)); users = users.filter((user: any) => user.id === auth.id || candidateIds.has(user.id)); projects = projects.filter((project: any) => project.mandataire_membership_id === primary.id); invoices = []; tradeSettings = []; shareFolders = shareFolders.filter((folder: any) => folder.audience === "mandataire"); const folderIds = new Set(shareFolders.map((folder: any) => folder.id)); shareDocuments = shareDocuments.filter((doc: any) => folderIds.has(doc.share_folder_id)); workflowDocuments = workflowDocuments.filter((doc: any) => requestIds.has(doc.quote_request_id) || quotes.some((quote: any) => quote.id === doc.quote_id));
    } else if (primary.role !== "admin_metier") {
      requests = []; quoteRequests = []; quotes = []; missions = []; applications = []; projects = []; invoices = []; tradeSettings = []; shareFolders = []; shareDocuments = []; workflowDocuments = [];
    }
  }
  const visibleProjectIds = new Set(projects.map((project: any) => project.id)); milestones = milestones.filter((milestone: any) => visibleProjectIds.has(milestone.project_id));
  const personalChecklists = (await env.DB.prepare("SELECT id,source_project_id,source_project_title,name,items_json,created_at FROM personal_project_checklists WHERE owner_user_id=? ORDER BY created_at DESC").bind(auth.id).all<Record<string, unknown>>()).results.map(row => ({ ...row, items: typeof row.items_json === "string" ? JSON.parse(String(row.items_json)) : [] }));
  return { currentUser: { id: auth.id, email: auth.email, eurekaEmail: ownEurekaEmail, name: auth.name, globalAdmin: auth.globalAdmin }, memberships: ownMemberships, trades, users, membershipRequests: requests, pendingAdminInvitation: pendingAdmin, adminInvitations, quoteRequests: quoteRequests, quotes, missions, applications, projects, milestones, invoices, tradeSettings, shareFolders, shareDocuments, workflowDocuments, notifications, globalProjects, globalNotes, personalChecklists, globalTypography: typography };
}

type CommissionSettings = { eurekaBasisPoints: number | null; tradeBasisPoints: Record<string, number> };

function isCommissionRate(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 10_000;
}

function parseCommissionSettings(value: unknown): CommissionSettings | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  const eureka = record.eurekaBasisPoints;
  if (eureka !== null && !isCommissionRate(eureka)) return null;
  if (!record.tradeBasisPoints || typeof record.tradeBasisPoints !== "object" || Array.isArray(record.tradeBasisPoints)) return null;
  const rates: Record<string, number> = Object.create(null);
  for (const [tradeId, rate] of Object.entries(record.tradeBasisPoints)) {
    if (!tradeId || !isCommissionRate(rate) || (eureka !== null && rate + eureka > 10_000)) return null;
    rates[tradeId] = rate;
  }
  return { eurekaBasisPoints: eureka, tradeBasisPoints: rates };
}

async function handleCommissionSettings(request: Request, env: V1Env, auth: Auth) {
  if (!auth.globalAdmin) return fail("Accès réservé à l’Admin Eurêka.", 403, "forbidden");
  if (request.method !== "GET" && request.method !== "PUT") return fail("Méthode non autorisée.", 405);
  const row = await env.DB.prepare("SELECT settings_json,revision FROM finance_commission_settings WHERE id='commission'").first<{ settings_json: string; revision: number }>();
  if (!row) return fail("Les paramètres de commissions ne sont pas initialisés.", 500, "commission_settings_missing");
  const trades = (await env.DB.prepare("SELECT id FROM trades WHERE status!='archived'").all<{ id: string }>()).results;
  const validIds = new Set(trades.map(trade => trade.id));
  if (request.method === "GET") {
    let raw: unknown;
    try { raw = JSON.parse(row.settings_json) } catch { return fail("Les paramètres de commissions enregistrés sont invalides.", 500, "invalid_commission_settings") }
    const settings = parseCommissionSettings(raw);
    if (!settings) return fail("Les paramètres de commissions enregistrés sont invalides.", 500, "invalid_commission_settings");
    settings.tradeBasisPoints = Object.fromEntries(Object.entries(settings.tradeBasisPoints).filter(([tradeId]) => validIds.has(tradeId)));
    return reply({ settings, revision: Number(row.revision) });
  }
  const input = await body(request);
  if (!input || typeof input.revision !== "number" || !Number.isSafeInteger(input.revision) || input.revision < 0) return fail("Révision invalide.", 400, "validation_error");
  const settings = parseCommissionSettings(input.settings);
  if (!settings || Object.keys(settings.tradeBasisPoints).some(tradeId => !validIds.has(tradeId))) return fail("Taux invalide : chaque taux doit être compris entre 0 et 100 %, et leur total ne doit pas dépasser 100 %.", 400, "validation_error");
  const result = await env.DB.prepare("UPDATE finance_commission_settings SET settings_json=?,revision=revision+1 WHERE id='commission' AND revision=?").bind(JSON.stringify(settings), input.revision).run();
  if (!result.meta.changes) return fail("Ces paramètres ont changé. Rechargez-les avant de réessayer.", 409, "revision_conflict");
  await audit(env, auth, "finance.commissions_updated", "finance_commission_settings", "commission", null, settings);
  return reply({ settings, revision: input.revision + 1 });
}

async function handleTradeSettings(request: Request, env: V1Env, auth: Auth, settingId?: string, action?: string) {
  if (request.method === "POST" && !settingId) { const input = await body(request); if (!input) return fail("Données invalides.", 400); const tradeId = cleanText(input.tradeId, 80), key = cleanText(input.key, 100), value = cleanText(input.value, 4000); const member = await requireTradeRole(env, auth, tradeId, ["admin_metier"]); if (!member) return fail("Accès refusé.", 403); if (!key || !value) return fail("Nom et valeur obligatoires.", 400); const setting = id("set"); try { await env.DB.prepare("INSERT INTO trade_settings (id,trade_id,setting_key,value_json,status,created_by) VALUES (?,?,?,?,?,?) ON CONFLICT(trade_id,setting_key) DO UPDATE SET value_json=excluded.value_json,status=excluded.status,updated_at=CURRENT_TIMESTAMP").bind(setting, tradeId, key, JSON.stringify({ value }), input.submit ? "submitted" : "draft", auth.id).run(); } catch { return fail("Paramètre impossible à enregistrer.", 409) } await audit(env, auth, "trade_setting.saved", "trade_setting", setting, tradeId, { key, status: input.submit ? "submitted" : "draft" }); return reply({ id: setting, status: input.submit ? "submitted" : "draft" }, 201); }
  if (request.method === "PATCH" && settingId && action === "validate") { const row = await env.DB.prepare("SELECT * FROM trade_settings WHERE id=?").bind(settingId).first<Record<string, unknown>>(); if (!row) return fail("Paramètre introuvable.", 404); if (!(await requireTradeRole(env, auth, String(row.trade_id), ["admin_metier"]))) return fail("Accès refusé.", 403); await env.DB.prepare("UPDATE trade_settings SET status='validated',validated_by=?,updated_at=? WHERE id=? AND status='submitted'").bind(auth.id, now(), settingId).run(); await audit(env, auth, "trade_setting.validated", "trade_setting", settingId, String(row.trade_id)); return reply({ id: settingId, status: "validated" }); }
  return fail("Méthode non autorisée.", 405);
}

async function handleShareFolders(request: Request, env: V1Env, auth: Auth) {
  if (request.method !== "POST") return fail("Méthode non autorisée.", 405); const input = await body(request); if (!input) return fail("Données invalides.", 400);
  const tradeId = cleanText(input.tradeId, 80), audience = cleanText(input.audience, 30), name = cleanText(input.name, 120);
  if (!["freelance", "mandataire"].includes(audience) || !name) return fail("Dossier invalide.", 400);
  if (!(await requireTradeRole(env, auth, tradeId, ["admin_metier"]))) return fail("Accès refusé.", 403, "forbidden");
  const folderId = id("fld"); try { await env.DB.prepare("INSERT INTO share_folders (id,trade_id,audience,name,created_by) VALUES (?,?,?,?,?)").bind(folderId, tradeId, audience, name, auth.id).run(); } catch { return fail("Un dossier porte déjà ce nom.", 409, "duplicate_folder"); }
  await audit(env, auth, "share_folder.created", "share_folder", folderId, tradeId, { audience, name }); return reply({ id: folderId, tradeId, audience, name }, 201);
}

async function handleTrades(request: Request, env: V1Env, auth: Auth) {
  if (!auth.globalAdmin) return fail("Accès réservé à l’Admin Eurêka.", 403, "forbidden");
  if (request.method === "GET") return reply({ trades: (await env.DB.prepare("SELECT id,name,status,created_at FROM trades WHERE status!='archived' ORDER BY name").all()).results });
  if (request.method === "DELETE") {
    const tradeId = new URL(request.url).pathname.split("/").filter(Boolean).at(-1) || "";
    const trade = await env.DB.prepare("SELECT id,name FROM trades WHERE id=?").bind(tradeId).first<Record<string, unknown>>();
    if (!trade) return fail("Métier introuvable.", 404, "trade_not_found");
    const dependencies: { label: string; table: string; where?: string }[] = [
      { label: "utilisateurs", table: "trade_memberships" }, { label: "demandes d’adhésion", table: "membership_requests" },
      { label: "paramètres", table: "trade_settings" }, { label: "règles de classe", table: "class_rules" }, { label: "règles de crédits", table: "credit_rules" },
      { label: "compétences", table: "skills" }, { label: "demandes de devis", table: "quote_requests" }, { label: "devis", table: "quotes" },
      { label: "missions", table: "missions" }, { label: "postulations", table: "applications" }, { label: "projets", table: "projects" },
      { label: "attributions", table: "assignments" }, { label: "jalons", table: "milestones" }, { label: "séances", table: "followup_sessions" },
      { label: "dossiers partagés", table: "share_folders" }, { label: "documents", table: "documents" }, { label: "validations", table: "validations" },
      { label: "évaluations", table: "ratings" }, { label: "mouvements de crédits", table: "credit_movements" }, { label: "notifications", table: "notifications" },
      { label: "historique projets", table: "project_events" }, { label: "factures", table: "invoices" },
      { label: "invitations administratives actives", table: "admin_invitations", where: "status IN ('accepted')" }
    ];
    const blockers: { label: string; count: number }[] = [];
    for (const dependency of dependencies) { const row = await env.DB.prepare(`SELECT COUNT(*) count FROM ${dependency.table} WHERE trade_id=?${dependency.where ? ` AND ${dependency.where}` : ""}`).bind(tradeId).first<{ count: number }>(); const count = Number(row?.count || 0); if (count) blockers.push({ label: dependency.label, count }); }
    if (blockers.length) return reply({ error: `Impossible de supprimer ce métier : ${blockers.map(item => `${item.count} ${item.label}`).join(", ")}.`, code: "trade_has_dependencies", dependencies: blockers }, 409);
    try {
      await env.DB.batch([
        env.DB.prepare("DELETE FROM admin_invitations WHERE trade_id=? AND status IN ('awaiting_email','pending','expired','revoked')").bind(tradeId),
        env.DB.prepare("UPDATE admin_audit_log SET trade_id=NULL WHERE trade_id=?").bind(tradeId),
        env.DB.prepare("DELETE FROM trades WHERE id=?").bind(tradeId)
      ]);
    } catch { return fail("Impossible de supprimer ce métier car il est encore utilisé.", 409, "trade_has_dependencies"); }
    await audit(env, auth, "trade.deleted", "trade", tradeId, null, { name: trade.name });
    return reply({ id: tradeId, deleted: true, message: "Métier supprimé avec succès." });
  }
  if (request.method !== "POST") return fail("Méthode non autorisée.", 405);
  const input = await body(request); if (!input) return fail("Données invalides.", 400);
  const name = cleanText(input.name, 120);
  if (!name) return fail("Le nom du métier est obligatoire.", 400, "validation_error");
  const tradeId = id("trd");
  try { await env.DB.prepare("INSERT INTO trades (id,name) VALUES (?,?)").bind(tradeId, name).run(); }
  catch { return fail("Ce métier existe déjà.", 409, "duplicate_trade"); }
  await audit(env, auth, "trade.created", "trade", tradeId, tradeId, { name });
  return reply({ id: tradeId, name, empty: true }, 201);
}

async function handleAdminInvitations(request: Request, env: V1Env, auth: Auth, invitationId?: string, action?: string) {
  if (!auth.globalAdmin) return fail("Accès réservé à l’Admin Eurêka.", 403, "forbidden");
  if (request.method === "POST" && !invitationId) {
    const input = await body(request); if (!input) return fail("Données invalides.", 400);
    const role = cleanText(input.role, 40), displayName = cleanText(input.displayName, 120), targetEmail = email(cleanText(input.email, 254)), tradeId = cleanText(input.tradeId, 80);
    if (!["admin_eureka", "admin_metier"].includes(role) || !displayName || !targetEmail.includes("@") || (role === "admin_metier" && !tradeId)) return fail("Invitation incomplète.", 400);
    if (role === "admin_metier" && !await env.DB.prepare("SELECT id FROM trades WHERE id=? AND status='active'").bind(tradeId).first()) return fail("Métier introuvable.", 404);
    const duplicate = await env.DB.prepare("SELECT id FROM admin_invitations WHERE email=? COLLATE NOCASE AND role=? AND status IN ('pending','awaiting_email')").bind(targetEmail, role).first();
    if (duplicate) return fail("Une invitation administrative est déjà en attente pour cette adresse.", 409, "duplicate_invitation");
    const invitation = id("inv"), invitationCode = randomToken(18);
    await env.DB.prepare("INSERT INTO admin_invitations (id,trade_id,email,display_name,role,token_hash,status,invited_by,expires_at) VALUES (?,?,?,?,?,?,'pending',?,?)").bind(invitation, role === "admin_eureka" ? null : tradeId, targetEmail, displayName, role, await digest(invitationCode), auth.id, new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString()).run();
    await audit(env, auth, "admin.invited", "admin_invitation", invitation, role === "admin_eureka" ? null : tradeId, { role, email: targetEmail });
    return reply({ id: invitation, status: "pending", ...(env.EUREKA_TEST_MODE === "true" ? { invitationCode } : {}) }, 201);
  }
  if (request.method === "DELETE" && invitationId && !action) {
    const invitation = await env.DB.prepare("SELECT id,trade_id,status FROM admin_invitations WHERE id=?").bind(invitationId).first<Record<string, unknown>>();
    if (!invitation) return fail("Invitation introuvable.", 404, "invitation_not_found");
    if (!["pending", "awaiting_email"].includes(String(invitation.status))) return fail("Cette invitation ne peut plus être supprimée.", 409, "invalid_transition");
    await env.DB.prepare("UPDATE admin_invitations SET status='revoked',updated_at=? WHERE id=? AND status IN ('pending','awaiting_email')").bind(now(), invitationId).run();
    await audit(env, auth, "admin.invitation_deleted", "admin_invitation", invitationId, invitation.trade_id ? String(invitation.trade_id) : null);
    return reply({ id: invitationId, deleted: true, message: "Invitation supprimée avec succès." });
  }
  if (request.method === "PATCH" && invitationId && action === "decision") {
    const input = await body(request); if (!input) return fail("Données invalides.", 400);
    const decision = cleanText(input.decision, 20); if (!["accepted", "rejected"].includes(decision)) return fail("Décision invalide.", 400);
    const invitation = await env.DB.prepare("SELECT * FROM admin_invitations WHERE id=?").bind(invitationId).first<Record<string, unknown>>();
    if (!invitation) return fail("Invitation introuvable.", 404);
    if (!["pending", "awaiting_email"].includes(String(invitation.status))) return fail("Cette invitation a déjà été traitée.", 409, "invalid_transition");
    if (decision === "rejected") {
      await env.DB.prepare("UPDATE admin_invitations SET status='revoked',updated_at=? WHERE id=? AND status IN ('pending','awaiting_email')").bind(now(), invitationId).run();
      await audit(env, auth, "admin.rejected", "admin_invitation", invitationId, invitation.trade_id ? String(invitation.trade_id) : null, { role: invitation.role });
      return reply({ id: invitationId, status: "rejected" });
    }
    const requestedUserId = cleanText(input.userId, 100);
    const target = requestedUserId ? await env.DB.prepare("SELECT id,email,display_name FROM users WHERE id=? AND status='active'").bind(requestedUserId).first<Record<string, unknown>>() : await env.DB.prepare("SELECT id,email,display_name FROM users WHERE email=? COLLATE NOCASE AND status='active'").bind(invitation.email).first<Record<string, unknown>>();
    if (!target) return fail("Le compte invité n’a pas encore été créé.", 409, "invited_account_missing");
    if (String(target.id) === auth.id) return fail("Vous ne pouvez pas valider votre propre compte administratif.", 409, "self_approval_forbidden");
    const emailMatches = Boolean(invitation.email && email(String(target.email)) === email(String(invitation.email)));
    const nameMatches = cleanText(target.display_name, 120).toLocaleLowerCase("fr") === cleanText(invitation.display_name, 120).toLocaleLowerCase("fr");
    if (!emailMatches && !nameMatches) return fail("Ce compte ne correspond pas à l’invitation.", 403, "invitation_identity_mismatch");
    const normalizedRole = invitation.role === "specialiste_metier" ? "admin_metier" : String(invitation.role);
    if (!["admin_eureka", "admin_metier"].includes(normalizedRole)) return fail("Rôle administratif invalide.", 409);
    if (normalizedRole === "admin_metier" && (!invitation.trade_id || !await env.DB.prepare("SELECT id FROM trades WHERE id=? AND status='active'").bind(invitation.trade_id).first())) return fail("Le métier de cet Admin métier est introuvable.", 409);
    const alreadyAdmin = normalizedRole === "admin_eureka" ? await env.DB.prepare("SELECT 1 ok FROM global_roles WHERE user_id=? AND role='admin_eureka'").bind(target.id).first() : await env.DB.prepare("SELECT 1 ok FROM trade_memberships WHERE user_id=? AND role IN ('admin_metier','specialiste_metier') AND status='active'").bind(target.id).first();
    if (alreadyAdmin) return fail("Ce compte possède déjà un rôle administratif.", 409, "admin_role_exists");
    const statements = [];
    if (normalizedRole === "admin_eureka") statements.push(env.DB.prepare("INSERT INTO global_roles (user_id,role) VALUES (?,'admin_eureka')").bind(target.id));
    else statements.push(env.DB.prepare("INSERT INTO trade_memberships (id,trade_id,user_id,role,status,project_class,credits) VALUES (?,?,?,'admin_metier','active',NULL,0)").bind(id("mem"), invitation.trade_id, target.id));
    statements.push(env.DB.prepare("UPDATE admin_invitations SET status='accepted',role=?,updated_at=? WHERE id=? AND status IN ('pending','awaiting_email')").bind(normalizedRole, now(), invitationId));
    statements.push(env.DB.prepare("UPDATE membership_requests SET status='withdrawn',decision_reason='Compte converti en compte administratif',decided_by=?,decided_at=?,updated_at=? WHERE user_id=? AND status IN ('pending','needs_information')").bind(auth.id, now(), now(), target.id));
    statements.push(env.DB.prepare("INSERT INTO notifications (id,trade_id,user_id,kind,title,message,target_path) VALUES (?,?,?,?,?,?,?)").bind(id("not"), normalizedRole === "admin_metier" ? invitation.trade_id : null, target.id, "admin_account_accepted", "Compte administrateur accepté", normalizedRole === "admin_eureka" ? "Votre compte Admin global est maintenant actif." : "Votre compte Admin métier est maintenant actif.", "/"));
    await env.DB.batch(statements);
    await audit(env, auth, "admin.accepted", "admin_invitation", invitationId, normalizedRole === "admin_metier" ? String(invitation.trade_id) : null, { role: normalizedRole, userId: target.id });
    return reply({ id: invitationId, status: "accepted", userId: target.id, role: normalizedRole });
  }
  return fail("Méthode non autorisée.", 405);
}

async function handleRegistrationDocuments(
  if (request.method === "GET") {
  const url = new URL(request.url);

  const registrationRequestId = cleanText(
    url.searchParams.get("registrationRequestId"),
    100
  );

  if (!registrationRequestId) {
    return fail("Dossier d'inscription obligatoire.", 400);
  }

  const registration = await env.DB.prepare(
    `SELECT id
     FROM registration_requests
     WHERE id = ?
       AND user_id = ?
     LIMIT 1`
  )
    .bind(registrationRequestId, auth.id)
    .first();

  if (!registration) {
    return fail("Dossier introuvable.", 404);
  }

  const documents = await env.DB.prepare(
    `SELECT
       id,
       document_type,
       file_name,
       mime_type,
       size_bytes,
       uploaded_at
     FROM registration_documents
     WHERE registration_request_id = ?
     ORDER BY uploaded_at DESC`
  )
    .bind(registrationRequestId)
    .all();

  return reply({
    documents: documents.results
  });
}
request: Request,
  env: V1Env,
    auth: Auth
) {
  if (request.method !== "POST") {
    return fail("Méthode non autorisée.", 405);
  }

  const contentType = request.headers.get("content-type") || "";

  if (!contentType.toLowerCase().startsWith("multipart/form-data")) {
    return fail("Format de requête invalide.", 415);
  }

  let form: FormData;

  try {
    form = await request.formData();
  } catch {
    return fail("Formulaire invalide.", 400);
  }

  const registrationRequestId = cleanText(
    form.get("registrationRequestId"),
    100
  );

  const documentType = cleanText(
    form.get("documentType"),
    50
  );

  const file = form.get("file");

  if (!registrationRequestId) {
    return fail("Dossier d'inscription obligatoire.", 400);
  }

  if (!(file instanceof File)) {
    return fail("Fichier obligatoire.", 400);
  }

  const allowedTypes: RegistrationDocumentType[] = [
    "cv",
    "diploma",
    "professional_proof",
    "additional_document"
  ];

  if (
    !allowedTypes.includes(
      documentType as RegistrationDocumentType
    )
  ) {
    return fail("Type de document invalide.", 400);
  }

  const registration = await env.DB.prepare(
    `SELECT id, requested_role, status
     FROM registration_requests
     WHERE id = ?
       AND user_id = ?
     LIMIT 1`
  )
    .bind(registrationRequestId, auth.id)
    .first<{
      id: string;
      requested_role: string;
      status: string;
    }>();

  if (!registration) {
    return fail("Dossier introuvable.", 404);
  }

  if (registration.status !== "draft") {
    return fail(
      "Ce dossier ne peut plus être modifié.",
      403
    );
  }

  if (
    registration.requested_role === "freelance" &&
    documentType === "professional_proof"
  ) {
    return fail(
      "Type de document non autorisé pour un Freelance.",
      403
    );
  }

  if (
    registration.requested_role === "mandataire" &&
    documentType === "diploma"
  ) {
    return fail(
      "Type de document non autorisé pour un Mandataire.",
      403
    );
  }

  // Empêcher plusieurs CV pour un même dossier
if (documentType === "cv") {
  const existingCV = await env.DB.prepare(
    `SELECT id
     FROM registration_documents
     WHERE registration_request_id = ?
       AND document_type = 'cv'
     LIMIT 1`
  )
    .bind(registrationRequestId)
    .first<{ id: string }>();

  if (existingCV) {
    return fail(
      "Un CV existe déjà pour ce dossier. Le remplacement sera disponible prochainement.",
      409,
      "cv_already_exists"
    );
  }
}
  const result = await storeRegistrationDocument(
    env,
    file,
    registrationRequestId,
    documentType as RegistrationDocumentType
  );

  return result instanceof Response
    ? result
    : reply(result, 201);
}

async function handleRegistrationRequests(
  request: Request,
  env: V1Env,
  auth: Auth
) {
  // Consulter ses candidatures
  if (request.method === "GET") {
    const result = await env.DB.prepare(
      `SELECT *
       FROM registration_requests
       WHERE user_id = ?
       ORDER BY created_at DESC`
    )
      .bind(auth.id)
      .all();

    return reply({
      registrations: result.results
    });
  }

  // Créer un brouillon
  if (request.method === "POST") {
    const input = await body(request);

    if (!input) {
      return fail("Données invalides.", 400);
    }

    const tradeId = cleanText(input.tradeId, 80);
    const requestedRole = cleanText(input.role, 30);
    const selectedRegistrationId = cleanText(
      input.registrationId,
      100
    );
    if (!["freelance", "mandataire"].includes(requestedRole)) {
      return fail("Type de compte invalide.", 400);
    }

    if (!tradeId) {
      return fail("Métier obligatoire.", 400);
    }

    const trade = await env.DB.prepare(
      `SELECT id FROM trades
   WHERE id = ? AND status = 'active'`
    )
      .bind(tradeId)
      .first();

    if (!trade) {
      return fail("Métier introuvable.", 404);
    }

    // Données complémentaires
    const companyName = cleanText(input.companyName, 200);
    const professionalStatus = cleanText(input.professionalStatus, 100);
    const phone = cleanText(input.phone, 40);
    const address = cleanText(input.address, 500);
    const experience = cleanText(input.experience, 2000);
    const skills = cleanText(input.skills, 2000);
    const services = cleanText(input.services, 2000);
    const availability = cleanText(input.availability, 500);
    const interventionArea = cleanText(input.interventionArea, 500);

    // Rechercher un dossier existant
    const existing = await env.DB.prepare(
      `SELECT id, status
   FROM registration_requests
   WHERE user_id = ?
     AND trade_id = ?
     AND requested_role = ?
     AND status IN ('draft', 'pending', 'needs_information')
   LIMIT 1`
    )
      .bind(auth.id, tradeId, requestedRole)
      .first<{ id: string; status: string }>();

    if (existing) {
      if (
        selectedRegistrationId &&
        existing.id !== selectedRegistrationId
      ) {
        return fail(
          "Le dossier sélectionné ne correspond pas à l'inscription.",
          409,
          "registration_mismatch"
        );
      }
      // Ne modifier que les brouillons
      if (existing.status === "draft") {
        await env.DB.prepare(
          `UPDATE registration_requests
       SET company_name = ?,
           professional_status = ?,
           phone = ?,
           professional_address = ?,
           experience = ?,
           skills = ?,
           services = ?,
           availability = ?,
           intervention_area = ?
       WHERE id = ?
         AND user_id = ?
         AND status = 'draft'`
        )
          .bind(
            companyName,
            professionalStatus,
            phone,
            address,
            experience,
            skills,
            services,
            availability,
            interventionArea,
            existing.id,
            auth.id
          )
          .run();
      }

      return reply({
        id: existing.id,
        status: existing.status,
        existing: true
      });
    }

    // Créer un nouveau dossier
    if (selectedRegistrationId) {
      return fail(
        "Le dossier sélectionné est introuvable ou ne peut pas être modifié.",
        404,
        "registration_not_found"
      );
    }
    const registrationId = id("regreq");

    await env.DB.prepare(
      `INSERT INTO registration_requests (
    id,
    user_id,
    trade_id,
    requested_role,
    status,
    company_name,
    professional_status,
    phone,
    professional_address,
    experience,
    skills,
    services,
    availability,
    intervention_area
  )
  VALUES (?, ?, ?, ?, 'draft', ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
      .bind(
        registrationId,
        auth.id,
        tradeId,
        requestedRole,
        companyName,
        professionalStatus,
        phone,
        address,
        experience,
        skills,
        services,
        availability,
        interventionArea
      )
      .run();

    return reply(
      {
        id: registrationId,
        status: "draft",
        existing: false
      },
      201
    );

    return fail("Méthode non autorisée.", 405);
  }

  async function handleMembershipRequests(request: Request, env: V1Env, auth: Auth, requestId?: string, action?: string) {
    if (request.method === "POST" && !requestId) {
      const isMultipart = request.headers.get("content-type")?.includes("multipart/form-data"); const form = isMultipart ? await request.formData() : null; const input = isMultipart ? null : await body(request); if (!form && !input) return fail("Données invalides.", 400);
      const tradeId = cleanText(form?.get("tradeId") ?? input?.tradeId, 80); const requestedRole = cleanText(form?.get("role") ?? input?.role, 30); const message = cleanText(form?.get("message") ?? input?.message, 1500); const file = form?.get("file");
      if (!["freelance", "mandataire"].includes(requestedRole)) return fail("Type de compte invalide.", 400);
      if (!(file instanceof File)) return fail("Le document d’adhésion rempli est obligatoire.", 400, "document_required");
      const trade = await env.DB.prepare("SELECT id FROM trades WHERE id=? AND status='active'").bind(tradeId).first(); if (!trade) return fail("Métier introuvable.", 404);
      const existing = await env.DB.prepare("SELECT id FROM trade_memberships WHERE trade_id=? AND user_id=? AND status IN ('active','pending','suspended')").bind(tradeId, auth.id).first(); if (existing) return fail("Vous appartenez déjà à ce métier ou votre accès est suspendu.", 409, "duplicate_membership");
      const requestIdNew = id("memreq");
      try { await env.DB.prepare("INSERT INTO membership_requests (id,trade_id,user_id,requested_role,message) VALUES (?,?,?,?,?)").bind(requestIdNew, tradeId, auth.id, requestedRole, message || null).run(); }
      catch { return fail("Une demande est déjà en attente.", 409, "duplicate_request"); }
      if (file instanceof File) { const stored = await storeWorkflowFile(env, auth, file, { tradeId, area: "adhesion", visibility: "membership_request", membershipRequestId: requestIdNew }); if (stored instanceof Response) { await env.DB.prepare("DELETE FROM membership_requests WHERE id=?").bind(requestIdNew).run(); return stored; } }
      for (const admin of await tradeAdminUsers(env, tradeId)) await notify(env, admin.user_id, tradeId, "membership_received", "Nouvelle demande d’adhésion", `${auth.name} a transmis une demande.`, `/demandes-adhesion/${requestIdNew}`);
      return reply({ id: requestIdNew, status: "pending" }, 201);
    }
    if (request.method === "PATCH" && requestId && action === "decision") {
      const input = await body(request); if (!input) return fail("Données invalides.", 400);
      const decision = cleanText(input.decision, 30); if (!["accepted", "rejected", "needs_information"].includes(decision)) return fail("Décision invalide.", 400);
      const row = await env.DB.prepare("SELECT * FROM membership_requests WHERE id=?").bind(requestId).first<Record<string, unknown>>(); if (!row) return fail("Demande introuvable.", 404);
      if (!(await requireTradeRole(env, auth, String(row.trade_id), ["admin_metier"]))) return fail("Accès refusé.", 403, "forbidden");
      if (String(row.user_id) === auth.id) return fail("Vous ne pouvez pas valider votre propre adhésion.", 403, "self_approval_forbidden");
      if (!["pending", "needs_information"].includes(String(row.status))) return fail("Cette demande a déjà été traitée.", 409, "invalid_transition");
      const reason = cleanText(input.reason, 1000);
      const statements = [env.DB.prepare("UPDATE membership_requests SET status=?,decision_reason=?,decided_by=?,decided_at=?,updated_at=? WHERE id=? AND status IN ('pending','needs_information')").bind(decision, reason || null, auth.id, now(), now(), requestId)];
      if (decision === "accepted") {
        const existing = await env.DB.prepare("SELECT id FROM trade_memberships WHERE trade_id=? AND user_id=? AND status IN ('active','pending','suspended')").bind(row.trade_id, row.user_id).first();
        if (existing) return fail("Cet utilisateur appartient déjà à ce métier ou son accès est suspendu.", 409, "duplicate_membership");
        statements.push(env.DB.prepare("INSERT INTO trade_memberships (id,trade_id,user_id,role,status,project_class,credits) VALUES (?,?,?,?, 'active',?,0) ON CONFLICT(trade_id,user_id,role) DO UPDATE SET status='active',suspended_until=NULL,updated_at=? WHERE trade_memberships.status IN ('archived','rejected')").bind(id("mem"), row.trade_id, row.user_id, row.requested_role, row.requested_role === "freelance" ? "D" : null, now()));
      }
      statements.push(env.DB.prepare("INSERT INTO notifications (id,trade_id,user_id,kind,title,message,target_path) VALUES (?,?,?,?,?,?,?)").bind(id("not"), row.trade_id, row.user_id, `membership_${decision}`, decision === "accepted" ? "Adhésion acceptée" : decision === "rejected" ? "Adhésion refusée" : "Complément demandé", reason || "Votre demande d’adhésion a été mise à jour.", "/"));
      await env.DB.batch(statements); await audit(env, auth, `membership.${decision}`, "membership_request", requestId, String(row.trade_id));
      return reply({ id: requestId, status: decision });
    }
    return fail("Méthode non autorisée.", 405);
  }

  async function storeWorkflowFile(env: V1Env, auth: Auth, file: File, link: { tradeId: string; area: string; visibility: string; quoteRequestId?: string; quoteId?: string; membershipRequestId?: string }) {
    if (file.size === 0 || file.size > maxUploadBytes) return fail("Le fichier doit être compris entre 1 octet et 20 Mo.", 413, "file_size"); const original = file.name.replace(/[\\/\0]/g, "_").slice(0, 180); const ext = (original.split(".").pop() || "").toLowerCase(); if (!allowedExtensions.has(ext)) return fail("Ce format de fichier n’est pas autorisé.", 415, "file_type"); const document = id("doc"), key = `trades/${link.tradeId}/workflow/${link.area}/${document}`; await env.BUCKET.put(key, await file.arrayBuffer(), { httpMetadata: { contentType: file.type || "application/octet-stream" }, customMetadata: { originalName: original, documentId: document } }); try { await env.DB.prepare("INSERT INTO documents (id,trade_id,quote_request_id,quote_id,membership_request_id,area,owner_user_id,original_name,storage_key,mime_type,size_bytes,visibility) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)").bind(document, link.tradeId, link.quoteRequestId || null, link.quoteId || null, link.membershipRequestId || null, link.area, auth.id, original, key, file.type || "application/octet-stream", file.size, link.visibility).run(); } catch { await env.BUCKET.delete(key); return fail("Impossible d’enregistrer le document.", 500); } return { id: document, originalName: original };
  }
  type RegistrationDocumentType =
    | "cv"
    | "diploma"
    | "professional_proof"
    | "additional_document";

  async function storeRegistrationDocument(
    env: V1Env,
    file: File,
    registrationRequestId: string,
    documentType: RegistrationDocumentType
  ) {
    // Vérification de la taille
    if (
      file.size === 0 ||
      file.size > maxRegistrationUploadBytes
    ) {
      return fail(
        "Le document doit être compris entre 1 octet et 10 Mo.",
        413,
        "file_size"
      );
    }

    // Nettoyage du nom du fichier
    const originalName = file.name
      .replace(/[\\/\0]/g, "_")
      .slice(0, 180);

    const extension = (
      originalName.split(".").pop() || ""
    ).toLowerCase();

    // Vérification de l'extension
    if (
      !registrationDocumentExtensions[documentType].has(extension)
    ) {
      return fail(
        "Format de document non autorisé.",
        415,
        "file_type"
      );
    }

    const documentId = id("regdoc");

    const storagePath =
      `registrations/${registrationRequestId}/${documentId}`;

    // Lire le fichier une seule fois
const fileBuffer = await file.arrayBuffer();

// Calculer l'empreinte SHA-256
const hashBuffer = await crypto.subtle.digest(
  "SHA-256",
  fileBuffer
);

const contentHash = Array.from(
  new Uint8Array(hashBuffer)
)
  .map((byte) => byte.toString(16).padStart(2, "0"))
  .join("");

 // Vérifier si un fichier identique existe déjà
const existingDocument = await env.DB.prepare(
  `SELECT id
   FROM registration_documents
   WHERE registration_request_id = ?
     AND content_hash = ?
   LIMIT 1`
)
  .bind(registrationRequestId, contentHash)
  .first<{ id: string }>();

if (existingDocument) {
  return fail(
    "Ce document a déjà été déposé dans ce dossier.",
    409,
    "duplicate_document"
  );
}
// Enregistrer le fichier dans le stockage
await env.BUCKET.put(
  storagePath,
  fileBuffer,
      {
        httpMetadata: {
          contentType:
            file.type || "application/octet-stream",
        },
        customMetadata: {
          originalName,
          documentId,
        },
      }
    );

    // Enregistrement des métadonnées en base
    try {
      await env.DB.prepare(
  `INSERT INTO registration_documents
   (
     id,
     registration_request_id,
     document_type,
     file_name,
     storage_path,
     mime_type,
     size_bytes,
     content_hash
   )
   VALUES (?,?,?,?,?,?,?,?)`
)

        .bind(
          documentId,
          registrationRequestId,
          documentType,
          originalName,
          storagePath,
          file.type || "application/octet-stream",
          file.size,
          contentHash
        )
        .run();
    } catch (error) {
  // Supprimer le fichier si l'insertion SQL échoue
  try {
    await env.BUCKET.delete(storagePath);
  } catch (cleanupError) {
    console.error(
      "Impossible de nettoyer le fichier après une erreur SQL.",
      cleanupError
    );
  }

  // Vérifier si un document identique a été enregistré
  // par une autre requête simultanée
  try {
    const duplicate = await env.DB.prepare(
      `SELECT id
       FROM registration_documents
       WHERE registration_request_id = ?
         AND content_hash = ?
       LIMIT 1`
    )
      .bind(registrationRequestId, contentHash)
      .first<{ id: string }>();

    if (duplicate) {
      return fail(
        "Ce document existe déjà dans ce dossier.",
        409,
        "duplicate_document"
      );
    }
  } catch (verificationError) {
    console.error(
      "Impossible de vérifier le doublon.",
      verificationError
    );
  }

  console.error(
    "Erreur lors de l'enregistrement du document.",
    error
  );

  return fail(
    "Impossible d'enregistrer le document.",
    500,
    "document_storage_error"
  );
}

    return {
      id: documentId,
      fileName: originalName,
      documentType,
    };
  }

  async function handleMemberUpdate(request: Request, env: V1Env, auth: Auth, membershipId: string) {
    if (request.method !== "PATCH") return fail("Méthode non autorisée.", 405);
    const row = await env.DB.prepare("SELECT * FROM trade_memberships WHERE id=?").bind(membershipId).first<Record<string, unknown>>(); if (!row) return fail("Membre introuvable.", 404);
    if (!(await requireTradeRole(env, auth, String(row.trade_id), ["admin_metier"]))) return fail("Accès refusé.", 403, "forbidden");
    const input = await body(request); if (!input) return fail("Données invalides.", 400);
    const projectClass = input.projectClass === undefined ? String(row.project_class || "D") : String(input.projectClass); const credits = input.credits === undefined ? Number(row.credits) : int(input.credits, 0, 100); const rating = input.rating === undefined ? Number(row.rating) : Number(input.rating); const status = input.status === undefined ? String(row.status) : String(input.status);
    if (!isClass(projectClass) || credits === null || !Number.isFinite(rating) || rating < 0 || rating > 5 || !["active", "suspended"].includes(status)) return fail("Classe, crédits, note ou statut invalide.", 400);
    const statements = [env.DB.prepare("UPDATE trade_memberships SET project_class=?,credits=?,rating=?,status=?,suspended_until=CASE WHEN ?=1 THEN NULL ELSE suspended_until END,updated_at=? WHERE id=?").bind(projectClass, credits, rating, status, input.status === undefined ? 0 : 1, now(), membershipId)];
    if (credits !== Number(row.credits)) statements.push(env.DB.prepare("INSERT INTO credit_movements (id,trade_id,membership_id,value_before,delta,value_after,reason,actor_user_id) VALUES (?,?,?,?,?,?,?,?)").bind(id("crm"), row.trade_id, membershipId, row.credits, credits - Number(row.credits), credits, "Ajustement administratif", auth.id));
    await env.DB.batch(statements); await audit(env, auth, "member.updated", "trade_membership", membershipId, String(row.trade_id), { projectClass, credits, rating, status });
    return reply({ id: membershipId, projectClass, credits, rating, status });
  }

  async function handleMemberAccess(request: Request, env: V1Env, auth: Auth, membershipId: string) {
    if (request.method !== "PATCH") return fail("Méthode non autorisée.", 405);
    const row = await env.DB.prepare("SELECT id,trade_id,user_id,role,status FROM trade_memberships WHERE id=?").bind(membershipId).first<{ id: string; trade_id: string; user_id: string; role: string; status: string }>();
    if (!row || !["freelance", "mandataire"].includes(row.role) || row.status === "archived") return fail("Membre introuvable.", 404, "member_not_found");
    if (!(await requireTradeRole(env, auth, row.trade_id, ["admin_metier"]))) return fail("Accès refusé.", 403, "forbidden");
    if (row.user_id === auth.id) return fail("Vous ne pouvez pas modifier votre propre accès.", 409, "self_action_forbidden");
    const input = await body(request);
    const status = input?.status;
    if (status !== "active" && status !== "suspended" && status !== "archived") return fail("Statut invalide.", 400, "validation_error");
    if (!["active", "suspended"].includes(row.status)) return fail("Cet accès ne peut pas être modifié.", 409, "invalid_transition");
    const duration = input?.durationDays;
    if (status !== "suspended" && duration != null) return fail("La durée concerne uniquement une suspension.", 400, "validation_error");
    if (duration != null && (typeof duration !== "number" || !Number.isInteger(duration) || duration < 1 || duration > 3650)) return fail("La durée doit être comprise entre 1 et 3650 jours.", 400, "validation_error");
    const suspendedUntil = status === "suspended" && typeof duration === "number" ? new Date(Date.now() + duration * 86_400_000).toISOString() : null;
    const result = await env.DB.prepare("UPDATE trade_memberships SET status=?,suspended_until=?,updated_at=? WHERE id=? AND status IN ('active','suspended')").bind(status, suspendedUntil, now(), membershipId).run();
    if (!result.meta.changes) return fail("L’accès a déjà été modifié.", 409, "invalid_transition");
    await audit(env, auth, `membership.${status}`, "trade_membership", membershipId, row.trade_id, { userId: row.user_id, suspendedUntil });
    return reply({ id: membershipId, status, suspendedUntil });
  }

  async function handleQuoteRequests(request: Request, env: V1Env, auth: Auth) {
    if (request.method !== "POST") return fail("Méthode non autorisée.", 405);
    const multipart = request.headers.get("content-type")?.includes("multipart/form-data"); const form = multipart ? await request.formData() : null; const input = multipart ? null : await body(request); if (!form && !input) return fail("Données invalides.", 400);
    const tradeId = cleanText(form?.get("tradeId") ?? input?.tradeId, 80); const personalNumber = cleanText(form?.get("personalNumber") ?? input?.personalNumber, 80); const projectName = cleanText(form?.get("projectName") ?? input?.projectName, 160); const file = form?.get("file");
    const member = await membership(env, auth.id, tradeId, ["mandataire"]); if (!member) return fail("Accès mandataire requis pour ce métier.", 403, "forbidden");
    if (!personalNumber || !projectName) return fail("Le numéro et le nom du projet sont obligatoires.", 400);
    if (!(file instanceof File)) return fail("Le document de demande de devis est obligatoire.", 400, "document_required");
    const requestId = id("qreq"); try { await env.DB.prepare("INSERT INTO quote_requests (id,trade_id,mandataire_membership_id,personal_number,project_name) VALUES (?,?,?,?,?)").bind(requestId, tradeId, member.id, personalNumber, projectName).run(); } catch { return fail("Ce numéro de demande existe déjà.", 409, "duplicate_request"); }
    if (file instanceof File) { const stored = await storeWorkflowFile(env, auth, file, { tradeId, area: "devis", visibility: "quote_parties", quoteRequestId: requestId }); if (stored instanceof Response) { await env.DB.prepare("DELETE FROM quote_requests WHERE id=?").bind(requestId).run(); return stored; } }
    for (const admin of await tradeAdminUsers(env, tradeId)) await notify(env, admin.user_id, tradeId, "quote_request_received", "Nouvelle demande de devis", projectName, `/demandes-de-devis/${requestId}`);
    return reply({ id: requestId, status: "submitted" }, 201);
  }

  async function handleQuotes(request: Request, env: V1Env, auth: Auth, quoteId?: string, action?: string) {
    if (request.method === "POST" && !quoteId) {
      const multipart = request.headers.get("content-type")?.includes("multipart/form-data"); const form = multipart ? await request.formData() : null; const input = multipart ? null : await body(request); if (!form && !input) return fail("Données invalides.", 400); const value = (key: string) => form?.get(key) ?? input?.[key]; const requestId = cleanText(value("requestId"), 100); const file = form?.get("file");
      const source = await env.DB.prepare("SELECT * FROM quote_requests WHERE id=?").bind(requestId).first<Record<string, unknown>>(); if (!source) return fail("Demande introuvable.", 404);
      if (!(await requireTradeRole(env, auth, String(source.trade_id), ["admin_metier"]))) return fail("Accès refusé.", 403, "forbidden");
      const projectClass = String(value("projectClass")); const requiredCredits = int(value("requiredCredits"), 0, 100); const amount = cents(value("amountCents")); const eurekaNumber = cleanText(value("eurekaNumber"), 80); const projectName = cleanText(value("projectName"), 160);
      if (!isClass(projectClass) || requiredCredits === null || amount === null || !eurekaNumber || !projectName) return fail("Informations du devis incomplètes.", 400);
      const current = await env.DB.prepare("SELECT COALESCE(MAX(version),0) version FROM quotes WHERE quote_request_id=?").bind(requestId).first<{ version: number }>(); const quote = id("quo");
      try { await env.DB.batch([env.DB.prepare("INSERT INTO quotes (id,trade_id,quote_request_id,version,eureka_number,project_name,project_class,required_credits,amount_cents,status,created_by,sent_at) VALUES (?,?,?,?,?,?,?,?,?,'sent',?,?)").bind(quote, source.trade_id, requestId, Number(current?.version || 0) + 1, eurekaNumber, projectName, projectClass, requiredCredits, amount, auth.id, now()), env.DB.prepare("UPDATE quote_requests SET status='quoted',updated_at=? WHERE id=?").bind(now(), requestId)]); } catch { return fail("Le numéro de devis est déjà utilisé.", 409, "duplicate_quote"); }
      if (file instanceof File) { const stored = await storeWorkflowFile(env, auth, file, { tradeId: String(source.trade_id), area: "devis", visibility: "quote_parties", quoteId: quote }); if (stored instanceof Response) return stored; }
      const target = await env.DB.prepare("SELECT user_id FROM trade_memberships WHERE id=?").bind(source.mandataire_membership_id).first<{ user_id: string }>(); if (target) await notify(env, target.user_id, String(source.trade_id), "quote_received", "Nouveau devis", projectName, `/devis/${quote}`);
      await audit(env, auth, "quote.sent", "quote", quote, String(source.trade_id)); return reply({ id: quote, status: "sent" }, 201);
    }
    if (request.method === "PATCH" && quoteId && action) {
      const quote = await env.DB.prepare("SELECT q.*,qr.mandataire_membership_id FROM quotes q JOIN quote_requests qr ON qr.id=q.quote_request_id WHERE q.id=?").bind(quoteId).first<Record<string, unknown>>(); if (!quote) return fail("Devis introuvable.", 404);
      const member = await membership(env, auth.id, String(quote.trade_id), ["mandataire"]); if (!member || member.id !== quote.mandataire_membership_id) return fail("Accès refusé.", 403, "forbidden");
      if (action === "payment") {
        const input = await body(request);
        const payerName = cleanText(input?.payerName, 100);
        const paymentMethod = String(input?.paymentMethod || "");
        if (!payerName || !["transfer", "card"].includes(paymentMethod)) return fail("Indiquez le nom du payeur et un moyen de paiement simulé.", 400);
        const payment = await env.DB.prepare("SELECT status FROM simulated_quote_payments WHERE quote_id=?").bind(quoteId).first<{ status: string }>();
        if (!payment || quote.status !== "accepted") return fail("Aucun paiement simulé en attente pour ce devis.", 409, "invalid_transition");
        if (payment.status === "refused") return fail("Ce paiement simulé a été refusé.", 409, "payment_refused");
        const missionId = id("mis");
        const results = await env.DB.batch([
          env.DB.prepare("UPDATE simulated_quote_payments SET status='validated',payer_name=?,payment_method=?,updated_at=? WHERE quote_id=? AND status='pending'").bind(payerName, paymentMethod, now(), quoteId),
          env.DB.prepare("INSERT INTO missions (id,trade_id,quote_id,mandataire_membership_id,title,required_class,required_credits,amount_cents,status,published_at) SELECT ?,q.trade_id,q.id,qr.mandataire_membership_id,q.project_name,q.project_class,q.required_credits,q.amount_cents,'published',? FROM quotes q JOIN quote_requests qr ON qr.id=q.quote_request_id JOIN simulated_quote_payments p ON p.quote_id=q.id WHERE q.id=? AND q.status='accepted' AND p.status='validated' ON CONFLICT(quote_id) DO NOTHING").bind(missionId, now(), quoteId),
        ]);
        const mission = await env.DB.prepare("SELECT id FROM missions WHERE quote_id=?").bind(quoteId).first<{ id: string }>();
        if (!mission) return fail("La publication de la mission a échoué.", 500, "mission_not_published");
        if (results[1].meta.changes) {
          const freelancers = (await env.DB.prepare("SELECT user_id FROM trade_memberships WHERE trade_id=? AND role='freelance' AND status='active'").bind(quote.trade_id).all<{ user_id: string }>()).results;
          for (const freelancer of freelancers) await notify(env, freelancer.user_id, String(quote.trade_id), "mission_published", "Nouvelle mission", String(quote.project_name), `/missions/${mission.id}`);
        }
        return reply({ id: quoteId, status: "accepted", paymentStatus: "validated", missionId: mission.id });
      }
      if (String(quote.status) !== "sent") return fail("Cette décision n’est plus possible.", 409, "invalid_transition");
      if (action === "revision" || action === "refuse") { const status = action === "revision" ? "revision_requested" : "refused"; const input = await body(request); const message = cleanText(input?.message, 1200); await env.DB.prepare("UPDATE quotes SET status=?,revision_message=?,decided_at=?,updated_at=? WHERE id=? AND status='sent'").bind(status, message || null, now(), now(), quoteId).run(); await notify(env, String(quote.created_by), String(quote.trade_id), action === "revision" ? "quote_revision" : "quote_refused", action === "revision" ? "Modification de devis demandée" : "Devis refusé", String(quote.project_name), `/demandes-de-devis/${quote.quote_request_id}`); return reply({ id: quoteId, status }); }
      if (action !== "accept") return fail("Action inconnue.", 404);
      const results = await env.DB.batch([
        env.DB.prepare("UPDATE quotes SET status='accepted',decided_at=?,updated_at=? WHERE id=? AND status='sent'").bind(now(), now(), quoteId),
        env.DB.prepare("INSERT INTO simulated_quote_payments (quote_id,status) SELECT id,'pending' FROM quotes WHERE id=? AND status='accepted' ON CONFLICT(quote_id) DO NOTHING").bind(quoteId),
      ]);
      if (!results[0].meta.changes) return fail("Cette décision n’est plus possible.", 409, "invalid_transition");
      return reply({ id: quoteId, status: "accepted", paymentStatus: "pending" });
    }
    return fail("Méthode non autorisée.", 405);
  }

  async function handleApplication(request: Request, env: V1Env, auth: Auth, missionId: string) {
    if (request.method !== "POST") return fail("Méthode non autorisée.", 405);
    const mission = await env.DB.prepare("SELECT * FROM missions WHERE id=?").bind(missionId).first<Record<string, unknown>>(); if (!mission) return fail("Mission introuvable.", 404);
    const member = await membership(env, auth.id, String(mission.trade_id), ["freelance"]); if (!member) return fail("Mission inaccessible.", 403, "forbidden");
    if (mission.status !== "published") return fail("Cette mission n’accepte plus de candidatures.", 409, "mission_closed");
    if (!isMissionEligible(String(member.project_class || "D"), member.credits - member.reserved_credits, String(mission.required_class), Number(mission.required_credits))) return fail("Votre classe ou vos crédits sont insuffisants.", 403, "eligibility_failed");
    const count = await env.DB.prepare("SELECT COUNT(*) count FROM applications WHERE mission_id=? AND status='submitted'").bind(missionId).first<{ count: number }>(); if (Number(count?.count || 0) >= Number(mission.applications_limit)) return fail("La limite de candidatures est atteinte.", 409, "application_limit");
    const applicationId = id("app"); try { await env.DB.prepare("INSERT INTO applications (id,trade_id,mission_id,freelancer_membership_id) VALUES (?,?,?,?)").bind(applicationId, mission.trade_id, missionId, member.id).run(); } catch { return fail("Vous avez déjà postulé.", 409, "duplicate_application"); }
    const owner = await env.DB.prepare("SELECT user_id FROM trade_memberships WHERE id=?").bind(mission.mandataire_membership_id).first<{ user_id: string }>(); if (owner) await notify(env, owner.user_id, String(mission.trade_id), "application_received", "Nouvelle postulation", auth.name, `/postulations/${missionId}`);
    return reply({ id: applicationId, status: "submitted" }, 201);
  }

  async function handleAssignment(request: Request, env: V1Env, auth: Auth, missionId: string) {
    if (request.method !== "POST") return fail("Méthode non autorisée.", 405); const input = await body(request); const applicationId = cleanText(input?.applicationId, 100);
    const mission = await env.DB.prepare("SELECT * FROM missions WHERE id=?").bind(missionId).first<Record<string, unknown>>(); if (!mission) return fail("Mission introuvable.", 404);
    const mandataire = await membership(env, auth.id, String(mission.trade_id), ["mandataire"]); if (!mandataire || mandataire.id !== mission.mandataire_membership_id) return fail("Accès refusé.", 403, "forbidden");
    const application = await env.DB.prepare("SELECT * FROM applications WHERE id=? AND mission_id=? AND status='submitted'").bind(applicationId, missionId).first<Record<string, unknown>>(); if (!application) return fail("Candidature introuvable.", 404);
    const freelancer = await env.DB.prepare("SELECT * FROM trade_memberships WHERE id=? AND trade_id=? AND role='freelance' AND status='active'").bind(application.freelancer_membership_id, mission.trade_id).first<Record<string, unknown>>(); if (!freelancer) return fail("Freelance indisponible.", 409);
    if (Number(freelancer.credits) - Number(freelancer.reserved_credits) < Number(mission.required_credits)) return fail("Les crédits disponibles sont insuffisants.", 409, "credits_changed");
    const projectId = id("prj"), assignmentId = id("asn"), eventId = id("evt");
    const batch = await env.DB.batch([env.DB.prepare("UPDATE missions SET status='assigned',updated_at=? WHERE id=? AND status='published'").bind(now(), missionId), env.DB.prepare("INSERT INTO projects (id,trade_id,mission_id,mandataire_membership_id,freelancer_membership_id,title,project_class,reserved_credits,amount_cents) SELECT ?,trade_id,id,mandataire_membership_id,?,?,required_class,required_credits,amount_cents FROM missions WHERE id=? AND status='assigned'").bind(projectId, application.freelancer_membership_id, mission.title, missionId), env.DB.prepare("INSERT INTO assignments (id,trade_id,mission_id,project_id,application_id,freelancer_membership_id,assigned_by_membership_id) VALUES (?,?,?,?,?,?,?)").bind(assignmentId, mission.trade_id, missionId, projectId, applicationId, application.freelancer_membership_id, mandataire.id), env.DB.prepare("UPDATE applications SET status=CASE WHEN id=? THEN 'selected' ELSE 'rejected' END,updated_at=? WHERE mission_id=? AND status='submitted'").bind(applicationId, now(), missionId), env.DB.prepare("UPDATE trade_memberships SET reserved_credits=reserved_credits+?,updated_at=? WHERE id=? AND credits-reserved_credits>=?").bind(mission.required_credits, now(), application.freelancer_membership_id, mission.required_credits), env.DB.prepare("INSERT INTO project_events (id,trade_id,project_id,actor_user_id,event_type,summary) VALUES (?,?,?,?,?,?)").bind(eventId, mission.trade_id, projectId, auth.id, "project.started", "Projet démarré")]);
    if (!batch[0].meta.changes || !batch[1].meta.changes || !batch[4].meta.changes) return fail("La mission a déjà été attribuée ou les crédits ont changé.", 409, "concurrent_assignment");
    const candidates = (await env.DB.prepare("SELECT tm.user_id,a.status FROM applications a JOIN trade_memberships tm ON tm.id=a.freelancer_membership_id WHERE a.mission_id=?").bind(missionId).all<{ user_id: string, status: string }>()).results; for (const candidate of candidates) await notify(env, candidate.user_id, String(mission.trade_id), candidate.status === "selected" ? "freelancer_selected" : "application_rejected", candidate.status === "selected" ? "Vous avez été sélectionné" : "Mission attribuée", String(mission.title), candidate.status === "selected" ? `/projets/${projectId}` : "/tableau-de-missions");
    await audit(env, auth, "mission.assigned", "mission", missionId, String(mission.trade_id), { projectId, applicationId }); return reply({ projectId, status: "in_progress" }, 201);
  }

  async function projectAccess(env: V1Env, auth: Auth, projectId: string) {
    const project = await env.DB.prepare("SELECT * FROM projects WHERE id=?").bind(projectId).first<Record<string, unknown>>(); if (!project) return null;
    if (auth.globalAdmin) return project; const member = await membership(env, auth.id, String(project.trade_id)); if (!member) return null;
    if (member.role === "admin_metier") return project;
    if (member.role === "freelance" && member.id === project.freelancer_membership_id) return project;
    if (member.role === "mandataire" && member.id === project.mandataire_membership_id) return project;
    return null;
  }

  async function handleProjectAction(request: Request, env: V1Env, auth: Auth, projectId: string, action: string) {
    const project = await projectAccess(env, auth, projectId); if (!project) return fail("Projet introuvable ou inaccessible.", 404);
    const member = auth.globalAdmin ? null : await membership(env, auth.id, String(project.trade_id)); const input = await body(request); const comment = cleanText(input?.comment, 1500);
    if (action === "request-validation") {
      if (request.method !== "POST" || member?.role !== "freelance" || project.status !== "in_progress") return fail("Transition non autorisée.", 409, "invalid_transition");
      await env.DB.batch([env.DB.prepare("UPDATE projects SET status='validation_requested',updated_at=? WHERE id=? AND status='in_progress'").bind(now(), projectId), env.DB.prepare("INSERT INTO validations (id,trade_id,project_id,requested_by,status,comment) VALUES (?,?,?,?, 'requested',?)").bind(id("val"), project.trade_id, projectId, auth.id, comment || null), env.DB.prepare("INSERT INTO project_events (id,trade_id,project_id,actor_user_id,event_type,summary) VALUES (?,?,?,?,?,?)").bind(id("evt"), project.trade_id, projectId, auth.id, "validation.requested", "Validation demandée")]); return reply({ status: "validation_requested" });
    }
    if (action === "correction") {
      if (request.method !== "POST" || member?.role !== "mandataire" || project.status !== "validation_requested") return fail("Transition non autorisée.", 409, "invalid_transition");
      await env.DB.batch([env.DB.prepare("UPDATE projects SET status='correction_requested',updated_at=? WHERE id=?").bind(now(), projectId), env.DB.prepare("UPDATE validations SET status='correction_requested',decided_by=?,decided_at=?,comment=? WHERE project_id=? AND status='requested'").bind(auth.id, now(), comment || null, projectId), env.DB.prepare("INSERT INTO project_events (id,trade_id,project_id,actor_user_id,event_type,summary) VALUES (?,?,?,?,?,?)").bind(id("evt"), project.trade_id, projectId, auth.id, "correction.requested", "Correction demandée")]); return reply({ status: "correction_requested" });
    }
    if (action === "resubmit") {
      if (request.method !== "POST" || member?.role !== "freelance" || project.status !== "correction_requested") return fail("Transition non autorisée.", 409, "invalid_transition");
      await env.DB.batch([env.DB.prepare("UPDATE projects SET status='validation_requested',updated_at=? WHERE id=?").bind(now(), projectId), env.DB.prepare("INSERT INTO validations (id,trade_id,project_id,requested_by,status,comment) VALUES (?,?,?,?, 'requested',?)").bind(id("val"), project.trade_id, projectId, auth.id, comment || null)]); return reply({ status: "validation_requested" });
    }
    if (action === "close") {
      if (request.method !== "POST" || member?.role !== "mandataire" || project.status !== "validation_requested") return fail("Transition non autorisée.", 409, "invalid_transition");
      const score = int(input?.score, 1, 5); if (score === null) return fail("Une note de 1 à 5 est obligatoire.", 400);
      const freelancer = await env.DB.prepare("SELECT tm.*,u.id user_id FROM trade_memberships tm JOIN users u ON u.id=tm.user_id WHERE tm.id=?").bind(project.freelancer_membership_id).first<Record<string, unknown>>(); if (!freelancer) return fail("Freelance introuvable.", 409);
      const oldCredits = Number(freelancer.credits), reserved = Number(project.reserved_credits), bonus = Math.max(0, score - 3), newCredits = Math.min(100, oldCredits + bonus);
      await env.DB.batch([env.DB.prepare("UPDATE projects SET status='closed',closed_at=?,updated_at=? WHERE id=? AND status='validation_requested'").bind(now(), now(), projectId), env.DB.prepare("UPDATE validations SET status='accepted',decided_by=?,decided_at=? WHERE project_id=? AND status='requested'").bind(auth.id, now(), projectId), env.DB.prepare("UPDATE trade_memberships SET reserved_credits=MAX(0,reserved_credits-?),credits=?,updated_at=? WHERE id=?").bind(reserved, newCredits, now(), project.freelancer_membership_id), env.DB.prepare("INSERT INTO credit_movements (id,trade_id,membership_id,project_id,value_before,delta,value_after,reason,actor_user_id,automatic) VALUES (?,?,?,?,?,?,?,?,?,1)").bind(id("crm"), project.trade_id, project.freelancer_membership_id, projectId, oldCredits, bonus, newCredits, "Clôture du projet et bonus validé", auth.id), env.DB.prepare("INSERT INTO ratings (id,trade_id,project_id,rater_user_id,rated_user_id,score,comment) VALUES (?,?,?,?,?,?,?)").bind(id("rat"), project.trade_id, projectId, auth.id, freelancer.user_id, score, comment || null), env.DB.prepare("INSERT INTO invoices (id,trade_id,project_id,reference,amount_cents,status) VALUES (?,?,?,?,?,'to_invoice')").bind(id("inv"), project.trade_id, projectId, `FAC-${projectId.slice(-8).toUpperCase()}`, project.amount_cents), env.DB.prepare("INSERT INTO project_events (id,trade_id,project_id,actor_user_id,event_type,summary) VALUES (?,?,?,?,?,?)").bind(id("evt"), project.trade_id, projectId, auth.id, "project.closed", "Projet clôturé")]); return reply({ status: "closed", credits: newCredits, bonus });
    }
    return fail("Action inconnue.", 404);
  }

  async function handleMilestones(request: Request, env: V1Env, auth: Auth, projectId?: string, milestoneId?: string) {
    if (request.method === "POST" && projectId) { const project = await projectAccess(env, auth, projectId); if (!project) return fail("Projet introuvable ou inaccessible.", 404); const member = auth.globalAdmin ? null : await membership(env, auth.id, String(project.trade_id)); if (!auth.globalAdmin && member?.role !== "mandataire" && member?.role !== "admin_metier") return fail("Accès refusé.", 403); const input = await body(request); const title = cleanText(input?.title, 160), dueAt = cleanText(input?.dueAt, 40); if (!title) return fail("Le titre du jalon est obligatoire.", 400); const count = await env.DB.prepare("SELECT COUNT(*) count FROM milestones WHERE project_id=?").bind(projectId).first<{ count: number }>(); const milestone = id("mil"); await env.DB.batch([env.DB.prepare("INSERT INTO milestones (id,trade_id,project_id,title,due_at,position) VALUES (?,?,?,?,?,?)").bind(milestone, project.trade_id, projectId, title, dueAt || null, Number(count?.count || 0)), env.DB.prepare("INSERT INTO project_events (id,trade_id,project_id,actor_user_id,event_type,summary) VALUES (?,?,?,?,?,?)").bind(id("evt"), project.trade_id, projectId, auth.id, "milestone.created", `Jalon créé : ${title}`)]); return reply({ id: milestone, status: "planned" }, 201); }
    if (request.method === "PATCH" && milestoneId) { const row = await env.DB.prepare("SELECT m.*,p.freelancer_membership_id,p.mandataire_membership_id FROM milestones m JOIN projects p ON p.id=m.project_id WHERE m.id=?").bind(milestoneId).first<Record<string, unknown>>(); if (!row || !(await projectAccess(env, auth, String(row.project_id)))) return fail("Jalon introuvable ou inaccessible.", 404); const member = auth.globalAdmin ? null : await membership(env, auth.id, String(row.trade_id)); const input = await body(request); const status = cleanText(input?.status, 40); const allowed: Record<string, string[]> = { planned: ["in_progress", "cancelled"], in_progress: ["submitted", "cancelled"], submitted: ["validated", "in_progress"], validated: [], late: ["submitted", "cancelled"], cancelled: [] }; if (!allowed[String(row.status)]?.includes(status)) return fail("Transition de jalon invalide.", 409); const roleAllowed = auth.globalAdmin || member?.role === "admin_metier" || (member?.role === "freelance" && ["in_progress", "submitted"].includes(status)) || (member?.role === "mandataire" && ["validated", "in_progress", "cancelled"].includes(status)); if (!roleAllowed) return fail("Accès refusé.", 403); await env.DB.batch([env.DB.prepare("UPDATE milestones SET status=?,updated_at=? WHERE id=?").bind(status, now(), milestoneId), env.DB.prepare("INSERT INTO project_events (id,trade_id,project_id,actor_user_id,event_type,summary) VALUES (?,?,?,?,?,?)").bind(id("evt"), row.trade_id, row.project_id, auth.id, "milestone.updated", `Jalon : ${status}`)]); return reply({ id: milestoneId, status }); }
    return fail("Méthode non autorisée.", 405);
  }

  async function documentAllowed(env: V1Env, auth: Auth, doc: Record<string, unknown>) {
    if (auth.globalAdmin) return true; const member = await membership(env, auth.id, String(doc.trade_id)); if (!member) return false;
    if (member.role === "admin_metier") return true;
    if (doc.visibility === "trade_freelance") return member.role === "freelance";
    if (doc.visibility === "trade_mandataire") return member.role === "mandataire";
    if (doc.project_id) return Boolean(await projectAccess(env, auth, String(doc.project_id)));
    if (doc.membership_request_id) { const req = await env.DB.prepare("SELECT user_id FROM membership_requests WHERE id=?").bind(doc.membership_request_id).first<{ user_id: string }>(); return req?.user_id === auth.id; }
    if (doc.visibility === "quote_parties") { const q = doc.quote_request_id ? await env.DB.prepare("SELECT tm.user_id FROM quote_requests qr JOIN trade_memberships tm ON tm.id=qr.mandataire_membership_id WHERE qr.id=?").bind(doc.quote_request_id).first<{ user_id: string }>() : await env.DB.prepare("SELECT tm.user_id FROM quotes q JOIN quote_requests qr ON qr.id=q.quote_request_id JOIN trade_memberships tm ON tm.id=qr.mandataire_membership_id WHERE q.id=?").bind(doc.quote_id).first<{ user_id: string }>(); return q?.user_id === auth.id; }
    return false;
  }

  async function handleDocuments(request: Request, env: V1Env, auth: Auth, documentId?: string, action?: string) {
    if (request.method === "GET" && documentId && action === "download") {
      const doc = await env.DB.prepare("SELECT * FROM documents WHERE id=? AND status='active'").bind(documentId).first<Record<string, unknown>>(); if (!doc || !(await documentAllowed(env, auth, doc))) return fail("Document introuvable ou inaccessible.", 404);
      const object = await env.BUCKET.get(String(doc.storage_key)); if (!object) return fail("Document introuvable.", 404, "missing_object"); const headers = new Headers(); headers.set("content-type", String(doc.mime_type)); headers.set("content-length", String(doc.size_bytes)); headers.set("content-disposition", `attachment; filename*=UTF-8''${encodeURIComponent(String(doc.original_name))}`); headers.set("cache-control", "private, no-store"); headers.set("x-content-type-options", "nosniff"); return new Response(object.body, { headers });
    }
    if (request.method === "DELETE" && documentId) {
      const doc = await env.DB.prepare("SELECT * FROM documents WHERE id=? AND status='active'").bind(documentId).first<Record<string, unknown>>(); if (!doc) return fail("Document introuvable.", 404); const member = await requireTradeRole(env, auth, String(doc.trade_id), ["admin_metier"]); if (!member && doc.owner_user_id !== auth.id) return fail("Accès refusé.", 403); await env.DB.prepare("UPDATE documents SET status='archived',archived_at=?,updated_at=? WHERE id=?").bind(now(), now(), documentId).run(); await audit(env, auth, "document.archived", "document", documentId, String(doc.trade_id)); return reply({ id: documentId, status: "archived" });
    }
    if (request.method === "GET") {
      const url = new URL(request.url); const tradeId = cleanText(url.searchParams.get("tradeId"), 80); const projectId = cleanText(url.searchParams.get("projectId"), 100); const area = cleanText(url.searchParams.get("area"), 40); if (!tradeId) return fail("Métier obligatoire.", 400);
      if (!(await membership(env, auth.id, tradeId)) && !auth.globalAdmin) return fail("Accès refusé.", 403); let sql = "SELECT id,trade_id,project_id,area,original_name,mime_type,size_bytes,visibility,created_at FROM documents WHERE trade_id=? AND status='active'"; const bindings: unknown[] = [tradeId]; if (projectId) { sql += " AND project_id=?"; bindings.push(projectId); } if (area) { sql += " AND area=?"; bindings.push(area); } sql += " ORDER BY created_at DESC"; const rows = (await env.DB.prepare(sql).bind(...bindings).all<Record<string, unknown>>()).results; const visible = []; for (const row of rows) if (await documentAllowed(env, auth, row)) visible.push({ ...row, downloadUrl: `/api/v1/documents/${row.id}/download` }); return reply({ documents: visible });
    }
    if (request.method !== "POST") return fail("Méthode non autorisée.", 405);
    const form = await request.formData(); const file = form.get("file"); const tradeId = cleanText(form.get("tradeId"), 80); const projectId = cleanText(form.get("projectId"), 100); const area = cleanText(form.get("area"), 40); const visibility = cleanText(form.get("visibility"), 40) || "project";
    const shareFolderId = cleanText(form.get("shareFolderId"), 100);
    if (!(file instanceof File) || !tradeId) return fail("Fichier et métier obligatoires.", 400); if (file.size === 0 || file.size > maxUploadBytes) return fail("Le fichier doit être compris entre 1 octet et 20 Mo.", 413, "file_size"); const original = file.name.replace(/[\\/\0]/g, "_").slice(0, 180); const ext = (original.split(".").pop() || "").toLowerCase(); if (!allowedExtensions.has(ext)) return fail("Ce format de fichier n’est pas autorisé.", 415, "file_type");
    let allowed = false; if (projectId) { const project = await projectAccess(env, auth, projectId); const member = await membership(env, auth.id, tradeId); allowed = Boolean(project && project.trade_id === tradeId && allowedProjectAreas.has(area) && canUploadProjectArea(auth.globalAdmin ? "admin_eureka" : member?.role || "", area)); } else { const admin = await requireTradeRole(env, auth, tradeId, ["admin_metier"]); allowed = Boolean(admin && ["partage_freelance", "partage_mandataire", "adhesion"].includes(area)); if (allowed && shareFolderId) { const folder = await env.DB.prepare("SELECT id,audience FROM share_folders WHERE id=? AND trade_id=? AND status='active'").bind(shareFolderId, tradeId).first<Record<string, unknown>>(); allowed = Boolean(folder && area === `partage_${folder.audience}`); } } if (!allowed) return fail("Dépôt non autorisé.", 403, "forbidden");
    const document = id("doc"), key = `trades/${tradeId}/${projectId ? `projects/${projectId}` : "shared"}/${area}/${document}`; await env.BUCKET.put(key, await file.arrayBuffer(), { httpMetadata: { contentType: file.type || "application/octet-stream" }, customMetadata: { originalName: original, documentId: document } }); try { await env.DB.prepare("INSERT INTO documents (id,trade_id,project_id,share_folder_id,area,owner_user_id,original_name,storage_key,mime_type,size_bytes,visibility) VALUES (?,?,?,?,?,?,?,?,?,?,?)").bind(document, tradeId, projectId || null, shareFolderId || null, area, auth.id, original, key, file.type || "application/octet-stream", file.size, projectId ? "project" : visibility).run(); } catch { await env.BUCKET.delete(key); return fail("Impossible d’enregistrer le document.", 500); }
    if (projectId) {
      await env.DB.prepare("INSERT INTO project_events (id,trade_id,project_id,actor_user_id,event_type,summary,metadata_json) VALUES (?,?,?,?,?,?,?)").bind(id("evt"), tradeId, projectId, auth.id, "document.added", `Document ajouté : ${original}`, JSON.stringify({ documentId: document, area })).run();
      const parties = (await env.DB.prepare("SELECT tm.user_id FROM projects p JOIN trade_memberships tm ON tm.id IN (p.mandataire_membership_id,p.freelancer_membership_id) WHERE p.id=? AND tm.user_id!=?").bind(projectId, auth.id).all<{ user_id: string }>()).results;
      for (const party of parties) await notify(env, party.user_id, tradeId, "document_added", "Nouveau document", original, `/projets/${projectId}`);
    }
    return reply({ id: document, originalName: original, downloadUrl: `/api/v1/documents/${document}/download` }, 201);
  }

  async function handleGlobalMilestoneUpdate(request: Request, env: V1Env, auth: Auth, milestoneId: string) {
    if (request.method !== "PATCH") return fail("Méthode non autorisée.", 405);
    const milestone = await env.DB.prepare("SELECT m.id,m.project_id,m.title,m.due_at,gp.created_by FROM global_project_milestones m JOIN global_projects gp ON gp.id=m.project_id WHERE m.id=?").bind(milestoneId).first<{ id: string; project_id: string; title: string; due_at: string | null; created_by: string }>();
    if (!milestone) return fail("Jalon introuvable.", 404);
    if (!auth.globalAdmin && milestone.created_by !== auth.id) return fail("Seul le créateur du projet peut modifier les jalons.", 403, "project_admin_required");
    const input = await body(request);
    const title = cleanText(input?.title, 160);
    const dueAt = validGlobalProjectDate(input?.dueAt);
    if (!title) return fail("Le titre du jalon est obligatoire.", 400, "validation_error");
    if (dueAt === undefined) return fail("L’échéance du jalon est invalide.", 400, "invalid_due_date");
    await env.DB.prepare("UPDATE global_project_milestones SET title=?,due_at=? WHERE id=?").bind(title, dueAt, milestoneId).run();
    return reply({ id: milestoneId, title, due_at: dueAt });
  }

  async function handleNotifications(request: Request, env: V1Env, auth: Auth, notificationId?: string) {
    if (request.method === "GET") return reply({ notifications: (await env.DB.prepare("SELECT id,kind,title,message,target_path,read_at,created_at FROM notifications WHERE user_id=? AND (kind!='global_session_reminder' OR created_at<=?) ORDER BY created_at DESC").bind(auth.id, now()).all()).results });
    if (request.method === "PATCH" && notificationId) { const current = now(); const result = await env.DB.prepare("UPDATE notifications SET read_at=COALESCE(read_at,?) WHERE id=? AND user_id=? AND (kind!='global_session_reminder' OR created_at<=?)").bind(current, notificationId, auth.id, current).run(); if (!result.meta.changes) return fail("Notification introuvable.", 404); return reply({ id: notificationId, read: true }); } return fail("Méthode non autorisée.", 405);
  }

  async function globalProjectContributor(env: V1Env, auth: Auth, projectId: string) {
    const project = await env.DB.prepare("SELECT id,title,created_by,status FROM global_projects WHERE id=?").bind(projectId).first<Record<string, unknown>>();
    if (!project) return null;
    if (auth.globalAdmin || project.created_by === auth.id) return project;
    const participant = await env.DB.prepare("SELECT status FROM global_project_participants WHERE project_id=? AND user_id=?").bind(projectId, auth.id).first<{ status: string }>();
    return participant?.status === "accepted" ? project : null;
  }

  async function globalProjectPermission(env: V1Env, auth: Auth, projectId: string, action: "modify" | "delete") {
    const project = await env.DB.prepare("SELECT id,created_by FROM global_projects WHERE id=?").bind(projectId).first<{ id: string; created_by: string }>();
    if (!project) return null;
    if (auth.globalAdmin || project.created_by === auth.id) return "admin";
    const permission = await env.DB.prepare("SELECT can_modify,can_delete FROM global_project_permissions WHERE project_id=? AND user_id=?").bind(projectId, auth.id).first<{ can_modify: number; can_delete: number }>();
    if (action === "modify" && Boolean(permission?.can_modify)) return "granted";
    if (action === "delete" && Boolean(permission?.can_delete)) return "granted";
    return null;
  }

  async function globalProjectDocumentPermission(env: V1Env, auth: Auth, projectId: string, action: "import" | "export" | "move" | "delete") {
    const project = await env.DB.prepare("SELECT id,created_by FROM global_projects WHERE id=?").bind(projectId).first<{ id: string; created_by: string }>();
    if (!project) return null;
    if (auth.globalAdmin || project.created_by === auth.id) return "admin";
    const column = action === "import" ? "can_import" : action === "export" ? "can_export" : action === "move" ? "can_move" : "can_delete";
    const permission = await env.DB.prepare(`SELECT ${column} allowed FROM global_project_permissions WHERE project_id=? AND user_id=?`).bind(projectId, auth.id).first<{ allowed: number }>();
    return Boolean(permission?.allowed) ? "granted" : null;
  }

  async function createGlobalProjectNote(request: Request, env: V1Env, auth: Auth, projectId?: string) {
    if (request.method !== "POST") return fail("Méthode non autorisée.", 405);
    const project = projectId ? await globalProjectContributor(env, auth, projectId) : null;
    if (projectId && !project) return fail("Projet introuvable ou inaccessible.", 404);
    if (project?.status === "archived") return fail("Ce projet est archivé.", 409, "project_archived");
    const input = await body(request); if (!input) return fail("Données invalides.", 400);
    const title = cleanText(input.title, 160);
    const subject = cleanText(input.subject, 120);
    const description = typeof input.description === "string" ? input.description.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "").trim().slice(0, 8000) : "";
    if (!title || !subject || !description) return fail("Le titre, le sujet et la description sont obligatoires.", 400, "validation_error");
    const notebookId = typeof input.notebookId === "string" ? cleanText(input.notebookId, 80) : "";
    if (projectId && notebookId) {
      const notebook = await env.DB.prepare("SELECT id FROM global_project_notebooks WHERE id=? AND project_id=?").bind(notebookId, projectId).first();
      if (!notebook) return fail("Bloc-notes introuvable dans ce projet.", 404, "notebook_not_found");
    }
    const noteId = id("gnote"), createdAt = now();
    await env.DB.prepare("INSERT INTO global_project_notes (id,project_id,created_by,title,subject,description,notebook_id,created_at) VALUES (?,?,?,?,?,?,?,?)").bind(noteId, projectId || null, auth.id, title, subject, description, notebookId || null, createdAt).run();
    return reply({ id: noteId, project_id: projectId || null, title, subject, description, notebook_id: notebookId || null, created_by: auth.id, author_user_id: auth.id, author_name: auth.name, created_at: createdAt, project_title: project?.title || null }, 201);
  }

  function checklistInput(input: Record<string, unknown> | null) {
    const name = typeof input?.name === "string" ? cleanText(input.name, 120) : "";
    const rawItems = input?.items;
    if (!name || !Array.isArray(rawItems) || !rawItems.length || rawItems.length > 500) return null;
    const items: { id: string; label: string; done: boolean }[] = [];
    const ids = new Set<string>();
    for (const item of rawItems) {
      if (!item || typeof item !== "object" || typeof item.id !== "string" || typeof item.label !== "string" || typeof item.done !== "boolean") return null;
      const itemId = cleanText(item.id, 80), label = cleanText(item.label, 180);
      if (!itemId || !label || ids.has(itemId)) return null;
      ids.add(itemId); items.push({ id: itemId, label, done: item.done });
    }
    return { name, items };
  }

  async function handleChecklistUse(request: Request, env: V1Env, auth: Auth, useId: string) {
    const use = await env.DB.prepare("SELECT u.*,c.project_id FROM global_project_checklist_uses u JOIN global_project_checklists c ON c.id=u.checklist_id WHERE u.id=?").bind(useId).first<Record<string, unknown>>();
    if (!use) return fail("Utilisation introuvable.", 404);
    const project = await globalProjectContributor(env, auth, String(use.project_id));
    if (!project || use.user_id !== auth.id) return fail("Utilisation introuvable.", 404);
    if (project?.status === "archived") return fail("Ce projet est archivé.", 409, "project_archived");
    if (use.status !== "draft") return fail("Une utilisation terminée ne peut plus être modifiée.", 409, "use_completed");
    const input = await body(request);
    if (typeof input?.updatedAt !== "string" || !input.updatedAt || input.updatedAt.length > 80 || Number.isNaN(Date.parse(input.updatedAt))) return fail("Actualisez l’utilisation avant de continuer.", 400, "version_required");
    if (request.method === "DELETE") {
      const result = await env.DB.prepare("DELETE FROM global_project_checklist_uses WHERE id=? AND user_id=? AND status='draft' AND updated_at=?").bind(useId, auth.id, input.updatedAt).run();
      return result.meta.changes ? reply({ id: useId, deleted: true }) : fail("Cette utilisation a été modifiée. Actualisez-la.", 409, "use_conflict");
    }
    if (request.method !== "PATCH") return fail("Méthode non autorisée.", 405);
    const validated = checklistInput(input);
    if (!validated || !(input.status === "draft" || input.status === "completed")) return fail("Le nom et les éléments de l’utilisation sont obligatoires.", 400, "validation_error");
    const original = JSON.parse(String(use.items_json)) as { id: string; label: string; done: boolean }[];
    if (original.length !== validated.items.length || original.some((item, index) => item.id !== validated.items[index].id || item.label !== validated.items[index].label)) return fail("Les éléments de cette utilisation ne peuvent pas être modifiés.", 400, "invalid_use_items");
    const updatedAt = new Date(Math.max(Date.now(), Date.parse(input.updatedAt) + 1)).toISOString();
    const completedAt = input.status === "completed" ? updatedAt : null;
    const result = await env.DB.prepare("UPDATE global_project_checklist_uses SET name=?,items_json=?,status=?,updated_at=?,completed_at=? WHERE id=? AND user_id=? AND status='draft' AND updated_at=?").bind(validated.name, JSON.stringify(validated.items), input.status, updatedAt, completedAt, useId, auth.id, input.updatedAt).run();
    if (!result.meta.changes) return fail("Cette utilisation a été modifiée. Actualisez-la.", 409, "use_conflict");
    return reply({ id: useId, name: validated.name, items: validated.items, status: input.status, updated_at: updatedAt, completed_at: completedAt });
  }

  async function updateGlobalProjectNote(request: Request, env: V1Env, auth: Auth, noteId: string) {
    const note = await env.DB.prepare("SELECT id,project_id,notebook_id,created_by FROM global_project_notes WHERE id=?").bind(noteId).first<{ id: string; project_id: string | null; notebook_id: string | null; created_by: string }>();
    if (!note) return fail("Note introuvable.", 404);
    if (note.project_id && !await globalProjectContributor(env, auth, note.project_id)) return fail("Projet introuvable ou inaccessible.", 404);
    if (request.method === "DELETE") {
      if (note.project_id) {
        const project = await globalProjectContributor(env, auth, note.project_id);
        if (!project) return fail("Projet introuvable ou inaccessible.", 404);
        if (project.status === "archived") return fail("Ce projet est archivé.", 409, "project_archived");
        if (!await globalProjectPermission(env, auth, note.project_id, "delete")) return fail("Vous ne disposez pas du droit de suppression sur ce projet.", 403, "permission_delete_required");
      } else if (note.created_by !== auth.id && !auth.globalAdmin) return fail("Vous ne pouvez supprimer que vos propres notes.", 403, "permission_delete_required");
      await env.DB.prepare("DELETE FROM global_project_notes WHERE id=?").bind(noteId).run();
      return reply({ id: noteId, deleted: true });
    }
    if (request.method !== "PATCH") return fail("Méthode non autorisée.", 405);
    const input = await body(request);
    if (input && Object.prototype.hasOwnProperty.call(input, "targetProjectId")) {
      if (!auth.globalAdmin && note.created_by !== auth.id && !note.project_id) return fail("Vous ne pouvez déplacer que vos propres notes.", 403, "permission_move_required");
      if (note.project_id) {
        const source = await globalProjectContributor(env, auth, note.project_id);
        if (!source) return fail("Projet source introuvable ou inaccessible.", 404);
        if (source.status === "archived") return fail("Ce projet est archivé.", 409, "project_archived");
        if (!await globalProjectDocumentPermission(env, auth, note.project_id, "move")) return fail("Vous ne disposez pas du droit de déplacement dans le projet source.", 403, "permission_move_required");
      }
      const rawTarget = input.targetProjectId;
      const targetProjectId = typeof rawTarget === "string" ? cleanText(rawTarget, 80) : "";
      if (rawTarget !== null && rawTarget !== undefined && !targetProjectId) return fail("Le projet de destination est invalide.", 400, "invalid_destination");
      if (!targetProjectId && note.created_by !== auth.id && !auth.globalAdmin) return fail("Seul l’auteur peut déplacer une note vers son bloc note personnel.", 403, "permission_move_required");
      if (targetProjectId) {
        const target = await globalProjectContributor(env, auth, targetProjectId);
        if (!target) return fail("Projet de destination introuvable ou inaccessible.", 404);
        if (target.status === "archived") return fail("Le projet de destination est archivé.", 409, "project_archived");
        if (!await globalProjectDocumentPermission(env, auth, targetProjectId, "move")) return fail("Vous ne disposez pas du droit de déplacement dans le projet de destination.", 403, "permission_move_required");
      }
      await env.DB.prepare("UPDATE global_project_notes SET project_id=?,notebook_id=? WHERE id=?").bind(targetProjectId || null, targetProjectId === note.project_id ? note.notebook_id : null, noteId).run();
      return reply({ id: noteId, project_id: targetProjectId || null });
    }
    if (note.created_by !== auth.id && !auth.globalAdmin) {
      if (!note.project_id) return fail("Vous ne pouvez modifier que vos propres notes.", 403, "permission_modify_required");
      if (!await globalProjectPermission(env, auth, note.project_id, "modify")) return fail("Vous ne disposez pas du droit de modification sur ce projet.", 403, "permission_modify_required");
    }
    const status = cleanText(input?.status, 20);
    if (!["todo", "in_progress", "treated"].includes(status)) return fail("Statut de note invalide.", 400, "invalid_note_status");
    await env.DB.prepare("UPDATE global_project_notes SET status=? WHERE id=?").bind(status, noteId).run();
    return reply({ id: noteId, status });
  }

  function validGlobalProjectDate(value: unknown) {
    if (value === undefined || value === null || value === "") return null;
    if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return undefined;
    const date = new Date(`${value}T00:00:00.000Z`);
    return Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value ? undefined : value;
  }

  async function recordGlobalTaskEvent(env: V1Env, auth: Auth, projectId: string, taskId: string, eventType: string, summary: string, metadata?: Record<string, unknown>) {
    await env.DB.prepare("INSERT INTO global_project_task_events (id,project_id,task_id,actor_user_id,event_type,summary,metadata_json) VALUES (?,?,?,?,?,?,?)").bind(id("gtevt"), projectId, taskId, auth.id, eventType, summary, metadata ? JSON.stringify(metadata) : null).run();
  }

  async function notifyTaskParties(env: V1Env, auth: Auth, projectId: string, taskId: string, title: string, message: string) {
    const task = await env.DB.prepare("SELECT t.title,t.created_by,t.assignee_user_id,p.created_by project_owner FROM global_project_tasks t JOIN global_projects p ON p.id=t.project_id WHERE t.id=? AND t.project_id=?").bind(taskId, projectId).first<{ title: string; created_by: string; assignee_user_id: string | null; project_owner: string }>();
    if (!task) return;
    for (const userId of new Set([task.created_by, task.assignee_user_id].filter((value): value is string => Boolean(value) && value !== auth.id))) {
      const participant = await env.DB.prepare("SELECT status FROM global_project_participants WHERE project_id=? AND user_id=?").bind(projectId, userId).first<{ status: string }>();
      if (userId === task.project_owner || participant?.status === "accepted") await notify(env, userId, null, "global_task_updated", title, `${task.title} — ${message}`, `/global-projects/${projectId}`);
    }
  }

  async function handleGlobalTaskDocument(request: Request, env: V1Env, auth: Auth, documentId?: string, action?: string) {
    if (request.method !== "GET" || !documentId || action !== "download") return fail("Méthode non autorisée.", 405);
    const document = await env.DB.prepare("SELECT * FROM global_project_documents WHERE id=?").bind(documentId).first<Record<string, unknown>>();
    if (!document || !await globalProjectContributor(env, auth, String(document.project_id))) return fail("Document introuvable ou inaccessible.", 404);
    if (!await globalProjectDocumentPermission(env, auth, String(document.project_id), "export")) return fail("Vous ne disposez pas du droit d’exportation.", 403, "permission_export_required");
    const object = await env.BUCKET.get(String(document.storage_key));
    if (!object) return fail("Document introuvable.", 404, "missing_object");
    const headers = new Headers();
    const contentType = String(document.mime_type);
    const inline = new URL(request.url).searchParams.get("inline") === "1" && ["application/pdf", "text/plain"].includes(contentType);
    headers.set("content-type", contentType);
    headers.set("content-length", String(document.size_bytes));
    headers.set("content-disposition", `${inline ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(String(document.original_name))}`);
    headers.set("cache-control", "private, no-store");
    headers.set("x-content-type-options", "nosniff");
    return new Response(object.body, { headers });
  }

  async function handleGlobalSessionDocument(request: Request, env: V1Env, auth: Auth, documentId?: string, action?: string) {
    if (request.method !== "GET" || !documentId || action !== "download") return fail("Méthode non autorisée.", 405);
    const document = await env.DB.prepare("SELECT * FROM global_project_documents WHERE id=?").bind(documentId).first<Record<string, unknown>>();
    if (!document || !await globalProjectContributor(env, auth, String(document.project_id))) return fail("Document introuvable ou inaccessible.", 404);
    if (!await globalProjectDocumentPermission(env, auth, String(document.project_id), "export")) return fail("Vous ne disposez pas du droit d’exportation.", 403, "permission_export_required");
    const object = await env.BUCKET.get(String(document.storage_key));
    if (!object) return fail("Document introuvable.", 404, "missing_object");
    const headers = new Headers();
    const contentType = String(document.mime_type);
    const inline = new URL(request.url).searchParams.get("inline") === "1" && ["application/pdf", "text/plain"].includes(contentType);
    headers.set("content-type", contentType);
    headers.set("content-length", String(document.size_bytes));
    headers.set("content-disposition", `${inline ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(String(document.original_name))}`);
    headers.set("cache-control", "private, no-store");
    headers.set("x-content-type-options", "nosniff");
    return new Response(object.body, { headers });
  }

  async function handleGlobalTypography(request: Request, env: V1Env, auth: Auth) {
    if (request.method === "GET") {
      const row = await env.DB.prepare("SELECT value_json FROM global_typography_settings WHERE setting_key='sitewide'").first<{ value_json: unknown }>();
      if (!row?.value_json) return reply({ settings: defaultTypography });
      let value = row.value_json;
      if (typeof value === "string") {
        try { value = JSON.parse(value) } catch { return fail("Les paramètres typographiques enregistrés sont invalides.", 500, "invalid_stored_typography") }
      }
      return reply({ settings: { ...defaultTypography, ...value as object } });
    }
    if (request.method !== "PUT") return fail("Méthode non autorisée.", 405);
    if (!auth.globalAdmin) return fail("Seul un administrateur Eurêka peut modifier la typographie globale.", 403, "global_admin_required");
    const input = await body(request);
    const settings = input?.settings;
    if (!settings || typeof settings !== "object" || Array.isArray(settings)) return fail("Paramètres typographiques invalides.", 400, "invalid_typography");
    const validated: Record<string, number> = {};
    for (const key of Object.keys(defaultTypography) as (keyof typeof defaultTypography)[]) {
      const value = (settings as Record<string, unknown>)[key];
      if (typeof value !== "number" || !Number.isInteger(value) || value < 10 || value > 48) return fail(`Taille de police invalide pour « ${key} ».`, 400, "invalid_typography");
      validated[key] = value;
    }
    await env.DB.prepare("INSERT INTO global_typography_settings (setting_key,value_json,updated_by,updated_at) VALUES ('sitewide',?,?,?) ON CONFLICT(setting_key) DO UPDATE SET value_json=excluded.value_json,updated_by=excluded.updated_by,updated_at=excluded.updated_at").bind(JSON.stringify(validated), auth.id, now()).run();
    await audit(env, auth, "global_typography.updated", "global_typography", "sitewide", null, validated);
    return reply({ settings: validated });
  }

  async function handleExampleProject(request: Request, env: V1Env, auth: Auth) {
    if (request.method !== "POST") return fail("Méthode non autorisée.", 405);
    const existing = await env.DB.prepare("SELECT id FROM global_projects WHERE created_by=? AND is_example=1").bind(auth.id).first<{ id: string }>();
    if (existing) return reply({ id: existing.id, existing: true });
    const projectId = `example_${auth.id}`;
    const createdAt = now();
    const day = (offset: number) => { const date = new Date(); date.setDate(date.getDate() + offset); return date.toISOString() };
    const tasks = [
      { id: `${projectId}_task_1`, title: "Définir les exigences fonctionnelles", subject: "Cadrage", description: "Lister les besoins, les utilisateurs concernés et les critères de réussite.", status: "in_progress", priority: "high" },
      { id: `${projectId}_task_2`, title: "Préparer le prototype technique", subject: "Conception", description: "Documenter les choix de conception et les points à valider.", status: "todo", priority: "normal" },
      { id: `${projectId}_task_3`, title: "Vérifier les livrables", subject: "Validation", description: "Contrôler les plans, les documents et les critères d’acceptation.", status: "todo", priority: "low" },
    ];
    await env.DB.prepare("INSERT INTO global_projects (id,title,summary,status,created_by,is_example,created_at,updated_at) VALUES (?,?,?,'active',?,?,?,?) ON CONFLICT(id) DO NOTHING").bind(projectId, "Projet exemple — prototype technique", "Données de démonstration isolées : explorez les onglets, les tâches, les séances, les heures et le cahier des charges sans modifier vos projets réels.", auth.id, 1, createdAt, createdAt).run();
    await env.DB.batch([
      env.DB.prepare("INSERT INTO global_project_participants (project_id,user_id,status,accepted_at) VALUES (?,?,'accepted',?) ON CONFLICT(project_id,user_id) DO NOTHING").bind(projectId, auth.id, createdAt),
      env.DB.prepare("INSERT INTO global_project_task_subjects (id,project_id,name,created_by) VALUES (?,?,?,?) ON CONFLICT(project_id,name) DO NOTHING").bind(`${projectId}_subject_cadrage`, projectId, "Cadrage", auth.id),
      env.DB.prepare("INSERT INTO global_project_task_subjects (id,project_id,name,created_by) VALUES (?,?,?,?) ON CONFLICT(project_id,name) DO NOTHING").bind(`${projectId}_subject_conception`, projectId, "Conception", auth.id),
      env.DB.prepare("INSERT INTO global_project_task_subjects (id,project_id,name,created_by) VALUES (?,?,?,?) ON CONFLICT(project_id,name) DO NOTHING").bind(`${projectId}_subject_validation`, projectId, "Validation", auth.id),
      ...tasks.map(task => env.DB.prepare("INSERT INTO global_project_tasks (id,project_id,title,subject,description,assignee_user_id,status,priority,created_by) VALUES (?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO NOTHING").bind(task.id, projectId, task.title, task.subject, task.description, auth.id, task.status, task.priority, auth.id)),
      env.DB.prepare("INSERT INTO global_project_milestones (id,project_id,title,due_at,position,created_by) VALUES (?,?,?,?,?,?) ON CONFLICT(id) DO NOTHING").bind(`${projectId}_milestone_1`, projectId, "Cadrage et besoins validés", day(7).slice(0, 10), 0, auth.id),
      env.DB.prepare("INSERT INTO global_project_milestones (id,project_id,title,due_at,position,created_by) VALUES (?,?,?,?,?,?) ON CONFLICT(id) DO NOTHING").bind(`${projectId}_milestone_2`, projectId, "Revue du prototype", day(21).slice(0, 10), 1, auth.id),
      env.DB.prepare("INSERT INTO global_project_sessions (id,project_id,title,objective,scheduled_at,status,session_type,participant_ids,created_by) VALUES (?,?,?,?,?,'planned','session',?,?) ON CONFLICT(id) DO NOTHING").bind(`${projectId}_session_1`, projectId, "Revue de cadrage", "Valider le périmètre et les exigences.", day(2), JSON.stringify([auth.id]), auth.id),
      env.DB.prepare("INSERT INTO global_project_sessions (id,project_id,title,objective,scheduled_at,status,session_type,participant_ids,created_by) VALUES (?,?,?,?,?,'planned','milestone',?,?) ON CONFLICT(id) DO NOTHING").bind(`${projectId}_session_2`, projectId, "Jalon — validation du prototype", "Confirmer les choix de conception.", day(14), JSON.stringify([auth.id]), auth.id),
      env.DB.prepare("INSERT INTO global_project_time_entries (id,project_id,subject,person_id,minutes,started_at,ended_at) VALUES (?,?,?,?,?,?,?) ON CONFLICT(id) DO NOTHING").bind(`${projectId}_time_1`, projectId, "Cadrage", auth.id, 90, day(-1), day(-1)),
      env.DB.prepare("INSERT INTO global_project_notes (id,project_id,created_by,title,subject,description,status) VALUES (?,?,?,?,?,?,?) ON CONFLICT(id) DO NOTHING").bind(`${projectId}_note_1`, projectId, auth.id, "Points à vérifier", "Conception", "Lister les contraintes de coûts, de délais et d’assemblage à confirmer.", "todo"),
      env.DB.prepare("INSERT INTO global_project_notes (id,project_id,created_by,title,subject,description,status) VALUES (?,NULL,?,?,?,?,?) ON CONFLICT(id) DO NOTHING").bind(`${projectId}_personal_note_1`, auth.id, "Projet exemple — rappel personnel", "Exemple", "Préparer les questions à poser lors de la prochaine revue du prototype.", "todo"),
      env.DB.prepare("INSERT INTO global_project_specifications (project_id,content_json,locked,updated_by,updated_at) VALUES (?,?,0,?,?) ON CONFLICT(project_id) DO NOTHING").bind(projectId, JSON.stringify(defaultSpecification("Projet exemple — prototype technique")), auth.id, createdAt),
    ]);
    const documentId = `${projectId}_document_1`;
    const objectKey = `global-projects/${projectId}/tasks/${tasks[0].id}/${documentId}`;
    const documentExists = await env.DB.prepare("SELECT id FROM global_project_documents WHERE id=?").bind(documentId).first();
    if (!documentExists) {
      const content = new TextEncoder().encode("Document de démonstration Eurêka.\nProjet exemple — prototype technique.\nCe fichier est isolé des projets réels.\n");
      try {
        await env.BUCKET.put(objectKey, content, { httpMetadata: { contentType: "text/plain; charset=utf-8" }, customMetadata: { originalName: "note-technique-exemple.txt", documentId } });
      } catch (error) {
        if (!await env.BUCKET.get(objectKey)) throw error;
      }
      await env.DB.prepare("INSERT INTO global_project_documents (id,project_id,source_kind,source_id,source_project_id,uploaded_by,original_name,storage_key,mime_type,size_bytes) VALUES (?,?,'task',?,?,?,?,?,?,?) ON CONFLICT(id) DO NOTHING").bind(documentId, projectId, tasks[0].id, projectId, auth.id, "note-technique-exemple.txt", objectKey, "text/plain; charset=utf-8", content.length).run();
    }
    await audit(env, auth, "global_project.example_created", "global_project", projectId, null);
    return reply({ id: projectId, existing: false }, 201);
  }

  async function handleGlobalProjectFolders(request: Request, env: V1Env, auth: Auth, projectId: string, folderId?: string) {
    const project = await globalProjectContributor(env, auth, projectId);
    if (!project) return fail("Projet introuvable ou inaccessible.", 404);
    if (request.method === "GET" && !folderId) return reply({ folders: (await env.DB.prepare("SELECT id,project_id,parent_id,name,created_at FROM global_project_folders WHERE project_id=? ORDER BY parent_id,name").bind(projectId).all()).results });
    if (project.status === "archived") return fail("Ce projet est archivé.", 409, "project_archived");
    if (request.method === "POST" && !folderId) {
      if (!await globalProjectDocumentPermission(env, auth, projectId, "import")) return fail("Vous ne disposez pas du droit de création de dossier.", 403, "permission_import_required");
      const input = await body(request), name = cleanText(input?.name, 120), parentId = cleanText(input?.parentId, 80) || null;
      if (!name) return fail("Le nom du dossier est obligatoire.", 400, "invalid_folder_name");
      if (parentId && !await env.DB.prepare("SELECT id FROM global_project_folders WHERE id=? AND project_id=?").bind(parentId, projectId).first()) return fail("Le dossier parent n’existe pas dans ce projet.", 404, "folder_not_found");
      const duplicate = parentId
        ? await env.DB.prepare("SELECT id FROM global_project_folders WHERE project_id=? AND parent_id=? AND lower(name)=lower(?)").bind(projectId, parentId, name).first()
        : await env.DB.prepare("SELECT id FROM global_project_folders WHERE project_id=? AND parent_id IS NULL AND lower(name)=lower(?)").bind(projectId, name).first();
      if (duplicate) return fail("Un dossier de même nom existe déjà à cet emplacement.", 409, "folder_name_conflict");
      const newFolderId = id("gfolder");
      await env.DB.prepare("INSERT INTO global_project_folders (id,project_id,parent_id,name,created_by) VALUES (?,?,?,?,?)").bind(newFolderId, projectId, parentId, name, auth.id).run();
      return reply({ id: newFolderId, project_id: projectId, parent_id: parentId, name }, 201);
    }
    if (!folderId) return fail("Route de dossier introuvable.", 404);
    const folder = await env.DB.prepare("SELECT id,project_id,parent_id,name FROM global_project_folders WHERE id=? AND project_id=?").bind(folderId, projectId).first<{ id: string; project_id: string; parent_id: string | null; name: string }>();
    if (!folder) return fail("Dossier introuvable.", 404);
    if (request.method === "PATCH") {
      if (!await globalProjectPermission(env, auth, projectId, "modify")) return fail("Vous ne disposez pas du droit de modification sur ce projet.", 403, "permission_modify_required");
      const input = await body(request), name = cleanText(input?.name, 120);
      if (!name) return fail("Le nom du dossier est obligatoire.", 400, "invalid_folder_name");
      const duplicate = folder.parent_id
        ? await env.DB.prepare("SELECT id FROM global_project_folders WHERE project_id=? AND parent_id=? AND lower(name)=lower(?) AND id!=?").bind(projectId, folder.parent_id, name, folderId).first()
        : await env.DB.prepare("SELECT id FROM global_project_folders WHERE project_id=? AND parent_id IS NULL AND lower(name)=lower(?) AND id!=?").bind(projectId, name, folderId).first();
      if (duplicate) return fail("Un dossier de même nom existe déjà à cet emplacement.", 409, "folder_name_conflict");
      await env.DB.prepare("UPDATE global_project_folders SET name=? WHERE id=? AND project_id=?").bind(name, folderId, projectId).run();
      return reply({ id: folderId, name });
    }
    if (request.method === "DELETE") {
      if (!await globalProjectDocumentPermission(env, auth, projectId, "delete")) return fail("Vous ne disposez pas du droit de suppression sur ce projet.", 403, "permission_delete_required");
      const child = await env.DB.prepare("SELECT id FROM global_project_folders WHERE project_id=? AND parent_id=? LIMIT 1").bind(projectId, folderId).first();
      const document = await env.DB.prepare("SELECT id FROM global_project_documents WHERE project_id=? AND folder_id=? LIMIT 1").bind(projectId, folderId).first();
      if (child || document) return fail("Le dossier doit être vide avant sa suppression.", 409, "folder_not_empty");
      await env.DB.prepare("DELETE FROM global_project_folders WHERE id=? AND project_id=?").bind(folderId, projectId).run();
      return reply({ id: folderId, deleted: true });
    }
    return fail("Méthode non autorisée.", 405);
  }

  async function handleGlobalProjectDocuments(request: Request, env: V1Env, auth: Auth, projectId: string, documentId?: string, action?: string) {
    const sourceProject = await globalProjectContributor(env, auth, projectId);
    if (!sourceProject) return fail("Projet introuvable ou inaccessible.", 404);
    if (request.method === "POST" && !documentId) {
      if (sourceProject.status === "archived") return fail("Ce projet est archivé.", 409, "project_archived");
      if (!await globalProjectDocumentPermission(env, auth, projectId, "import")) return fail("Vous ne disposez pas du droit d’importation.", 403, "permission_import_required");
      const form = await request.formData(), file = form.get("file"), folderId = cleanText(form.get("folderId"), 80) || null;
      if (!(file instanceof File)) return fail("Le document est obligatoire.", 400, "document_required");
      if (file.size === 0 || file.size > maxUploadBytes) return fail("Le fichier doit être compris entre 1 octet et 20 Mo.", 413, "file_size");
      const original = file.name.replace(/[\\/\0]/g, "_").slice(0, 180), extension = (original.split(".").pop() || "").toLowerCase();
      if (!allowedExtensions.has(extension)) return fail("Ce format de fichier n’est pas autorisé.", 415, "file_type");
      if (folderId && !await env.DB.prepare("SELECT id FROM global_project_folders WHERE id=? AND project_id=?").bind(folderId, projectId).first()) return fail("Le dossier sélectionné n’existe pas dans ce projet.", 404, "folder_not_found");
      const newDocumentId = id("gdoc"), storageKey = `global-projects/${projectId}/documents/${newDocumentId}`;
      await env.BUCKET.put(storageKey, await file.arrayBuffer(), { httpMetadata: { contentType: file.type || "application/octet-stream" }, customMetadata: { originalName: original, documentId: newDocumentId } });
      try {
        await env.DB.prepare("INSERT INTO global_project_documents (id,project_id,folder_id,source_kind,source_project_id,uploaded_by,original_name,storage_key,mime_type,size_bytes) VALUES (?,?,?,'project',?,?,?,?,?,?)").bind(newDocumentId, projectId, folderId, projectId, auth.id, original, storageKey, file.type || "application/octet-stream", file.size).run();
      } catch (error) { await env.BUCKET.delete(storageKey); throw error }
      return reply({ id: newDocumentId, project_id: projectId, folder_id: folderId, original_name: original, download_url: `/api/v1/global-project-documents/${newDocumentId}/download` }, 201);
    }
    if (!documentId) return fail("Document introuvable.", 404);
    const document = await env.DB.prepare("SELECT id,project_id,folder_id,storage_key FROM global_project_documents WHERE id=? AND project_id=?").bind(documentId, projectId).first<{ id: string; project_id: string; folder_id: string | null; storage_key: string }>();
    if (!document) return fail("Document introuvable.", 404);
    if (action === "move" && request.method === "PATCH") {
      const input = await body(request), targetProjectId = cleanText(input?.targetProjectId, 80), targetFolderId = cleanText(input?.targetFolderId, 80) || null;
      if (!targetProjectId) return fail("Le projet de destination est obligatoire.", 400, "invalid_destination");
      const targetProject = await globalProjectContributor(env, auth, targetProjectId);
      if (!targetProject) return fail("Projet de destination introuvable ou inaccessible.", 404);
      if (sourceProject.status === "archived" || targetProject.status === "archived") return fail("Un projet archivé ne peut pas participer à un déplacement.", 409, "project_archived");
      if (!await globalProjectDocumentPermission(env, auth, projectId, "move") || !await globalProjectDocumentPermission(env, auth, targetProjectId, "move")) return fail("Le déplacement exige le droit correspondant dans les deux projets.", 403, "permission_move_required");
      if (targetFolderId && !await env.DB.prepare("SELECT id FROM global_project_folders WHERE id=? AND project_id=?").bind(targetFolderId, targetProjectId).first()) return fail("Le dossier de destination n’existe pas dans le projet choisi.", 404, "folder_not_found");
      await env.DB.prepare("UPDATE global_project_documents SET project_id=?,folder_id=? WHERE id=? AND project_id=?").bind(targetProjectId, targetFolderId, documentId, projectId).run();
      return reply({ id: documentId, project_id: targetProjectId, folder_id: targetFolderId });
    }
    if (request.method === "DELETE" && !action) {
      if (sourceProject.status === "archived") return fail("Ce projet est archivé.", 409, "project_archived");
      if (!await globalProjectDocumentPermission(env, auth, projectId, "delete")) return fail("Vous ne disposez pas du droit de suppression sur ce projet.", 403, "permission_delete_required");
      await env.BUCKET.delete(document.storage_key);
      await env.DB.batch([
        env.DB.prepare("DELETE FROM global_project_documents WHERE id=? AND project_id=?").bind(documentId, projectId),
        env.DB.prepare("DELETE FROM global_project_task_documents WHERE id=?").bind(documentId),
        env.DB.prepare("DELETE FROM global_project_session_documents WHERE id=?").bind(documentId),
      ]);
      return reply({ id: documentId, deleted: true });
    }
    return fail("Méthode non autorisée.", 405);
  }

  async function handleGlobalProjects(request: Request, env: V1Env, auth: Auth, projectId?: string, action?: string, taskId?: string, taskAction?: string) {
    if (projectId && action === "checklists" && taskId && taskAction === "uses") {
      const project = await globalProjectContributor(env, auth, projectId);
      if (!project) return fail("Projet introuvable ou inaccessible.", 404);
      const checklist = await env.DB.prepare("SELECT id,name,items_json FROM global_project_checklists WHERE id=? AND project_id=?").bind(taskId, projectId).first<{ id: string; name: string; items_json: string }>();
      if (!checklist) return fail("Checklist introuvable.", 404);
      if (request.method === "GET") {
        const rows = (await env.DB.prepare("SELECT id,user_id,user_name,name,items_json,status,created_at,updated_at,completed_at FROM global_project_checklist_uses WHERE checklist_id=? AND (status='completed' OR user_id=?) ORDER BY created_at DESC,id DESC").bind(taskId, auth.id).all<Record<string, unknown>>()).results;
        return reply({ uses: rows.map(({ items_json, ...row }) => ({ ...row, items: JSON.parse(String(items_json)) })) });
      }
      if (request.method === "POST") {
        if (project.status === "archived") return fail("Ce projet est archivé.", 409, "project_archived");
        const validated = checklistInput({ name: checklist.name, items: JSON.parse(checklist.items_json) });
        if (!validated) return fail("Les éléments de la checklist sont invalides.", 500, "invalid_checklist");
        const items = validated.items.map(item => ({ ...item, done: false })), useId = id("guse"), createdAt = now();
        await env.DB.prepare("INSERT INTO global_project_checklist_uses (id,checklist_id,user_id,user_name,name,items_json,status,created_at,updated_at) VALUES (?,?,?,?,?,?,'draft',?,?)").bind(useId, taskId, auth.id, auth.name, "", JSON.stringify(items), createdAt, createdAt).run();
        return reply({ id: useId, user_id: auth.id, user_name: auth.name, name: "", items, status: "draft", created_at: createdAt, updated_at: createdAt, completed_at: null }, 201);
      }
      return fail("Méthode non autorisée.", 405);
    }
    if (projectId && action === "checklists" && !taskId) {
      const project = await globalProjectContributor(env, auth, projectId);
      if (!project) return fail("Projet introuvable ou inaccessible.", 404);
      if (request.method === "GET") {
        const rows = (await env.DB.prepare("SELECT id,name,items_json,created_by,created_at,updated_at FROM global_project_checklists WHERE project_id=? ORDER BY created_at DESC").bind(projectId).all<Record<string, unknown>>()).results;
        return reply({ checklists: rows.map(row => ({ ...row, items: typeof row.items_json === "string" ? JSON.parse(String(row.items_json)) : [] })) });
      }
      if (request.method === "POST") {
        if (project.status === "archived") return fail("Ce projet est archivé.", 409, "project_archived");
        const validated = checklistInput(await body(request));
        if (!validated) return fail("Le nom et les lignes de la checklist sont invalides.", 400, "validation_error");
        const { name, items } = validated;
        const checklistId = id("gcheck"), updatedAt = now();
        await env.DB.prepare("INSERT INTO global_project_checklists (id,project_id,name,items_json,created_by,updated_at) VALUES (?,?,?,?,?,?)").bind(checklistId, projectId, name, JSON.stringify(items), auth.id, updatedAt).run();
        return reply({ id: checklistId, name, items, updated_at: updatedAt }, 201);
      }
    }
    if (projectId && action === "checklists" && taskId && !taskAction && request.method === "PATCH") {
      const project = await globalProjectContributor(env, auth, projectId);
      if (!project) return fail("Projet introuvable ou inaccessible.", 404);
      if (project.status === "archived") return fail("Ce projet est archivé.", 409, "project_archived");
      if (!await globalProjectPermission(env, auth, projectId, "modify")) return fail("Vous ne disposez pas du droit de modification.", 403, "permission_modify_required");
      const input = await body(request);
      const validated = checklistInput(input);
      if (!validated) return fail("Le nom et les lignes de la checklist sont invalides.", 400, "validation_error");
      if (typeof input?.updatedAt !== "string" || !input.updatedAt || input.updatedAt.length > 80 || Number.isNaN(Date.parse(input.updatedAt))) return fail("Actualisez la checklist avant de la modifier.", 400, "version_required");
      const updatedAt = new Date(Math.max(Date.now(), Date.parse(input.updatedAt) + 1)).toISOString();
      const result = await env.DB.prepare("UPDATE global_project_checklists SET name=?,items_json=?,updated_at=? WHERE id=? AND project_id=? AND updated_at=?").bind(validated.name, JSON.stringify(validated.items), updatedAt, taskId, projectId, input.updatedAt).run();
      if (!result.meta.changes) {
        const existing = await env.DB.prepare("SELECT id FROM global_project_checklists WHERE id=? AND project_id=?").bind(taskId, projectId).first();
        return existing ? fail("Cette checklist a été modifiée. Actualisez-la avant de réessayer.", 409, "checklist_conflict") : fail("Checklist introuvable.", 404);
      }
      return reply({ id: taskId, ...validated, updated_at: updatedAt });
    }
    if (projectId && action === "checklists" && taskId && request.method === "DELETE") {
      const project = await globalProjectContributor(env, auth, projectId);
      if (!project) return fail("Projet introuvable ou inaccessible.", 404);
      if (project.status === "archived") return fail("Ce projet est archivé.", 409, "project_archived");
      if (!await globalProjectPermission(env, auth, projectId, "delete")) return fail("Vous ne disposez pas du droit de suppression.", 403, "permission_delete_required");
      const result = await env.DB.prepare("DELETE FROM global_project_checklists WHERE id=? AND project_id=?").bind(taskId, projectId).run();
      if (!result.meta.changes) return fail("Checklist introuvable.", 404);
      return reply({ id: taskId, deleted: true });
    }
    if (projectId && action === "checklists" && taskId && taskAction === "copy") {
      const project = await globalProjectContributor(env, auth, projectId);
      if (!project) return fail("Projet introuvable ou inaccessible.", 404);
      const checklist = await env.DB.prepare("SELECT id,name,items_json FROM global_project_checklists WHERE id=? AND project_id=?").bind(taskId, projectId).first<{ id: string; name: string; items_json: string }>();
      if (!checklist) return fail("Checklist introuvable.", 404);
      const copyId = id("pcheck");
      await env.DB.prepare("INSERT INTO personal_project_checklists (id,owner_user_id,source_project_id,source_project_title,name,items_json) VALUES (?,?,?,?,?,?)").bind(copyId, auth.id, projectId, String(project.title), checklist.name, checklist.items_json).run();
      return reply({ id: copyId, name: checklist.name, source_project_id: projectId, source_project_title: project.title }, 201);
    }
    if (projectId && action === "notebooks") {
      const project = await globalProjectContributor(env, auth, projectId);
      if (!project) return fail("Projet introuvable ou inaccessible.", 404);
      if (request.method === "GET" && taskId && taskAction === "notes") {
        const notebook = await env.DB.prepare("SELECT id,name FROM global_project_notebooks WHERE id=? AND project_id=?").bind(taskId, projectId).first();
        if (!notebook) return fail("Bloc-notes introuvable.", 404);
        const notes = (await env.DB.prepare("SELECT n.id,n.project_id,n.notebook_id,n.title,n.subject,n.description,n.created_by author_user_id,COALESCE(u.display_name,'Utilisateur retiré') author_name,n.created_at,COALESCE(n.status,'todo') status FROM global_project_notes n LEFT JOIN users u ON u.id=n.created_by WHERE n.project_id=? AND n.notebook_id=? ORDER BY n.created_at DESC,n.id DESC").bind(projectId, taskId).all()).results;
        return reply({ notebook, notes });
      }
      if (request.method === "GET" && !taskId) {
        const rows = (await env.DB.prepare("SELECT id,name,created_by,created_at FROM global_project_notebooks WHERE project_id=? ORDER BY created_at").bind(projectId).all()).results;
        return reply({ notebooks: rows });
      }
      if (request.method === "POST" && !taskId) {
        if (project.status === "archived") return fail("Ce projet est archivé.", 409, "project_archived");
        const input = await body(request);
        const name = cleanText(input?.name, 120);
        if (!name) return fail("Le nom du bloc-notes est obligatoire.", 400, "validation_error");
        const notebookId = id("gnbook");
        await env.DB.prepare("INSERT INTO global_project_notebooks (id,project_id,name,created_by) VALUES (?,?,?,?)").bind(notebookId, projectId, name, auth.id).run();
        return reply({ id: notebookId, name }, 201);
      }
    }
    if (projectId && action === "folders") return handleGlobalProjectFolders(request, env, auth, projectId, taskId);
    if (projectId && action === "documents") return handleGlobalProjectDocuments(request, env, auth, projectId, taskId, taskAction);
    if (projectId && action === "specification") {
      const project = await globalProjectContributor(env, auth, projectId);
      if (!project) return fail("Projet introuvable ou inaccessible.", 404);
      const current = await env.DB.prepare("SELECT content_json,locked FROM global_project_specifications WHERE project_id=?").bind(projectId).first<{ content_json: unknown; locked: boolean | number }>();
      if (request.method === "GET") {
        let content = defaultSpecification(String(project.title));
        if (current?.content_json) {
          try { content = typeof current.content_json === "string" ? JSON.parse(current.content_json) : current.content_json as typeof content } catch (error) { console.error("global_specification_parse_error", error instanceof Error ? error.message : "unknown") }
        }
        return reply({ content, locked: Boolean(current?.locked) });
      }
      const isProjectAdmin = auth.globalAdmin || project.created_by === auth.id;
      if (request.method === "PATCH") {
        const input = await body(request);
        if (typeof input?.locked !== "boolean") return fail("État de verrouillage invalide.", 400, "invalid_lock_state");
        if (!isProjectAdmin) return fail("Seul l’administrateur du projet peut verrouiller ou déverrouiller le cahier des charges.", 403, "project_admin_required");
        if (input.locked && !current) return fail("Enregistrez le cahier des charges avant de le verrouiller.", 409, "specification_not_saved");
        if (current) {
          await env.DB.prepare("UPDATE global_project_specifications SET locked=?,locked_by=?,updated_by=?,updated_at=? WHERE project_id=?").bind(input.locked ? 1 : 0, input.locked ? auth.id : null, auth.id, now(), projectId).run();
        } else {
          await env.DB.prepare("INSERT INTO global_project_specifications (project_id,content_json,locked,locked_by,updated_by,updated_at) VALUES (?,?,0,NULL,?,?) ON CONFLICT(project_id) DO NOTHING").bind(projectId, JSON.stringify(defaultSpecification(String(project.title))), auth.id, now()).run();
        }
        await audit(env, auth, input.locked ? "global_project.specification_locked" : "global_project.specification_unlocked", "global_project", projectId, null);
        return reply({ locked: input.locked });
      }
      if (request.method === "PUT") {
        if (project.status === "archived") return fail("Ce projet est archivé.", 409, "project_archived");
        if (current?.locked) return fail("Le cahier des charges est verrouillé.", 409, "specification_locked");
        if (!isProjectAdmin && !await globalProjectPermission(env, auth, projectId, "modify")) return fail("Vous ne disposez pas du droit de modification sur ce projet.", 403, "permission_modify_required");
        const input = await body(request);
        if (!input?.content || typeof input.content !== "object" || Array.isArray(input.content)) return fail("Contenu du cahier des charges invalide.", 400, "invalid_specification");
        const allowed = defaultSpecification(String(project.title));
        const content: Record<string, string> = {};
        for (const key of Object.keys(allowed)) {
          const value = (input.content as Record<string, unknown>)[key];
          if (value !== undefined && typeof value !== "string") return fail("Tous les champs du cahier des charges doivent être du texte.", 400, "invalid_specification");
          if (typeof value === "string" && value.length > 12000) return fail("Un champ du cahier des charges dépasse la limite autorisée.", 400, "invalid_specification");
          content[key] = typeof value === "string" ? value : "";
        }
        content.projectName = content.projectName.trim().slice(0, 160);
        await env.DB.prepare("INSERT INTO global_project_specifications (project_id,content_json,locked,updated_by,updated_at) VALUES (?,?,0,?,?) ON CONFLICT(project_id) DO UPDATE SET content_json=excluded.content_json,updated_by=excluded.updated_by,updated_at=excluded.updated_at").bind(projectId, JSON.stringify(content), auth.id, now()).run();
        await audit(env, auth, "global_project.specification_updated", "global_project", projectId, null);
        return reply({ content, locked: false });
      }
      return fail("Méthode non autorisée.", 405);
    }
    if (request.method === "POST" && projectId && action === "participants" && !taskId) {
      const project = await env.DB.prepare("SELECT id,title,created_by,is_example,status FROM global_projects WHERE id=?").bind(projectId).first<{ id: string; title: string; created_by: string; is_example: number; status: string }>();
      if (!project || project.is_example !== 1) return fail("Projet exemple introuvable.", 404);
      if (!auth.globalAdmin && project.created_by !== auth.id) return fail("Seul le propriétaire du projet exemple peut inviter des participants.", 403, "project_admin_required");
      if (project.status === "archived") return fail("Ce projet est archivé.", 409, "project_archived");
      const input = await body(request);
      const participantIds = Array.isArray(input?.participantIds) ? [...new Set(input.participantIds.filter((value: unknown) => typeof value === "string").map((value: string) => cleanText(value, 80)).filter(Boolean))] : [];
      if (!participantIds.length || participantIds.length > 20) return fail("Sélectionnez entre 1 et 20 participants.", 400, "invalid_participants");
      const activeUsers = (await env.DB.prepare(`SELECT id,display_name FROM users WHERE status='active' AND id IN (${participantIds.map(() => "?").join(",")})`).bind(...participantIds).all<{ id: string; display_name: string }>()).results;
      if (activeUsers.length !== participantIds.length) return fail("Un ou plusieurs comptes ne sont plus actifs.", 409, "participant_unavailable");
      const invited: string[] = [];
      for (const user of activeUsers) {
        if (user.id === project.created_by) continue;
        const result = await env.DB.prepare("INSERT INTO global_project_participants (project_id,user_id,status) VALUES (?,?,'pending') ON CONFLICT(project_id,user_id) DO NOTHING").bind(projectId, user.id).run();
        if (result.meta.changes) { invited.push(user.id); await notify(env, user.id, null, "global_project_invitation", "Invitation à un projet exemple", `Vous êtes invité à tester le projet exemple « ${project.title} ».`, `/global-projects/${projectId}`) }
      }
      return reply({ projectId, invited }, 201);
    }
    if (projectId && action === "sessions") {
      const project = await globalProjectContributor(env, auth, projectId);
      if (!project) return fail("Projet introuvable ou inaccessible.", 404);
      if (request.method === "POST" && !taskId) {
        if (project.status === "archived") return fail("Ce projet est archivé.", 409, "project_archived");
        const input = await body(request);
        const title = cleanText(input?.title, 160);
        const objective = cleanText(input?.objective, 2000);
        const scheduledAt = cleanText(input?.scheduledAt, 40);
        const sessionType = input?.sessionType === "milestone" ? "milestone" : "session";
        const participantIds: string[] = Array.isArray(input?.participantIds) ? [...new Set<string>(input.participantIds.filter((value: unknown): value is string => typeof value === "string").slice(0, 500))] : [];
        for (const participantId of participantIds) {
          const participant = await env.DB.prepare("SELECT 1 ok FROM global_project_participants WHERE project_id=? AND user_id=?").bind(projectId, participantId).first();
          if (!participant) return fail("Participant invité introuvable dans ce projet.", 404, "session_participant_not_found");
        }
        if (!title || !scheduledAt) return fail("Le titre et la date sont obligatoires.", 400, "validation_error");
        const date = new Date(scheduledAt);
        if (Number.isNaN(date.getTime())) return fail("Date de séance invalide.", 400, "invalid_session_date");
        const sessionId = id("gsess");
        // Reminder timestamps represent their release time, not the session creation time.
        const reminderAt = new Date(date.getTime() - 60 * 60 * 1000).toISOString();
        await env.DB.batch([
          env.DB.prepare("INSERT INTO global_project_sessions (id,project_id,title,objective,scheduled_at,status,session_type,participant_ids,created_by) VALUES (?,?,?,?,?,?,?,?,?)").bind(sessionId, projectId, title, objective, scheduledAt, "planned", sessionType, JSON.stringify(participantIds), auth.id),
          ...participantIds.flatMap(participantId => [
            ...(participantId !== auth.id ? [env.DB.prepare("INSERT INTO notifications (id,trade_id,user_id,kind,title,message,target_path) VALUES (?,?,?,?,?,?,?)").bind(id("not"), null, participantId, "global_session_assigned", "Nouvelle séance attribuée", `${title} — ${date.toLocaleString("fr-CH")}`, `/global-projects/${projectId}`)] : []),
            ...(date.getTime() > Date.now() ? [env.DB.prepare("INSERT INTO notifications (id,user_id,kind,title,message,target_path,created_at) VALUES (?,?,?,?,?,?,?)").bind(`session-reminder:${sessionId}:${participantId}`, participantId, "global_session_reminder", "Séance prévue dans moins d’une heure", `« ${title} » commence bientôt.`, `/global-projects/${projectId}`, reminderAt)] : []),
          ]),
        ]);
        return reply({ id: sessionId, title, objective, scheduled_at: scheduledAt, status: "planned", session_type: sessionType, participant_ids: participantIds }, 201);
      }
      if (taskId && taskAction === "report" && request.method === "PATCH") {
        if (project.status === "archived") return fail("Ce projet est archivé.", 409, "project_archived");
        const session = await env.DB.prepare("SELECT id,report_status FROM global_project_sessions WHERE id=? AND project_id=?").bind(taskId, projectId).first<{ id: string; report_status: string }>();
        if (!session) return fail("Séance introuvable.", 404);
        const input = await body(request);
        const status = cleanText(input?.status, 20);
        const projectAdmin = auth.globalAdmin || project.created_by === auth.id;
        if (status === "validated") {
          if (!projectAdmin) return fail("Seul le responsable du projet peut valider le procès-verbal.", 403, "project_admin_required");
          if (session.report_status !== "submitted") return fail("Soumettez d’abord le procès-verbal à validation.", 409, "report_not_submitted");
          const validatedAt = now();
          await env.DB.prepare("UPDATE global_project_sessions SET report_status='validated',report_validated_by=?,report_validated_at=? WHERE id=? AND project_id=?").bind(auth.id, validatedAt, taskId, projectId).run();
          return reply({ id: taskId, status: "validated", validated_by: auth.id, validated_at: validatedAt });
        }
        if (status !== "draft" && status !== "submitted") return fail("État du procès-verbal invalide.", 400, "invalid_report_status");
        if (!await globalProjectPermission(env, auth, projectId, "modify")) return fail("Vous ne disposez pas du droit de modification sur ce projet.", 403, "permission_modify_required");
        if (session.report_status === "validated") return fail("Le procès-verbal validé est verrouillé.", 409, "report_locked");
        if (session.report_status === "submitted") return fail("Le procès-verbal est en attente de validation.", 409, "report_submitted");
        const inputReport = input?.report;
        if (!inputReport || typeof inputReport !== "object" || Array.isArray(inputReport)) return fail("Contenu du procès-verbal invalide.", 400, "invalid_report");
        const fields = ["objectives", "subjects", "conclusion", "decisions", "actions", "openPoints", "nextStep"] as const;
        const report: Record<string, string> = {};
        for (const field of fields) {
          const value = (inputReport as Record<string, unknown>)[field];
          if (value !== undefined && typeof value !== "string") return fail("Les champs du procès-verbal doivent être du texte.", 400, "invalid_report");
          if (typeof value === "string" && value.length > 4000) return fail("Un champ du procès-verbal dépasse 4 000 caractères.", 400, "invalid_report");
          report[field] = typeof value === "string" ? value.trim() : "";
        }
        const submittedAt = status === "submitted" ? now() : null;
        await env.DB.prepare("UPDATE global_project_sessions SET report_json=?,report_status=?,report_author_id=?,report_submitted_at=?,report_validated_by=NULL,report_validated_at=NULL WHERE id=? AND project_id=?").bind(JSON.stringify(report), status, auth.id, submittedAt, taskId, projectId).run();
        return reply({ id: taskId, report, status, author_id: auth.id, submitted_at: submittedAt });
      }
      if (taskId && taskAction === "documents" && request.method === "POST") {
        if (project.status === "archived") return fail("Ce projet est archivé.", 409, "project_archived");
        if (!await globalProjectDocumentPermission(env, auth, projectId, "import")) return fail("Vous ne disposez pas du droit d’importation.", 403, "permission_import_required");
        const session = await env.DB.prepare("SELECT id,title FROM global_project_sessions WHERE id=? AND project_id=?").bind(taskId, projectId).first<{ id: string; title: string }>();
        if (!session) return fail("Séance introuvable.", 404);
        const form = await request.formData();
        const file = form.get("file");
        if (!(file instanceof File)) return fail("Le document est obligatoire.", 400, "document_required");
        if (file.size === 0 || file.size > maxUploadBytes) return fail("Le fichier doit être compris entre 1 octet et 20 Mo.", 413, "file_size");
        const original = file.name.replace(/[\\/\0]/g, "_").slice(0, 180);
        const extension = (original.split(".").pop() || "").toLowerCase();
        if (!allowedExtensions.has(extension)) return fail("Ce format de fichier n’est pas autorisé.", 415, "file_type");
        const documentId = id("gsessdoc");
        const key = `global-projects/${projectId}/sessions/${taskId}/${documentId}`;
        await env.BUCKET.put(key, await file.arrayBuffer(), { httpMetadata: { contentType: file.type || "application/octet-stream" }, customMetadata: { originalName: original, documentId } });
        try {
          await env.DB.prepare("INSERT INTO global_project_documents (id,project_id,source_kind,source_id,source_project_id,uploaded_by,original_name,storage_key,mime_type,size_bytes) VALUES (?,?,'session',?,?,?,?,?,?,?)").bind(documentId, projectId, taskId, projectId, auth.id, original, key, file.type || "application/octet-stream", file.size).run();
        } catch (error) {
          await env.BUCKET.delete(key);
          throw error;
        }
        return reply({ id: documentId, original_name: original, download_url: `/api/v1/global-project-documents/${documentId}/download` }, 201);
      }
      if (taskId && !taskAction && request.method === "PATCH") {
        if (project.status === "archived") return fail("Ce projet est archivé.", 409, "project_archived");
        if (!await globalProjectPermission(env, auth, projectId, "modify")) return fail("Vous ne disposez pas du droit de modification sur ce projet.", 403, "permission_modify_required");
        const session = await env.DB.prepare("SELECT id,title,status,scheduled_at,participant_ids FROM global_project_sessions WHERE id=? AND project_id=?").bind(taskId, projectId).first<{ id: string; title: string; status: string; scheduled_at: string; participant_ids: string }>();
        if (!session) return fail("Séance introuvable.", 404);
        const input = await body(request);
        const status = cleanText(input?.status, 20);
        if (!["planned", "held", "cancelled"].includes(status)) return fail("Statut de séance invalide.", 400, "invalid_session_status");
        const participantIds: string[] = JSON.parse(session.participant_ids);
        const scheduledAt = new Date(session.scheduled_at);
        const currentParticipants = (await env.DB.prepare("SELECT user_id FROM global_project_participants WHERE project_id=?").bind(projectId).all<{ user_id: string }>()).results;
        const currentParticipantIds = new Set(currentParticipants.map(participant => participant.user_id));
        const statements = [env.DB.prepare("UPDATE global_project_sessions SET status=?,updated_at=? WHERE id=? AND project_id=?").bind(status, now(), taskId, projectId)];
        if (status !== session.status) {
          for (const participantId of new Set(participantIds)) {
            if (status !== "planned") statements.push(env.DB.prepare("DELETE FROM notifications WHERE id=? AND user_id=? AND read_at IS NULL").bind(`session-reminder:${taskId}:${participantId}`, participantId));
            else if (currentParticipantIds.has(participantId) && scheduledAt.getTime() > Date.now()) statements.push(env.DB.prepare("INSERT INTO notifications (id,user_id,kind,title,message,target_path,created_at) VALUES (?,?,?,?,?,?,?) ON CONFLICT(id) DO NOTHING").bind(`session-reminder:${taskId}:${participantId}`, participantId, "global_session_reminder", "Séance prévue dans moins d’une heure", `« ${session.title} » commence bientôt.`, `/global-projects/${projectId}`, new Date(scheduledAt.getTime() - 60 * 60 * 1000).toISOString()));
            if (currentParticipantIds.has(participantId) && participantId !== auth.id) statements.push(env.DB.prepare("INSERT INTO notifications (id,user_id,kind,title,message,target_path) VALUES (?,?,?,?,?,?)").bind(id("not"), participantId, "global_session_updated", "Séance modifiée", `« ${session.title} » : ${status === "cancelled" ? "annulée" : status === "held" ? "terminée" : "planifiée"}.`, `/global-projects/${projectId}`));
          }
        }
        await env.DB.batch(statements);
        return reply({ id: taskId, status });
      }
    }
    if (projectId && action === "time-entries") {
      const project = await globalProjectContributor(env, auth, projectId);
      if (!project) return fail("Projet introuvable ou inaccessible.", 404);
      if (request.method === "POST") {
        const input = await body(request);
        const subject = cleanText(input?.subject, 120);
        const startedAt = cleanText(input?.startedAt, 40);
        const endedAt = cleanText(input?.endedAt, 40);
        const sessionId = cleanText(input?.sessionId, 80) || null;
        const taskId = cleanText(input?.taskId, 80) || null;
        if (project.status === "archived") return fail("Ce projet est archivé.", 409, "project_archived");
        if (!subject || !startedAt || !endedAt) return fail("Temps de travail invalide.", 400, "invalid_time_entry");
        const startTime = new Date(startedAt).getTime();
        const endTime = new Date(endedAt).getTime();
        if (!Number.isFinite(startTime) || !Number.isFinite(endTime) || endTime <= startTime || endTime - startTime > 24 * 60 * 60 * 1000) return fail("La période doit être valide et ne pas dépasser 24 heures.", 400, "invalid_time_period");
        const minutes = Math.max(1, Math.round((endTime - startTime) / 60000));
        if (sessionId) {
          const session = await env.DB.prepare("SELECT id FROM global_project_sessions WHERE id=? AND project_id=?").bind(sessionId, projectId).first();
          if (!session) return fail("Séance introuvable.", 404);
        }
        if (taskId) {
          const task = await env.DB.prepare("SELECT id FROM global_project_tasks WHERE id=? AND project_id=?").bind(taskId, projectId).first();
          if (!task) return fail("Tâche introuvable.", 404);
        }
        const entryId = id("gtime");
        await env.DB.prepare("INSERT INTO global_project_time_entries (id,project_id,session_id,task_id,subject,person_id,minutes,started_at,ended_at) VALUES (?,?,?,?,?,?,?,?,?)").bind(entryId, projectId, sessionId, taskId, subject, auth.id, Math.round(minutes), startedAt, endedAt).run();
        return reply({ id: entryId, minutes: Math.round(minutes), subject }, 201);
      }
    }
    if (projectId && action === "overview-preferences") {
      const project = await globalProjectContributor(env, auth, projectId);
      if (!project) return fail("Projet introuvable ou inaccessible.", 404);
      if (request.method === "PUT") {
        const input = await body(request);
        if (!Array.isArray(input?.widgetOrder)) return fail("Ordre des widgets invalide.", 400, "invalid_preferences");
        const allowed = new Set(["tasks", "sessions", "chart", "documents", "notes", "milestones"]);
        const widgetOrder = (input.widgetOrder as unknown[]).filter(value => typeof value === "string" && allowed.has(value));
        await env.DB.prepare("INSERT INTO global_project_overview_preferences (project_id,user_id,widget_order) VALUES (?,?,?) ON CONFLICT(project_id,user_id) DO UPDATE SET widget_order=excluded.widget_order,updated_at=?").bind(projectId, auth.id, JSON.stringify(widgetOrder), now()).run();
        return reply({ widgetOrder });
      }
    }
    if ((request.method === "PATCH" || request.method === "POST") && projectId && action === "tasks" && taskId && taskAction === "move") {
      const project = await globalProjectContributor(env, auth, projectId);
      if (!project) return fail("Projet introuvable ou inaccessible.", 404);
      if (project.status === "archived") return fail("Ce projet est archivé.", 409, "project_archived");
      if (!await globalProjectDocumentPermission(env, auth, projectId, "move")) return fail("Vous ne disposez pas du droit de déplacement sur ce projet.", 403, "permission_move_required");
      const input = await body(request);
      const targetProjectId = cleanText(input?.targetProjectId, 80) || projectId;
      const task = await env.DB.prepare("SELECT id,subject,assignee_user_id FROM global_project_tasks WHERE id=? AND project_id=?").bind(taskId, projectId).first<{ id: string; subject: string; assignee_user_id: string | null }>();
      if (!task) return fail("Tâche introuvable.", 404);
      const targetProject = await globalProjectContributor(env, auth, targetProjectId);
      if (!targetProject) return fail("Projet de destination introuvable ou inaccessible.", 404);
      if (targetProject.status === "archived") return fail("Le projet de destination est archivé.", 409, "project_archived");
      if (!await globalProjectDocumentPermission(env, auth, targetProjectId, "move")) return fail("Vous ne disposez pas du droit de déplacement dans le projet de destination.", 403, "permission_move_required");
      if (task.assignee_user_id && targetProjectId !== projectId) {
        const assignee = await env.DB.prepare("SELECT status FROM global_project_participants WHERE project_id=? AND user_id=?").bind(targetProjectId, task.assignee_user_id).first<{ status: string }>();
        if (assignee?.status !== "accepted") return fail("Le responsable de la tâche doit avoir accepté le projet de destination.", 409, "assignee_not_in_destination");
      }
      const requestedSubjectId = cleanText(input?.targetSubjectId, 80);
      const requestedSubjectName = cleanText(input?.subject, 120);
      const target = requestedSubjectId
        ? await env.DB.prepare("SELECT id,name FROM global_project_task_subjects WHERE id=? AND project_id=?").bind(requestedSubjectId, targetProjectId).first<{ id: string; name: string }>()
        : requestedSubjectName
          ? await env.DB.prepare("SELECT id,name FROM global_project_task_subjects WHERE project_id=? AND name=? COLLATE NOCASE").bind(targetProjectId, requestedSubjectName).first<{ id: string; name: string }>()
          : null;
      if (!target) return fail("Le sujet de destination n’existe pas dans ce projet.", 404, "subject_not_found");
      if (projectId === targetProjectId && task.subject === target.name) return reply({ id: taskId, project_id: targetProjectId, subject: target.name });
      const movedAt = now();
      await env.DB.batch([
        env.DB.prepare("UPDATE global_project_tasks SET project_id=?,subject=?,updated_at=? WHERE id=? AND project_id=?").bind(targetProjectId, target.name, movedAt, taskId, projectId),
        env.DB.prepare("UPDATE global_project_task_events SET project_id=? WHERE task_id=? AND project_id=?").bind(targetProjectId, taskId, projectId),
        env.DB.prepare("UPDATE global_project_task_documents SET project_id=? WHERE task_id=? AND project_id=?").bind(targetProjectId, taskId, projectId),
        env.DB.prepare("UPDATE global_project_documents SET project_id=?,folder_id=NULL WHERE source_kind='task' AND source_id=? AND project_id=?").bind(targetProjectId, taskId, projectId),
        env.DB.prepare("UPDATE global_project_time_entries SET project_id=? WHERE task_id=? AND project_id=?").bind(targetProjectId, taskId, projectId),
        env.DB.prepare("INSERT INTO global_project_task_events (id,project_id,task_id,actor_user_id,event_type,summary,metadata_json,created_at) VALUES (?,?,?,?,'moved',?,?,?)").bind(id("gtevt"), targetProjectId, taskId, auth.id, `Tâche déplacée vers « ${targetProject.title} · ${target.name} ».`, JSON.stringify({ fromProjectId: projectId, toProjectId: targetProjectId, fromSubject: task.subject, toSubject: target.name }), movedAt),
      ]);
      return reply({ id: taskId, project_id: targetProjectId, subject: target.name });
    }
    if (request.method === "DELETE" && projectId && action === "tasks" && taskId) {
      const project = await globalProjectContributor(env, auth, projectId);
      if (!project) return fail("Projet introuvable ou inaccessible.", 404);
      if (!await globalProjectPermission(env, auth, projectId, "delete")) return fail("Vous ne disposez pas du droit de suppression sur ce projet.", 403, "permission_delete_required");
      const task = await env.DB.prepare("SELECT id FROM global_project_tasks WHERE id=? AND project_id=?").bind(taskId, projectId).first();
      if (!task) return fail("Tâche introuvable.", 404);
      const docs = (await env.DB.prepare("SELECT storage_key FROM global_project_documents WHERE source_kind='task' AND source_id=? AND project_id=?").bind(taskId, projectId).all<{ storage_key: string }>()).results;
      if (docs.length) await env.BUCKET.delete(docs.map(document => document.storage_key));
      await env.DB.prepare("DELETE FROM global_project_documents WHERE source_kind='task' AND source_id=? AND project_id=?").bind(taskId, projectId).run();
      await env.DB.prepare("DELETE FROM global_project_tasks WHERE id=? AND project_id=?").bind(taskId, projectId).run();
      return reply({ id: taskId, deleted: true });
    }
    if ((request.method === "PUT" || request.method === "PATCH") && projectId && action === "permissions" && taskId) {
      if (!auth.globalAdmin) {
        const project = await env.DB.prepare("SELECT created_by FROM global_projects WHERE id=?").bind(projectId).first<{ created_by: string }>();
        if (project?.created_by !== auth.id) return fail("Seul l’administrateur du projet peut attribuer les droits.", 403, "project_admin_required");
      }
      const participant = await env.DB.prepare("SELECT 1 ok FROM global_project_participants WHERE project_id=? AND user_id=?").bind(projectId, taskId).first();
      if (!participant) return fail("Participant introuvable dans ce projet.", 404);
      const input = await body(request);
      const canImport = input?.canImport === true;
      const canExport = input?.canExport === true;
      const canMove = input?.canMove === true;
      const canDelete = input?.canDelete === true;
      const canModify = input?.canModify === undefined ? canMove : input.canModify === true;
      await env.DB.prepare("INSERT INTO global_project_permissions (project_id,user_id,can_modify,can_delete,can_import,can_export,can_move) VALUES (?,?,?,?,?,?,?) ON CONFLICT(project_id,user_id) DO UPDATE SET can_modify=excluded.can_modify,can_delete=excluded.can_delete,can_import=excluded.can_import,can_export=excluded.can_export,can_move=excluded.can_move").bind(projectId, taskId, canModify ? 1 : 0, canDelete ? 1 : 0, canImport ? 1 : 0, canExport ? 1 : 0, canMove ? 1 : 0).run();
      await audit(env, auth, "global_project.permissions_updated", "global_project", projectId, null, { userId: taskId, canImport, canExport, canMove, canDelete });
      return reply({ projectId, userId: taskId, canImport, canExport, canMove, canDelete });
    }
    if (request.method === "POST" && projectId && action === "notes" && !taskId) return createGlobalProjectNote(request, env, auth, projectId);
    if (request.method === "PATCH" && projectId && action === "task-subjects" && taskId && taskAction === "move") {
      const sourceProject = await globalProjectContributor(env, auth, projectId);
      if (!sourceProject) return fail("Projet source introuvable ou inaccessible.", 404);
      if (sourceProject.status === "archived") return fail("Ce projet est archivé.", 409, "project_archived");
      const input = await body(request), targetProjectId = cleanText(input?.targetProjectId, 80);
      if (!targetProjectId) return fail("Le projet de destination est obligatoire.", 400, "invalid_destination");
      if (targetProjectId === projectId) return fail("Choisissez un autre projet pour déplacer ce sujet.", 400, "invalid_destination");
      const targetProject = await globalProjectContributor(env, auth, targetProjectId);
      if (!targetProject) return fail("Projet de destination introuvable ou inaccessible.", 404);
      if (targetProject.status === "archived") return fail("Le projet de destination est archivé.", 409, "project_archived");
      if (!await globalProjectDocumentPermission(env, auth, projectId, "move") || !await globalProjectDocumentPermission(env, auth, targetProjectId, "move")) return fail("Le déplacement exige le droit correspondant dans les deux projets.", 403, "permission_move_required");
      const subject = await env.DB.prepare("SELECT id,name FROM global_project_task_subjects WHERE id=? AND project_id=?").bind(taskId, projectId).first<{ id: string; name: string }>();
      if (!subject) return fail("Sujet introuvable.", 404);
      const tasks = (await env.DB.prepare("SELECT id,assignee_user_id FROM global_project_tasks WHERE project_id=? AND lower(subject)=lower(?)").bind(projectId, subject.name).all<{ id: string; assignee_user_id: string | null }>()).results;
      for (const task of tasks) {
        if (!task.assignee_user_id) continue;
        const assignee = await env.DB.prepare("SELECT status FROM global_project_participants WHERE project_id=? AND user_id=?").bind(targetProjectId, task.assignee_user_id).first<{ status: string }>();
        if (assignee?.status !== "accepted") return fail("Tous les responsables des tâches du sujet doivent avoir accepté le projet de destination.", 409, "assignee_not_in_destination");
      }
      const existing = await env.DB.prepare("SELECT id,name FROM global_project_task_subjects WHERE project_id=? AND lower(name)=lower(?)").bind(targetProjectId, subject.name).first<{ id: string; name: string }>();
      const targetName = existing?.name || subject.name, movedAt = now();
      const statements = [
        env.DB.prepare("UPDATE global_project_task_events SET project_id=? WHERE project_id=? AND task_id IN (SELECT id FROM global_project_tasks WHERE project_id=? AND lower(subject)=lower(?))").bind(targetProjectId, projectId, projectId, subject.name),
        env.DB.prepare("UPDATE global_project_task_documents SET project_id=? WHERE project_id=? AND task_id IN (SELECT id FROM global_project_tasks WHERE project_id=? AND lower(subject)=lower(?))").bind(targetProjectId, projectId, projectId, subject.name),
        env.DB.prepare("UPDATE global_project_documents SET project_id=?,folder_id=NULL WHERE project_id=? AND source_kind='task' AND source_id IN (SELECT id FROM global_project_tasks WHERE project_id=? AND lower(subject)=lower(?))").bind(targetProjectId, projectId, projectId, subject.name),
        env.DB.prepare("UPDATE global_project_time_entries SET project_id=? WHERE project_id=? AND task_id IN (SELECT id FROM global_project_tasks WHERE project_id=? AND lower(subject)=lower(?))").bind(targetProjectId, projectId, projectId, subject.name),
        env.DB.prepare("UPDATE global_project_tasks SET project_id=?,subject=?,updated_at=? WHERE project_id=? AND lower(subject)=lower(?)").bind(targetProjectId, targetName, movedAt, projectId, subject.name),
      ];
      if (existing) statements.push(env.DB.prepare("DELETE FROM global_project_task_subjects WHERE id=? AND project_id=?").bind(taskId, projectId));
      else statements.push(env.DB.prepare("UPDATE global_project_task_subjects SET project_id=? WHERE id=? AND project_id=?").bind(targetProjectId, taskId, projectId));
      for (const task of tasks) statements.push(env.DB.prepare("INSERT INTO global_project_task_events (id,project_id,task_id,actor_user_id,event_type,summary,metadata_json,created_at) VALUES (?,?,?,?,'moved',?,?,?)").bind(id("gtevt"), targetProjectId, task.id, auth.id, `Sujet « ${subject.name} » déplacé vers « ${targetProject.title} ».`, JSON.stringify({ fromProjectId: projectId, toProjectId: targetProjectId }), movedAt));
      await env.DB.batch(statements);
      return reply({ id: taskId, project_id: targetProjectId, name: targetName, movedTasks: tasks.length });
    }
    if (request.method === "DELETE" && projectId && action === "task-subjects" && taskId && !taskAction) {
      const project = await globalProjectContributor(env, auth, projectId);
      if (!project) return fail("Projet introuvable ou inaccessible.", 404);
      if (project.status === "archived") return fail("Ce projet est archivé.", 409, "project_archived");
      if (!await globalProjectPermission(env, auth, projectId, "delete")) return fail("Vous ne disposez pas du droit de suppression sur ce projet.", 403, "permission_delete_required");
      let subjectId: string;
      try { subjectId = decodeURIComponent(taskId) } catch { return fail("Identifiant de volet invalide.", 400, "invalid_subject") }
      let subject = await env.DB.prepare("SELECT id,name FROM global_project_task_subjects WHERE id=? AND project_id=?").bind(subjectId, projectId).first<{ id: string; name: string }>();
      const legacyPrefix = `legacy-${projectId}-`;
      if (!subject && subjectId.startsWith(legacyPrefix)) {
        const legacyName = subjectId.slice(legacyPrefix.length);
        const legacy = await env.DB.prepare("SELECT subject name FROM global_project_tasks WHERE project_id=? AND lower(subject)=lower(?) LIMIT 1").bind(projectId, legacyName).first<{ name: string }>();
        if (legacy) subject = { id: subjectId, name: legacy.name };
      }
      if (!subject) return fail("Sujet introuvable.", 404);
      const docs = (await env.DB.prepare("SELECT storage_key FROM global_project_documents WHERE project_id=? AND source_kind='task' AND source_id IN (SELECT id FROM global_project_tasks WHERE project_id=? AND lower(subject)=lower(?)) UNION SELECT storage_key FROM global_project_task_documents WHERE project_id=? AND task_id IN (SELECT id FROM global_project_tasks WHERE project_id=? AND lower(subject)=lower(?))").bind(projectId, projectId, subject.name, projectId, projectId, subject.name).all<{ storage_key: string }>()).results;
      if (docs.length) await env.BUCKET.delete(docs.map(document => document.storage_key));
      await env.DB.batch([
        env.DB.prepare("DELETE FROM global_project_documents WHERE project_id=? AND source_kind='task' AND source_id IN (SELECT id FROM global_project_tasks WHERE project_id=? AND lower(subject)=lower(?))").bind(projectId, projectId, subject.name),
        env.DB.prepare("DELETE FROM global_project_tasks WHERE project_id=? AND lower(subject)=lower(?)").bind(projectId, subject.name),
        env.DB.prepare("DELETE FROM global_project_task_subjects WHERE id=? AND project_id=?").bind(subjectId, projectId),
      ]);
      return reply({ id: subjectId, deleted: true });
    }
    if (request.method === "POST" && projectId && action === "task-subjects") {
      const project = await globalProjectContributor(env, auth, projectId);
      if (!project) return fail("Projet introuvable ou inaccessible.", 404);
      if (project.status === "archived") return fail("Ce projet est archivé.", 409, "project_archived");
      const input = await body(request);
      const name = cleanText(input?.name, 120);
      if (!name) return fail("Le nom du sujet est obligatoire.", 400, "invalid_subject");
      await env.DB.prepare("INSERT INTO global_project_task_subjects (id,project_id,name,created_by) VALUES (?,?,?,?) ON CONFLICT DO NOTHING").bind(id("gsubj"), projectId, name, auth.id).run();
      const subject = await env.DB.prepare("SELECT id,name FROM global_project_task_subjects WHERE project_id=? AND lower(name)=lower(?)").bind(projectId, name).first<Record<string, unknown>>();
      if (!subject) return fail("Impossible d’enregistrer ce sujet.", 500);
      return reply(subject, 201);
    }
    if (request.method === "POST" && !projectId) {
      if (!auth.globalAdmin) return fail("Accès réservé à l’Admin Eurêka.", 403, "forbidden");
      const input = await body(request);
      const projectNumber = cleanText(input?.projectNumber, 80);
      const title = cleanText(input?.title, 160);
      const summary = cleanText(input?.summary, 3000);
      if (!projectNumber || !title || !summary || !Array.isArray(input?.participantIds)) return fail("N° de projet, nom, résumé et participants obligatoires.", 400, "validation_error");
      const existingNumber = await env.DB.prepare("SELECT id FROM global_projects WHERE project_number=? COLLATE NOCASE").bind(projectNumber).first();
      if (existingNumber) return fail("Ce numéro de projet est déjà utilisé.", 409, "project_number_duplicate");
      const participantIds = [...new Set((input.participantIds as unknown[]).map(value => typeof value === "string" ? cleanText(value, 80) : "").filter(value => value && value !== auth.id))];
      if (!participantIds.length || participantIds.length > 50) return fail("Sélectionnez entre 1 et 50 autres participants.", 400, "invalid_participants");
      const activeUsers = (await env.DB.prepare(`SELECT id,display_name FROM users WHERE status='active' AND id IN (${participantIds.map(() => "?").join(",")})`).bind(...participantIds).all<{ id: string; display_name: string }>()).results;
      if (activeUsers.length !== participantIds.length) return fail("Un ou plusieurs participants ne sont plus actifs.", 409, "participant_unavailable");
      const projectIdNew = id("gprj");
      const statements = [
        env.DB.prepare("INSERT INTO global_projects (id,project_number,title,summary,status,created_by) VALUES (?,?,?,?,'pending',?)").bind(projectIdNew, projectNumber, title, summary, auth.id),
        env.DB.prepare("INSERT INTO global_project_participants (project_id,user_id,status,accepted_at) VALUES (?,?,'accepted',?)").bind(projectIdNew, auth.id, now()),
        ...activeUsers.flatMap(participant => [
          env.DB.prepare("INSERT INTO global_project_participants (project_id,user_id,status) VALUES (?,?,'pending')").bind(projectIdNew, participant.id),
          env.DB.prepare("INSERT INTO notifications (id,trade_id,user_id,kind,title,message,target_path) VALUES (?,NULL,?,?,?,?,?)").bind(id("not"), participant.id, "global_project_invitation", "Invitation à un projet", `${auth.name} vous invite à prendre part au projet « ${title} ».`, `/global-projects/${projectIdNew}`),
        ]),
      ];
      await env.DB.batch(statements);
      await audit(env, auth, "global_project.created", "global_project", projectIdNew, null, { participantCount: participantIds.length });
      return reply({ id: projectIdNew, title, status: "pending" }, 201);
    }
    if (request.method === "POST" && projectId && (action === "milestones" || (action === "tasks" && !taskId))) {
      const project = await globalProjectContributor(env, auth, projectId);
      if (!project) return fail("Projet introuvable ou inaccessible.", 404);
      if (project.status === "archived") return fail("Ce projet est archivé.", 409, "project_archived");
      const input = await body(request);
      const title = cleanText(input?.title, 160);
      const dueAt = validGlobalProjectDate(input?.dueAt);
      if (!title) return fail("Le titre est obligatoire.", 400, "validation_error");
      if (dueAt === undefined) return fail("L’échéance doit être une date valide.", 400, "invalid_due_date");
      if (action === "milestones") {
        const count = await env.DB.prepare("SELECT COUNT(*) count FROM global_project_milestones WHERE project_id=?").bind(projectId).first<{ count: number }>();
        const milestoneId = id("gmil");
        await env.DB.prepare("INSERT INTO global_project_milestones (id,project_id,title,due_at,position,created_by) VALUES (?,?,?,?,?,?)").bind(milestoneId, projectId, title, dueAt, Number(count?.count || 0), auth.id).run();
        return reply({ id: milestoneId, title, due_at: dueAt, status: "planned" }, 201);
      }
      if (typeof input?.subject !== "string" || !cleanText(input.subject, 120)) return fail("Le sujet de la tâche est obligatoire.", 400, "invalid_subject");
      if (input?.description !== undefined && typeof input.description !== "string") return fail("La description doit être un texte.", 400, "invalid_description");
      if (input?.assigneeUserId !== undefined && input.assigneeUserId !== null && typeof input.assigneeUserId !== "string") return fail("Le responsable sélectionné est invalide.", 400, "invalid_assignee");
      const subject = cleanText(input.subject, 120);
      const description = cleanText(input?.description, 2000);
      const assigneeUserId = cleanText(input?.assigneeUserId, 80);
      const priority = cleanText(input?.priority, 20) || "normal";
      if (!["low", "normal", "high", "urgent"].includes(priority)) return fail("Priorité de tâche invalide.", 400, "invalid_task_priority");
      let assigneeName = "";
      if (assigneeUserId) {
        const assignee = await env.DB.prepare("SELECT gpp.status,u.display_name FROM global_project_participants gpp JOIN users u ON u.id=gpp.user_id WHERE gpp.project_id=? AND gpp.user_id=?").bind(projectId, assigneeUserId).first<{ status: string; display_name: string }>();
        if (assignee?.status !== "accepted") return fail("Le responsable doit avoir confirmé sa participation au projet.", 400, "invalid_assignee");
        assigneeName = assignee.display_name;
      }
      const newTaskId = id("gtask");
      await env.DB.prepare("INSERT INTO global_project_task_subjects (id,project_id,name,created_by) VALUES (?,?,?,?) ON CONFLICT DO NOTHING").bind(id("gsubj"), projectId, subject, auth.id).run();
      await env.DB.batch([
        env.DB.prepare("INSERT INTO global_project_tasks (id,project_id,title,subject,description,due_at,assignee_user_id,priority,created_by) VALUES (?,?,?,?,?,?,?,?,?)").bind(newTaskId, projectId, title, subject, description, dueAt, assigneeUserId || null, priority, auth.id),
        env.DB.prepare("INSERT INTO global_project_task_events (id,project_id,task_id,actor_user_id,event_type,summary,metadata_json) VALUES (?,?,?,?,'created',?,?)").bind(id("gtevt"), projectId, newTaskId, auth.id, `Tâche créée : ${title} · Priorité ${priority} · ${assigneeName ? `attribuée à ${assigneeName}` : "libre à prendre"}`, JSON.stringify({ subject, priority, assigneeUserId: assigneeUserId || null })),
        ...(assigneeUserId ? [env.DB.prepare("INSERT INTO notifications (id,user_id,kind,title,message,target_path) VALUES (?,?,?,?,?,?)").bind(id("not"), assigneeUserId, "global_task_assigned", "Nouvelle tâche attribuée", title, `/global-projects/${projectId}`)] : []),
      ]);
      return reply({ id: newTaskId, title, subject, description, due_at: dueAt, assignee_user_id: assigneeUserId || null, status: "todo", priority }, 201);
    }
    if (request.method === "POST" && projectId && action === "tasks" && taskId && taskAction === "claim") {
      const project = await globalProjectContributor(env, auth, projectId);
      if (!project) return fail("Projet introuvable ou inaccessible.", 404);
      if (project.status === "archived") return fail("Ce projet est archivé.", 409, "project_archived");
      const task = await env.DB.prepare("SELECT id,title,assignee_user_id FROM global_project_tasks WHERE id=? AND project_id=?").bind(taskId, projectId).first<Record<string, unknown>>();
      if (!task) return fail("Tâche introuvable.", 404);
      if (task.assignee_user_id) return fail("Cette tâche a déjà été attribuée.", 409, "task_already_assigned");
      const result = await env.DB.prepare("UPDATE global_project_tasks SET assignee_user_id=?,updated_at=? WHERE id=? AND project_id=? AND assignee_user_id IS NULL").bind(auth.id, now(), taskId, projectId).run();
      if (!result.meta.changes) return fail("Cette tâche vient d’être prise par une autre personne.", 409, "task_already_assigned");
      await recordGlobalTaskEvent(env, auth, projectId, taskId, "claimed", `${auth.name} a pris cette tâche.`);
      await notifyTaskParties(env, auth, projectId, taskId, "Tâche prise en charge", `${auth.name} a pris cette tâche.`);
      return reply({ id: taskId, assignee_user_id: auth.id });
    }
    if (request.method === "POST" && projectId && action === "tasks" && taskId && taskAction === "activity") {
      const project = await globalProjectContributor(env, auth, projectId);
      if (!project) return fail("Projet introuvable ou inaccessible.", 404);
      if (project.status === "archived") return fail("Ce projet est archivé.", 409, "project_archived");
      const task = await env.DB.prepare("SELECT id FROM global_project_tasks WHERE id=? AND project_id=?").bind(taskId, projectId).first();
      if (!task) return fail("Tâche introuvable.", 404);
      const input = await body(request);
      const comment = cleanText(input?.comment, 4000);
      if (!comment) return fail("Le commentaire ne peut pas être vide.", 400, "empty_comment");
      await recordGlobalTaskEvent(env, auth, projectId, taskId, "comment", comment);
      await notifyTaskParties(env, auth, projectId, taskId, "Nouveau commentaire sur une tâche", `${auth.name} a ajouté un commentaire.`);
      return reply({ id: taskId, created: true }, 201);
    }
    if (request.method === "POST" && projectId && action === "tasks" && taskId && taskAction === "documents") {
      const project = await globalProjectContributor(env, auth, projectId);
      if (!project) return fail("Projet introuvable ou inaccessible.", 404);
      if (!await globalProjectDocumentPermission(env, auth, projectId, "import")) return fail("Vous ne disposez pas du droit d’importation.", 403, "permission_import_required");
      if (project.status === "archived") return fail("Ce projet est archivé.", 409, "project_archived");
      const task = await env.DB.prepare("SELECT id,title FROM global_project_tasks WHERE id=? AND project_id=?").bind(taskId, projectId).first<Record<string, unknown>>();
      if (!task) return fail("Tâche introuvable.", 404);
      const form = await request.formData();
      const file = form.get("file");
      if (!(file instanceof File)) return fail("Le document est obligatoire.", 400, "document_required");
      if (file.size === 0 || file.size > maxUploadBytes) return fail("Le fichier doit être compris entre 1 octet et 20 Mo.", 413, "file_size");
      const original = file.name.replace(/[\\/\0]/g, "_").slice(0, 180);
      const extension = (original.split(".").pop() || "").toLowerCase();
      if (!allowedExtensions.has(extension)) return fail("Ce format de fichier n’est pas autorisé.", 415, "file_type");
      const documentId = id("gtaskdoc");
      const key = `global-projects/${projectId}/tasks/${taskId}/${documentId}`;
      await env.BUCKET.put(key, await file.arrayBuffer(), { httpMetadata: { contentType: file.type || "application/octet-stream" }, customMetadata: { originalName: original, documentId } });
      try {
        await env.DB.batch([
          env.DB.prepare("INSERT INTO global_project_documents (id,project_id,source_kind,source_id,source_project_id,uploaded_by,original_name,storage_key,mime_type,size_bytes) VALUES (?,?,'task',?,?,?,?,?,?,?)").bind(documentId, projectId, taskId, projectId, auth.id, original, key, file.type || "application/octet-stream", file.size),
          env.DB.prepare("INSERT INTO global_project_task_events (id,project_id,task_id,actor_user_id,event_type,summary,metadata_json) VALUES (?,?,?,?,'document',?,?)").bind(id("gtevt"), projectId, taskId, auth.id, `Document ajouté : ${original}`, JSON.stringify({ documentId })),
        ]);
      } catch (error) {
        await env.BUCKET.delete(key);
        throw error;
      }
      await notifyTaskParties(env, auth, projectId, taskId, "Nouveau document sur une tâche", `${auth.name} a ajouté un document.`);
      return reply({ id: documentId, original_name: original, download_url: `/api/v1/global-project-documents/${documentId}/download` }, 201);
    }
    if (request.method === "PATCH" && projectId && action === "tasks" && taskId) {
      const project = await globalProjectContributor(env, auth, projectId);
      if (!project) return fail("Projet introuvable ou inaccessible.", 404);
      if (project.status === "archived") return fail("Ce projet est archivé.", 409, "project_archived");
      const task = await env.DB.prepare("SELECT id,title,status,priority,created_by,assignee_user_id FROM global_project_tasks WHERE id=? AND project_id=?").bind(taskId, projectId).first<{ id: string; title: string; status: string; priority: string; created_by: string; assignee_user_id: string | null }>();
      if (!task) return fail("Tâche introuvable.", 404);
      const granted = await globalProjectPermission(env, auth, projectId, "modify");
      if (!granted && task.created_by !== auth.id && task.assignee_user_id !== auth.id) return fail("Vous ne disposez pas du droit de modification sur ce projet.", 403, "permission_modify_required");
      const input = await body(request);
      if (!input || (!Object.hasOwn(input, "status") && !Object.hasOwn(input, "priority"))) return fail("Aucune modification de tâche reçue.", 400, "empty_task_update");
      const statements = [];
      if (Object.hasOwn(input, "status")) {
        const status = cleanText(input.status, 20);
        if (!["todo", "in_progress", "done"].includes(status)) return fail("Statut de tâche invalide.", 400, "invalid_task_status");
        if (status !== task.status) {
          statements.push(env.DB.prepare("UPDATE global_project_tasks SET status=?,updated_at=? WHERE id=?").bind(status, now(), taskId));
          statements.push(env.DB.prepare("INSERT INTO global_project_task_events (id,project_id,task_id,actor_user_id,event_type,summary) VALUES (?,?,?,?,'status',?)").bind(id("gtevt"), projectId, taskId, auth.id, `Statut modifié : ${task.status} → ${status}`));
        }
      }
      if (Object.hasOwn(input, "priority")) {
        const priority = cleanText(input.priority, 20);
        if (!["low", "normal", "high", "urgent"].includes(priority)) return fail("Priorité de tâche invalide.", 400, "invalid_task_priority");
        if (priority !== task.priority) {
          statements.push(env.DB.prepare("UPDATE global_project_tasks SET priority=?,updated_at=? WHERE id=?").bind(priority, now(), taskId));
          statements.push(env.DB.prepare("INSERT INTO global_project_task_events (id,project_id,task_id,actor_user_id,event_type,summary) VALUES (?,?,?,?,'priority',?)").bind(id("gtevt"), projectId, taskId, auth.id, `Priorité modifiée : ${task.priority} → ${priority}`));
        }
      }
      if (statements.length) await env.DB.batch(statements);
      if (statements.length) await notifyTaskParties(env, auth, projectId, taskId, "Tâche modifiée", `${auth.name} a modifié la tâche.`);
      return reply({ id: taskId, status: Object.hasOwn(input, "status") ? cleanText(input.status, 20) : task.status, priority: Object.hasOwn(input, "priority") ? cleanText(input.priority, 20) : task.priority });
    }
    if (request.method === "POST" && projectId && action === "accept") {
      const project = await env.DB.prepare("SELECT * FROM global_projects WHERE id=?").bind(projectId).first<Record<string, unknown>>();
      if (!project) return fail("Projet introuvable.", 404);
      const participant = await env.DB.prepare("SELECT status FROM global_project_participants WHERE project_id=? AND user_id=?").bind(projectId, auth.id).first<{ status: string }>();
      if (!participant) return fail("Vous ne participez pas à ce projet.", 403, "forbidden");
      if (project.status === "archived") return fail("Ce projet est archivé.", 409, "project_archived");
      if (participant.status === "accepted") return reply({ id: projectId, status: project.status, accepted: true });
      const results = await env.DB.batch([
        env.DB.prepare("UPDATE global_project_participants SET status='accepted',accepted_at=? WHERE project_id=? AND user_id=? AND status='pending'").bind(now(), projectId, auth.id),
        env.DB.prepare("UPDATE global_projects SET status='active',updated_at=? WHERE id=? AND status='pending' AND NOT EXISTS (SELECT 1 FROM global_project_participants WHERE project_id=? AND status='pending')").bind(now(), projectId, projectId),
      ]);
      if (!results[0].meta.changes) {
        const current = await env.DB.prepare("SELECT status FROM global_project_participants WHERE project_id=? AND user_id=?").bind(projectId, auth.id).first<{ status: string }>();
        if (current?.status === "accepted") return reply({ id: projectId, status: project.status, accepted: true });
        return fail("L’invitation a déjà été traitée.", 409, "invitation_already_processed");
      }
      if (results[1].meta.changes) {
        const participants = (await env.DB.prepare("SELECT user_id FROM global_project_participants WHERE project_id=?").bind(projectId).all<{ user_id: string }>()).results;
        for (const row of participants) await notify(env, row.user_id, null, "global_project_ready", "Projet confirmé", `Tous les participants ont rejoint le projet « ${project.title} ».`, `/global-projects/${projectId}`);
        await audit(env, auth, "global_project.activated", "global_project", projectId, null);
      } else {
        await audit(env, auth, "global_project.participant_accepted", "global_project", projectId, null);
      }
      const updated = await env.DB.prepare("SELECT status FROM global_projects WHERE id=?").bind(projectId).first<{ status: string }>();
      return reply({ id: projectId, status: updated?.status || "pending", accepted: true });
    }
    return fail("Méthode non autorisée.", 405);
  }

  async function handleInvoices(request: Request, env: V1Env, auth: Auth, invoiceId: string) {
    if (request.method !== "PATCH") return fail("Méthode non autorisée.", 405); const invoice = await env.DB.prepare("SELECT * FROM invoices WHERE id=?").bind(invoiceId).first<Record<string, unknown>>(); if (!invoice) return fail("Facture introuvable.", 404); if (!(await requireTradeRole(env, auth, String(invoice.trade_id), ["admin_metier"]))) return fail("Accès refusé.", 403); const input = await body(request); const status = cleanText(input?.status, 40); if (!invoiceTransitionAllowed(String(invoice.status), status)) return fail("Transition de facturation invalide.", 409, "invalid_transition"); await env.DB.batch([env.DB.prepare("UPDATE invoices SET status=?,issue_date=COALESCE(issue_date,CASE WHEN ?='invoice_sent' THEN ? END),confirmed_by=?,updated_at=? WHERE id=?").bind(status, status, now().slice(0, 10), auth.id, now(), invoiceId), env.DB.prepare("INSERT INTO invoice_events (id,invoice_id,actor_user_id,old_status,new_status,note) VALUES (?,?,?,?,?,?)").bind(id("ine"), invoiceId, auth.id, invoice.status, status, cleanText(input?.note, 1000) || null)]); await audit(env, auth, "invoice.status_changed", "invoice", invoiceId, String(invoice.trade_id), { from: invoice.status, to: status }); return reply({ id: invoiceId, status });
  }

  async function handleAccountRequest(request: Request, env: V1Env, auth: Auth) { if (request.method !== "POST") return fail("Méthode non autorisée.", 405); const input = await body(request); const kind = cleanText(input?.kind, 40); if (!["data_export", "account_deactivation", "account_deletion"].includes(kind)) return fail("Type de demande invalide.", 400); const open = await env.DB.prepare("SELECT id FROM account_requests WHERE user_id=? AND kind=? AND status IN ('pending','processing')").bind(auth.id, kind).first(); if (open) return fail("Une demande identique est déjà en cours.", 409); const requestId = id("accreq"); await env.DB.prepare("INSERT INTO account_requests (id,user_id,kind) VALUES (?,?,?)").bind(requestId, auth.id, kind).run(); return reply({ id: requestId, status: "pending", message: "La demande sera traitée administrativement; les données soumises à une obligation de conservation ne seront pas supprimées immédiatement." }, 201); }

  async function handleProfile(request: Request, env: V1Env, auth: Auth) {
    if (request.method !== "PATCH") return fail("Méthode non autorisée.", 405); const input = await body(request); const displayName = cleanText(input?.name, 120);
    if (!displayName) return fail("Le nom est obligatoire.", 400); await env.DB.prepare("UPDATE users SET display_name=?,updated_at=? WHERE id=?").bind(displayName, now(), auth.id).run();
    return reply({ ok: true, name: displayName });
  }

  async function handleAdminAssignment(request: Request, env: V1Env, auth: Auth, userId: string) {
    if (request.method !== "POST") return fail("Méthode non autorisée.", 405);
    if (!auth.globalAdmin) return fail("Accès réservé à l’Admin Eurêka.", 403, "forbidden");
    if (userId === auth.id) return fail("Votre compte est déjà Admin global.", 409, "admin_role_exists");
    const input = await body(request); const tradeId = cleanText(input?.tradeId, 80);
    if (!tradeId) return fail("Le métier est obligatoire.", 400, "validation_error");
    const target = await env.DB.prepare("SELECT id,display_name,eureka_email FROM users WHERE id=? AND status='active'").bind(userId).first<Record<string, unknown>>();
    if (!target) return fail("Utilisateur introuvable ou inactif.", 404, "user_not_found");
    if (!await env.DB.prepare("SELECT id FROM trades WHERE id=? AND status='active'").bind(tradeId).first()) return fail("Métier introuvable.", 404, "trade_not_found");
    const existing = await env.DB.prepare("SELECT trade_id FROM trade_memberships WHERE user_id=? AND role IN ('admin_metier','specialiste_metier') AND status='active'").bind(userId).first<Record<string, unknown>>();
    if (existing) return fail(String(existing.trade_id) === tradeId ? "Ce compte administre déjà ce métier." : "Ce compte est déjà Admin métier d’un autre métier.", 409, "admin_role_exists");
    const eurekaEmail = await ensureEurekaEmail(env, userId, String(target.display_name), target.eureka_email);
    await env.DB.batch([
      env.DB.prepare("INSERT INTO trade_memberships (id,trade_id,user_id,role,status,project_class,credits) VALUES (?,?,?,'admin_metier','active',NULL,0)").bind(id("mem"), tradeId, userId),
      env.DB.prepare("UPDATE membership_requests SET status='withdrawn',decision_reason='Compte nommé Admin métier',decided_by=?,decided_at=?,updated_at=? WHERE user_id=? AND status IN ('pending','needs_information')").bind(auth.id, now(), now(), userId),
      env.DB.prepare("INSERT INTO notifications (id,trade_id,user_id,kind,title,message,target_path) VALUES (?,?,?,?,?,?,?)").bind(id("not"), tradeId, userId, "admin_account_assigned", "Compte Admin métier", "Votre compte est désormais Admin métier.", "/")
    ]);
    await audit(env, auth, "admin.assigned", "user", userId, tradeId, { eurekaEmail });
    return reply({ id: userId, tradeId, role: "admin_metier", eurekaEmail });
  }

  async function handleMemberAccounts(request: Request, env: V1Env, auth: Auth) {
    if (request.method !== "POST") return fail("Méthode non autorisée.", 405);
    const admin = (await memberships(env, auth.id)).find(item => item.role === "admin_metier");
    if (!admin) return fail("Accès réservé à l’Admin métier.", 403, "forbidden");
    const input = await body(request); const displayName = cleanText(input?.name, 120); const role = cleanText(input?.role, 30); const password = typeof input?.password === "string" ? input.password : "";
    if (!displayName || !["freelance", "mandataire"].includes(role) || !validPassword(password)) return fail("Nom, rôle et mot de passe valide sont obligatoires.", 400, "validation_error");
    const userId = id("usr"), privateEmail = `activation.${userId}@eureka.test`, eurekaEmail = await generateEurekaEmail(env, displayName), salt = randomToken(18), hash = await passwordHash(password, salt), membershipId = id("mem");
    await env.DB.batch([
      env.DB.prepare("INSERT INTO users (id,auth_subject,email,eureka_email,display_name,email_verified,last_login_at) VALUES (?,?,?,?,?,1,NULL)").bind(userId, `eureka:${userId}`, privateEmail, eurekaEmail, displayName),
      env.DB.prepare("INSERT INTO profiles (user_id) VALUES (?)").bind(userId),
      env.DB.prepare("INSERT INTO account_credentials (user_id,password_hash,password_salt,password_iterations) VALUES (?,?,?,?)").bind(userId, hash, salt, passwordIterations),
      env.DB.prepare("INSERT INTO trade_memberships (id,trade_id,user_id,role,status,project_class,credits) VALUES (?,?,?,?, 'active',?,0)").bind(membershipId, admin.trade_id, userId, role, role === "freelance" ? "D" : null)
    ]);
    await audit(env, auth, "test_account.created", "user", userId, admin.trade_id, { role, eurekaEmail });
    return reply({ id: userId, membershipId, tradeId: admin.trade_id, role, eurekaEmail }, 201);
  }

  async function handlePasswordChange(request: Request, env: V1Env, auth: Auth) {
    if (request.method !== "POST") return fail("Méthode non autorisée.", 405); const input = await body(request); const current = typeof input?.currentPassword === "string" ? input.currentPassword : ""; const next = typeof input?.newPassword === "string" ? input.newPassword : "";
    if (!validPassword(next)) return fail("Le nouveau mot de passe doit contenir au moins 10 caractères et un chiffre.", 400);
    const credential = await env.DB.prepare("SELECT password_hash,password_salt,password_iterations FROM account_credentials WHERE user_id=?").bind(auth.id).first<Record<string, unknown>>();
    if (!credential || await passwordHash(current, String(credential.password_salt), Number(credential.password_iterations)) !== credential.password_hash) return fail("Le mot de passe actuel est incorrect.", 401);
    const salt = randomToken(18), hash = await passwordHash(next, salt); const token = cookieValue(request, "eureka_session"); const tokenHash = token ? await digest(token) : "";
    await env.DB.batch([env.DB.prepare("UPDATE account_credentials SET password_hash=?,password_salt=?,password_iterations=?,password_updated_at=? WHERE user_id=?").bind(hash, salt, passwordIterations, now(), auth.id), env.DB.prepare("UPDATE auth_sessions SET revoked_at=? WHERE user_id=? AND token_hash!=? AND revoked_at IS NULL").bind(now(), auth.id, tokenHash)]);
    await logSecurity(env, auth.id, "password.changed", "success", request); return reply({ ok: true });
  }

  async function handleUserStatus(request: Request, env: V1Env, auth: Auth, userId: string) {
    if (request.method !== "PATCH") return fail("Méthode non autorisée.", 405); if (!auth.globalAdmin) return fail("Accès réservé à l’Admin Eurêka.", 403);
    if (userId === auth.id) return fail("Vous ne pouvez pas suspendre votre propre compte.", 409);
    const input = await body(request); const status = cleanText(input?.status, 30); if (!["active", "suspended"].includes(status)) return fail("Statut invalide.", 400);
    const target = await env.DB.prepare("SELECT id FROM users WHERE id=?").bind(userId).first(); if (!target) return fail("Utilisateur introuvable.", 404);
    await env.DB.batch([env.DB.prepare("UPDATE users SET status=?,disabled_at=CASE WHEN ?='suspended' THEN ? ELSE NULL END,updated_at=? WHERE id=?").bind(status, status, now(), now(), userId), env.DB.prepare("UPDATE auth_sessions SET revoked_at=CASE WHEN ?='suspended' THEN ? ELSE revoked_at END WHERE user_id=? AND revoked_at IS NULL").bind(status, now(), userId)]);
    await audit(env, auth, `user.${status}`, "user", userId, null); return reply({ id: userId, status });
  }

  async function handleUserDelete(request: Request, env: V1Env, auth: Auth, userId: string) {
    if (request.method !== "DELETE") return fail("Méthode non autorisée.", 405);
    if (!auth.globalAdmin) return fail("Accès réservé à l’Admin Eurêka.", 403, "forbidden");
    const target = await env.DB.prepare("SELECT id,email,display_name FROM users WHERE id=?").bind(userId).first<Record<string, unknown>>();
    if (!target) return fail("Utilisateur introuvable.", 404, "user_not_found");
    if (userId === auth.id) return fail("Vous ne pouvez pas supprimer votre propre compte administrateur.", 409, "self_delete_forbidden");
    const isGlobalAdmin = await env.DB.prepare("SELECT 1 ok FROM global_roles WHERE user_id=? AND role='admin_eureka'").bind(userId).first();
    if (isGlobalAdmin) { const admins = await env.DB.prepare("SELECT COUNT(*) count FROM global_roles gr JOIN users u ON u.id=gr.user_id WHERE gr.role='admin_eureka' AND u.status='active'").first<{ count: number }>(); if (Number(admins?.count || 0) <= 1) return fail("Suppression impossible : Eurêka doit conserver au moins un Admin global actif.", 409, "last_global_admin"); }
    const dependencies: { label: string; sql: string }[] = [
      { label: "adhésions métier", sql: "SELECT COUNT(*) count FROM trade_memberships WHERE user_id=?" },
      { label: "devis créés", sql: "SELECT COUNT(*) count FROM quotes WHERE created_by=?" },
      { label: "documents", sql: "SELECT COUNT(*) count FROM documents WHERE owner_user_id=? AND (membership_request_id IS NULL OR membership_request_id NOT IN (SELECT id FROM membership_requests WHERE user_id=?))" },
      { label: "validations", sql: "SELECT COUNT(*) count FROM validations WHERE requested_by=? OR decided_by=?" },
      { label: "évaluations", sql: "SELECT COUNT(*) count FROM ratings WHERE rater_user_id=? OR rated_user_id=?" },
      { label: "mouvements de crédits", sql: "SELECT COUNT(*) count FROM credit_movements WHERE actor_user_id=?" },
      { label: "événements de projet", sql: "SELECT COUNT(*) count FROM project_events WHERE actor_user_id=?" },
      { label: "actions administratives", sql: "SELECT COUNT(*) count FROM admin_audit_log WHERE actor_user_id=?" },
      { label: "séances créées", sql: "SELECT COUNT(*) count FROM followup_sessions WHERE created_by=?" },
      { label: "dossiers partagés", sql: "SELECT COUNT(*) count FROM share_folders WHERE created_by=?" },
      { label: "paramètres métier", sql: "SELECT COUNT(*) count FROM trade_settings WHERE created_by=? OR validated_by=?" },
      { label: "invitations envoyées", sql: "SELECT COUNT(*) count FROM admin_invitations WHERE invited_by=?" },
      { label: "factures confirmées", sql: "SELECT COUNT(*) count FROM invoices WHERE confirmed_by=?" },
      { label: "historique de facturation", sql: "SELECT COUNT(*) count FROM invoice_events WHERE actor_user_id=?" },
      { label: "documents juridiques", sql: "SELECT COUNT(*) count FROM legal_documents WHERE updated_by=?" },
      { label: "demandes de compte traitées", sql: "SELECT COUNT(*) count FROM account_requests WHERE processed_by=?" }
    ];
    const blockers: { label: string; count: number }[] = [];
    for (const dependency of dependencies) { const placeholders = (dependency.sql.match(/\?/g) || []).length; const row = await env.DB.prepare(dependency.sql).bind(...Array(placeholders).fill(userId)).first<{ count: number }>(); const count = Number(row?.count || 0); if (count) blockers.push({ label: dependency.label, count }); }
    if (blockers.length) return reply({ error: `Impossible de supprimer cet utilisateur : ${blockers.map(item => `${item.count} ${item.label}`).join(", ")}.`, code: "user_has_dependencies", dependencies: blockers }, 409);
    try {
      const pendingDocumentKeys = (await env.DB.prepare("SELECT storage_key FROM documents WHERE membership_request_id IN (SELECT id FROM membership_requests WHERE user_id=?)").bind(userId).all<{ storage_key: string }>()).results;
      for (const document of pendingDocumentKeys) await env.BUCKET.delete(document.storage_key);
      await env.DB.batch([
        env.DB.prepare("UPDATE security_log SET user_id=NULL WHERE user_id=?").bind(userId),
        env.DB.prepare("DELETE FROM notifications WHERE user_id=?").bind(userId),
        env.DB.prepare("DELETE FROM account_requests WHERE user_id=?").bind(userId),
        env.DB.prepare("DELETE FROM password_reset_tokens WHERE user_id=?").bind(userId),
        env.DB.prepare("DELETE FROM auth_sessions WHERE user_id=?").bind(userId),
        env.DB.prepare("DELETE FROM account_credentials WHERE user_id=?").bind(userId),
        env.DB.prepare("DELETE FROM profiles WHERE user_id=?").bind(userId),
        env.DB.prepare("DELETE FROM global_roles WHERE user_id=?").bind(userId),
        env.DB.prepare("DELETE FROM documents WHERE membership_request_id IN (SELECT id FROM membership_requests WHERE user_id=?)").bind(userId),
        env.DB.prepare("DELETE FROM membership_requests WHERE user_id=?").bind(userId),
        env.DB.prepare("UPDATE admin_invitations SET status='revoked',updated_at=? WHERE email=? COLLATE NOCASE AND status IN ('awaiting_email','pending')").bind(now(), target.email),
        env.DB.prepare("DELETE FROM users WHERE id=?").bind(userId)
      ]);
    } catch { return fail("Impossible de supprimer cet utilisateur car des données importantes doivent être conservées.", 409, "user_has_dependencies"); }
    await audit(env, auth, "user.deleted", "user", userId, null, { email: target.email, name: target.display_name });
    return reply({ id: userId, deleted: true, message: "Utilisateur supprimé avec succès." });
  }

  export async function handleV1Api(request: Request, env: V1Env): Promise<Response> {
    try {
      const url = new URL(request.url); const parts = url.pathname.split("/").filter(Boolean).slice(2);
      if (parts[0] === "legal" && request.method === "GET") return reply({ documents: (await env.DB.prepare("SELECT kind,title,content,status,updated_at FROM legal_documents ORDER BY title").all()).results });
      if (parts[0] === "public" && parts[1] === "trades" && request.method === "GET") return reply({ trades: (await env.DB.prepare("SELECT id,name FROM trades WHERE status='active' ORDER BY name").all()).results });
      if (parts[0] === "auth" && parts[1]) return handleAuth(request, env, parts[1]);
      const authResult = await authenticate(request, env); if (authResult instanceof Response) return authResult; const auth = authResult;
      if (env.EUREKA_LOCAL_READ_ONLY !== "true") {
        const currentTime = now();
        await env.DB.prepare("UPDATE trade_memberships SET status='active',suspended_until=NULL,updated_at=? WHERE user_id=? AND status='suspended' AND suspended_until IS NOT NULL AND suspended_until<=?").bind(currentTime, auth.id, currentTime).run();
      }
      if (!sameOrigin(request) && ["POST", "PATCH", "PUT", "DELETE"].includes(request.method)) return fail("Origine de la requête refusée.", 403, "csrf_rejected");
      if (parts[0] === "session" && request.method === "GET" && parts[1] === "summary") return reply(await sessionSummary(env, auth));
      if (parts[0] === "session" && request.method === "GET" && (parts[1] === "details" || !parts[1])) return reply(await sessionState(env, auth));
      if (parts[0] === "site-settings" && parts[1] === "typography") return handleGlobalTypography(request, env, auth);
      if (parts[0] === "finance" && parts[1] === "commission-settings") return handleCommissionSettings(request, env, auth);
      if (parts[0] === "example-project") return handleExampleProject(request, env, auth);
      if (parts[0] === "trades") return handleTrades(request, env, auth);
      if (parts[0] === "admin-invitations") return handleAdminInvitations(request, env, auth, parts[1], parts[2]);
      if (parts[0] === "trade-settings") return handleTradeSettings(request, env, auth, parts[1], parts[2]);
      if (parts[0] === "registration-requests") return handleRegistrationRequests(request, env, auth);
      if (parts[0] === "registration-documents") {
        return handleRegistrationDocuments(request, env, auth);
      }
      if (parts[0] === "membership-requests") return handleMembershipRequests(request, env, auth, parts[1], parts[2]);
      if (parts[0] === "share-folders") return handleShareFolders(request, env, auth);
      if (parts[0] === "members" && parts[1] && parts[2] === "access") return handleMemberAccess(request, env, auth, parts[1]);
      if (parts[0] === "members" && parts[1]) return handleMemberUpdate(request, env, auth, parts[1]);
      if (parts[0] === "quote-requests") return handleQuoteRequests(request, env, auth);
      if (parts[0] === "quotes") return handleQuotes(request, env, auth, parts[1], parts[2]);
      if (parts[0] === "global-notes" && parts[1]) return updateGlobalProjectNote(request, env, auth, parts[1]);
      if (parts[0] === "global-notes") return createGlobalProjectNote(request, env, auth);
      if (parts[0] === "project-tools" && request.method === "GET") {
        const scope = auth.globalAdmin ? "(p.is_example=0 OR p.created_by=?)" : "(p.created_by=? OR EXISTS (SELECT 1 FROM global_project_participants participant WHERE participant.project_id=p.id AND participant.user_id=? AND participant.status='accepted'))";
        const bindings = auth.globalAdmin ? [auth.id] : [auth.id, auth.id];
        const [notebooks, checklists] = await Promise.all([
          env.DB.prepare(`SELECT n.id,n.name,p.id project_id,p.title project_title FROM global_project_notebooks n JOIN global_projects p ON p.id=n.project_id WHERE ${scope} ORDER BY p.title,n.name,n.id`).bind(...bindings).all(),
          env.DB.prepare(`SELECT c.id,c.name,p.id project_id,p.title project_title FROM global_project_checklists c JOIN global_projects p ON p.id=c.project_id WHERE ${scope} ORDER BY p.title,c.name,c.id`).bind(...bindings).all(),
        ]);
        return reply({ notebooks: notebooks.results, checklists: checklists.results });
      }
      if (parts[0] === "personal-checklists") {
        if (request.method === "GET" && !parts[1]) {
          const rows = (await env.DB.prepare("SELECT id,source_project_id,source_project_title,name,items_json,created_at FROM personal_project_checklists WHERE owner_user_id=? ORDER BY created_at DESC").bind(auth.id).all<Record<string, unknown>>()).results;
          return reply({ checklists: rows.map(row => ({ ...row, items: typeof row.items_json === "string" ? JSON.parse(String(row.items_json)) : [] })) });
        }
        if ((request.method === "POST" && !parts[1]) || (request.method === "PATCH" && parts[1])) {
          const validated = checklistInput(await body(request));
          if (!validated) return fail("Le nom et les lignes de la checklist sont invalides.", 400, "validation_error");
          const { name, items } = validated;
          if (request.method === "POST") {
            const checklistId = id("pcheck");
            await env.DB.prepare("INSERT INTO personal_project_checklists (id,owner_user_id,name,items_json) VALUES (?,?,?,?)").bind(checklistId, auth.id, name, JSON.stringify(items)).run();
            return reply({ id: checklistId, name, items }, 201);
          }
          const result = await env.DB.prepare("UPDATE personal_project_checklists SET name=?,items_json=? WHERE id=? AND owner_user_id=?").bind(name, JSON.stringify(items), parts[1], auth.id).run();
          if (!result.meta.changes) return fail("Checklist introuvable.", 404);
          return reply({ id: parts[1], name, items });
        }
        if (request.method === "DELETE" && parts[1]) {
          const result = await env.DB.prepare("DELETE FROM personal_project_checklists WHERE id=? AND owner_user_id=?").bind(parts[1], auth.id).run();
          if (!result.meta.changes) return fail("Checklist introuvable.", 404);
          return reply({ id: parts[1], deleted: true });
        }
        return fail("Méthode non autorisée.", 405);
      }
      if (parts[0] === "checklist-uses" && parts[1]) return handleChecklistUse(request, env, auth, parts[1]);
      if (parts[0] === "global-projects") return handleGlobalProjects(request, env, auth, parts[1], parts[2], parts[3], parts[4]);
      if (parts[0] === "global-project-documents") return handleGlobalTaskDocument(request, env, auth, parts[1], parts[2]);
      if (parts[0] === "global-project-task-documents") return handleGlobalTaskDocument(request, env, auth, parts[1], parts[2]);
      if (parts[0] === "global-project-session-documents") return handleGlobalSessionDocument(request, env, auth, parts[1], parts[2]);
      if (parts[0] === "missions" && parts[1] && parts[2] === "applications") return handleApplication(request, env, auth, parts[1]);
      if (parts[0] === "missions" && parts[1] && parts[2] === "assign") return handleAssignment(request, env, auth, parts[1]);
      if (parts[0] === "projects" && parts[1] && parts[2] === "milestones") return handleMilestones(request, env, auth, parts[1]);
      if (parts[0] === "projects" && parts[1] && parts[2]) return handleProjectAction(request, env, auth, parts[1], parts[2]);
      if (parts[0] === "milestones" && parts[1]) return handleMilestones(request, env, auth, undefined, parts[1]);
      if (parts[0] === "documents") return handleDocuments(request, env, auth, parts[1], parts[2]);
      if (parts[0] === "notifications") return handleNotifications(request, env, auth, parts[1]);
      if (parts[0] === "global-project-milestones" && parts[1]) return handleGlobalMilestoneUpdate(request, env, auth, parts[1]);
      if (parts[0] === "invoices" && parts[1]) return handleInvoices(request, env, auth, parts[1]);
      if (parts[0] === "account-requests") return handleAccountRequest(request, env, auth);
      if (parts[0] === "account" && parts[1] === "profile") return handleProfile(request, env, auth);
      if (parts[0] === "account" && parts[1] === "password") return handlePasswordChange(request, env, auth);
      if (parts[0] === "member-accounts") return handleMemberAccounts(request, env, auth);
      if (parts[0] === "users" && parts[1] && parts[2] === "status") return handleUserStatus(request, env, auth, parts[1]);
      if (parts[0] === "users" && parts[1] && parts[2] === "admin-trade") return handleAdminAssignment(request, env, auth, parts[1]);
      if (parts[0] === "users" && parts[1] && !parts[2]) return handleUserDelete(request, env, auth, parts[1]);
      return fail("Route introuvable.", 404);
    } catch (error) {
      console.error("v1_api_error", error instanceof Error ? error.message : "unknown");
      return fail("Une erreur interne est survenue.", 500, "internal_error");
    }
  }
