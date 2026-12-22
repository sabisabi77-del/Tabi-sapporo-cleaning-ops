import crypto from 'node:crypto';

export const SAPPORO_FACILITY_ID = 'tabitabi-sapporo';

export function getAllowedRegionFacilities() {
  return [SAPPORO_FACILITY_ID];
}

export function getAppRegion() {
  return 'sapporo';
}

function getSigningSecret() {
  return (
    process.env.AUTH_SECRET ||
    process.env.LINE_CHANNEL_SECRET ||
    'tabee-sapporo-local-signing-secret-2026'
  );
}

function getCredentials() {
  const adminPassword = process.env.ADMIN_PASSWORD || 'tabee2026';
  const managerPassword = process.env.MANAGER_PASSWORD || 'manager2026';
  const cleanerPassword = process.env.CLEANER_PASSWORD || 'clean2026';
  return { adminPassword, managerPassword, cleanerPassword };
}

export function issueSessionToken(payload) {
  const exp = Date.now() + 30 * 24 * 60 * 60 * 1000; // 30 days
  const body = Buffer.from(JSON.stringify({ ...payload, exp })).toString('base64url');
  const sig = crypto.createHmac('sha256', getSigningSecret()).update(body).digest('base64url');
  return `${body}.${sig}`;
}

export function verifySessionToken(token) {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  const expected = crypto.createHmac('sha256', getSigningSecret()).update(body).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf-8'));
    if (!parsed.exp || Date.now() > parsed.exp) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function authenticateLogin({ role, password, name }) {
  const { adminPassword, managerPassword, cleanerPassword } = getCredentials();

  if (role === 'admin' && password === adminPassword) {
    const user = {
      role: 'admin',
      displayName: String(name || 'Koji / Miri（総合管理者）').trim() || 'Koji / Miri（総合管理者）',
      region: 'sapporo',
      allowedFacilities: [SAPPORO_FACILITY_ID],
    };
    return { ok: true, user, token: issueSessionToken(user) };
  }

  if (role === 'manager' && password === managerPassword) {
    const user = {
      role: 'manager',
      displayName: String(name || '岡本幸子（シフト管理リーダー）').trim(),
      region: 'sapporo',
      allowedFacilities: [SAPPORO_FACILITY_ID],
    };
    return { ok: true, user, token: issueSessionToken(user) };
  }

  if (role === 'cleaner' && password === cleanerPassword) {
    const user = {
      role: 'cleaner',
      displayName: String(name || '札幌清掃スタッフ').trim(),
      region: 'sapporo',
      allowedFacilities: [SAPPORO_FACILITY_ID],
    };
    return { ok: true, user, token: issueSessionToken(user) };
  }

  return { ok: false, error: 'パスコードが正しくありません。' };
}

export function extractAuthUser(req) {
  const authHeader = req.headers.authorization || '';
  const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const queryToken = req.query?.token ? String(req.query.token) : '';
  return verifySessionToken(bearer || queryToken);
}

const PUBLIC_API_PATHS = new Set([
  '/api/health',
  '/api/auth/login',
  '/api/auth/me',
  '/api/line/webhook',
]);

export function authMiddleware(req, res, next) {
  if (!req.path.startsWith('/api/')) return next();
  if (PUBLIC_API_PATHS.has(req.path)) return next();

  if (process.env.AUTH_REQUIRED === 'false') {
    req.authUser = {
      role: 'admin',
      displayName: 'Local Admin',
      region: 'sapporo',
      allowedFacilities: [SAPPORO_FACILITY_ID],
    };
    return next();
  }

  const user = extractAuthUser(req);
  if (!user) {
    return res.status(401).json({ error: 'ログインが必要です。' });
  }
  req.authUser = user;

  // Admin-only routes: LINE config, staff config edits, guest reviews & incentive verification
  const isAdminOnly =
    req.path.startsWith('/api/line/') ||
    req.path.startsWith('/api/guest-reviews') ||
    req.path.startsWith('/api/incentive-evaluation') ||
    (req.path.startsWith('/api/staff') && req.method !== 'GET');

  if (isAdminOnly && user.role !== 'admin') {
    return res.status(403).json({ error: '総合管理者（Koji / Miri）のみ操作可能です。' });
  }

  // Cleaners can toggle monthly PIN-changed status on site, but cannot edit/delete master key codes or view rewards
  const isPinChangedToggle = /^\/api\/room-key-codes\/[^/]+\/pin-changed$/.test(req.path);
  if (
    user.role === 'cleaner' &&
    (req.path.startsWith('/api/reports/') ||
      (req.path.startsWith('/api/room-key-codes') && req.method !== 'GET' && !isPinChangedToggle) ||
      (req.path.startsWith('/api/unassigned-alerts') && req.method !== 'GET'))
  ) {
    return res.status(403).json({ error: '管理者権限が必要です。' });
  }

  return next();
}
