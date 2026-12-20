import crypto from 'node:crypto';

const REGION = process.env.APP_REGION || 'sapporo';

export const ALLOWED_FACILITIES_BY_REGION = {
  bali: ['bobos-villa-main', 'bobos-villa-echo'],
  sapporo: ['tabitabi-sapporo'],
};

export function getAllowedRegionFacilities() {
  return ALLOWED_FACILITIES_BY_REGION[REGION] || ALLOWED_FACILITIES_BY_REGION.sapporo;
}

export function getAppRegion() {
  return REGION;
}

function getSigningSecret() {
  return (
    process.env.AUTH_SECRET ||
    process.env.LINE_CHANNEL_SECRET ||
    'tabee-ops-local-signing-secret-2026'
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
  const allowedRegionFacilities = getAllowedRegionFacilities();

  if (role === 'admin' && password === adminPassword) {
    const user = {
      role: 'admin',
      displayName: String(name || 'Koji / Miri（総合管理者）').trim() || 'Koji / Miri（総合管理者）',
      region: REGION,
      allowedFacilities: allowedRegionFacilities,
    };
    return { ok: true, user, token: issueSessionToken(user) };
  }

  if (role === 'manager' && password === managerPassword) {
    const managerFacs = process.env.MANAGER_FACILITIES
      ? process.env.MANAGER_FACILITIES.split(',').map((s) => s.trim()).filter(Boolean)
      : REGION === 'bali'
        ? ['bobos-villa-echo']
        : ['tabitabi-sapporo'];
    const user = {
      role: 'manager',
      displayName:
        String(name || (REGION === 'bali' ? 'Erna（Echoマネージャー）' : '岡本幸子（シフト管理リーダー）')).trim(),
      region: REGION,
      allowedFacilities: managerFacs.filter((f) => allowedRegionFacilities.includes(f)),
    };
    return { ok: true, user, token: issueSessionToken(user) };
  }

  if (role === 'cleaner' && password === cleanerPassword) {
    const user = {
      role: 'cleaner',
      displayName: String(name || '現場清掃スタッフ').trim(),
      region: REGION,
      allowedFacilities: allowedRegionFacilities,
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

  // Allow opt-out only if explicitly set AUTH_REQUIRED=false (default is true for security!)
  if (process.env.AUTH_REQUIRED === 'false') {
    req.authUser = {
      role: 'admin',
      displayName: 'Local Admin',
      region: REGION,
      allowedFacilities: getAllowedRegionFacilities(),
    };
    return next();
  }

  const user = extractAuthUser(req);
  if (!user) {
    return res.status(401).json({ error: 'ログインが必要です。' });
  }
  req.authUser = user;

  // Enforce admin-only routes (LINE credentials/config, member management, owner alerts)
  const isAdminOnly =
    req.path.startsWith('/api/line/') ||
    req.path.startsWith('/api/owner-alerts') ||
    (req.path.startsWith('/api/staff') && req.method !== 'GET');

  if (isAdminOnly && user.role !== 'admin') {
    return res.status(403).json({ error: '総合管理者（Koji / Miri）のみ操作可能です。' });
  }

  // Cleaners cannot access monthly reward reports or daily AI audits
  if (
    user.role === 'cleaner' &&
    (req.path.startsWith('/api/reports/') || req.path.startsWith('/api/daily-audit'))
  ) {
    return res.status(403).json({ error: '管理者権限が必要です。' });
  }

  return next();
}
