'use strict';

const http = require('node:http');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const os = require('node:os');
const { DatabaseSync } = require('node:sqlite');
const { SEED_MISSIONS, CATEGORIES, ALL_CATEGORIES } = require('./lib/missions');
const { SEED_POSTS } = require('./lib/seed-posts');

const ROOT = __dirname;
const PUBLIC_DIR = path.join(ROOT, 'public');
const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(ROOT, 'data'));
const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
const DB_PATH = path.join(DATA_DIR, 'guild.sqlite');

const PORT = Number(process.env.PORT || 4173);
const HOST = process.env.HOST || '0.0.0.0';
const SITE_TZ = process.env.SITE_TZ || 'Asia/Shanghai';
const PUBLIC_URL = (process.env.PUBLIC_URL || '').trim().replace(/\/+$/, '') || null;
const MAX_JSON_BYTES = 6 * 1024 * 1024;

const runtime = { port: PORT };

fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const db = new DatabaseSync(DB_PATH);
db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA busy_timeout = 4000;

  CREATE TABLE IF NOT EXISTS meta (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS missions (
    id TEXT PRIMARY KEY,
    category TEXT NOT NULL,
    en TEXT NOT NULL DEFAULT '',
    zh TEXT NOT NULL DEFAULT '',
    hidden INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'approved',
    source TEXT NOT NULL DEFAULT 'seed',
    submitted_by TEXT,
    created_at TEXT NOT NULL,
    reviewed_at TEXT
  );

  CREATE TABLE IF NOT EXISTS posts (
    id TEXT PRIMARY KEY,
    device_id TEXT NOT NULL,
    alias TEXT NOT NULL,
    mission_id TEXT,
    mission_en TEXT NOT NULL DEFAULT '',
    mission_zh TEXT NOT NULL DEFAULT '',
    category TEXT NOT NULL,
    hidden INTEGER NOT NULL DEFAULT 0,
    text TEXT NOT NULL,
    image_path TEXT,
    status TEXT NOT NULL DEFAULT 'pending',
    is_example INTEGER NOT NULL DEFAULT 0,
    local_date TEXT NOT NULL,
    created_at TEXT NOT NULL,
    reviewed_at TEXT
  );

  CREATE TABLE IF NOT EXISTS post_likes (
    post_id TEXT NOT NULL,
    device_id TEXT NOT NULL,
    local_date TEXT NOT NULL,
    created_at TEXT NOT NULL,
    PRIMARY KEY (post_id, device_id)
  );

  CREATE TABLE IF NOT EXISTS event_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    device_id TEXT NOT NULL,
    type TEXT NOT NULL,
    mission_id TEXT,
    local_date TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE UNIQUE INDEX IF NOT EXISTS idx_event_complete
    ON event_log(device_id, type, local_date, mission_id)
    WHERE type = 'complete';
  CREATE INDEX IF NOT EXISTS idx_posts_status ON posts(status, created_at);
  CREATE INDEX IF NOT EXISTS idx_posts_device ON posts(device_id, created_at);
  CREATE INDEX IF NOT EXISTS idx_event_day ON event_log(local_date, type);
`);

function migrateMultiplePostsPerDay() {
  const table = db
    .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'posts'")
    .get();
  if (!table?.sql || !/UNIQUE\s*\(\s*device_id\s*,\s*local_date\s*\)/i.test(table.sql)) {
    return;
  }

  db.exec('BEGIN IMMEDIATE');
  try {
    db.exec(`
      ALTER TABLE posts RENAME TO posts_old;

      CREATE TABLE posts (
        id TEXT PRIMARY KEY,
        device_id TEXT NOT NULL,
        alias TEXT NOT NULL,
        mission_id TEXT,
        mission_en TEXT NOT NULL DEFAULT '',
        mission_zh TEXT NOT NULL DEFAULT '',
        category TEXT NOT NULL,
        hidden INTEGER NOT NULL DEFAULT 0,
        text TEXT NOT NULL,
        image_path TEXT,
        status TEXT NOT NULL DEFAULT 'pending',
        is_example INTEGER NOT NULL DEFAULT 0,
        local_date TEXT NOT NULL,
        created_at TEXT NOT NULL,
        reviewed_at TEXT
      );

      INSERT INTO posts (
        id, device_id, alias, mission_id, mission_en, mission_zh, category, hidden,
        text, image_path, status, is_example, local_date, created_at, reviewed_at
      )
      SELECT
        id, device_id, alias, mission_id, mission_en, mission_zh, category, hidden,
        text, image_path, status, is_example, local_date, created_at, reviewed_at
      FROM posts_old;

      DROP TABLE posts_old;

      CREATE INDEX IF NOT EXISTS idx_posts_status ON posts(status, created_at);
      CREATE INDEX IF NOT EXISTS idx_posts_device ON posts(device_id, created_at);
    `);
    db.exec('COMMIT');
    console.log('  Migrated local posts table: removed the one-post-per-day constraint.');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

migrateMultiplePostsPerDay();

class HttpError extends Error {
  constructor(status, code, message) {
    super(message || code);
    this.status = status;
    this.code = code;
  }
}

function localDate(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: SITE_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const get = (type) => parts.find((part) => part.type === type)?.value;
  return `${get('year')}-${get('month')}-${get('day')}`;
}

function nowIso() {
  return new Date().toISOString();
}

function safeEqual(a, b) {
  const left = crypto.createHash('sha256').update(String(a || '')).digest();
  const right = crypto.createHash('sha256').update(String(b || '')).digest();
  return crypto.timingSafeEqual(left, right);
}

function ensureAdminKey() {
  if (process.env.ADMIN_KEY) {
    return { key: process.env.ADMIN_KEY, source: 'environment' };
  }
  const keyPath = path.join(DATA_DIR, 'admin-key.txt');
  if (fs.existsSync(keyPath)) {
    const key = fs.readFileSync(keyPath, 'utf8').trim();
    if (key) return { key, source: 'file' };
  }
  const key = crypto.randomBytes(18).toString('base64url');
  fs.writeFileSync(keyPath, `${key}\n`, { mode: 0o600 });
  return { key, source: 'file' };
}

const admin = ensureAdminKey();

function seedDatabase() {
  const seedTime = '2026-01-01T00:00:00.000Z';
  const insertMission = db.prepare(`
    INSERT OR IGNORE INTO missions
      (id, category, en, zh, hidden, status, source, created_at)
    VALUES (?, ?, ?, ?, ?, 'approved', 'seed', ?)
  `);

  db.exec('BEGIN');
  try {
    for (const mission of SEED_MISSIONS) {
      insertMission.run(
        mission.id,
        mission.category,
        mission.en,
        mission.zh,
        mission.category === 'ssr' ? 1 : 0,
        seedTime,
      );
    }
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }

  const examplesSeeded = db
    .prepare("SELECT value FROM meta WHERE key = 'examples_seeded'")
    .get();
  if (examplesSeeded?.value === '1') return;

  const insertPost = db.prepare(`
    INSERT INTO posts
      (id, device_id, alias, mission_id, mission_en, mission_zh, category, hidden,
       text, image_path, status, is_example, local_date, created_at, reviewed_at)
    VALUES (?, 'guild-example', 'Guild example', ?, ?, ?, ?, ?, ?, ?, 'published', 1, ?, ?, ?)
  `);

  db.exec('BEGIN');
  try {
    for (const example of SEED_POSTS) {
      const mission = SEED_MISSIONS.find((item) => item.id === example.missionId);
      insertPost.run(
        example.id,
        example.missionId,
        mission.en,
        mission.zh,
        mission.category,
        mission.category === 'ssr' ? 1 : 0,
        example.text,
        example.image,
        example.date,
        example.createdAt,
        example.createdAt,
      );
    }
    db.prepare("INSERT OR REPLACE INTO meta (key, value) VALUES ('examples_seeded', '1')").run();
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

seedDatabase();

function getLanUrls(port) {
  const urls = new Set();
  for (const addresses of Object.values(os.networkInterfaces())) {
    for (const address of addresses || []) {
      if (address.family !== 'IPv4' || address.internal) continue;
      // Link-local and benchmarking ranges are rarely reachable from a phone.
      if (address.address.startsWith('169.254.') || /^198\.(18|19)\./.test(address.address)) {
        continue;
      }
      urls.add(`http://${address.address}:${port}`);
    }
  }
  return [...urls];
}

function isLoopbackHost(host) {
  return host === '127.0.0.1' || host === 'localhost' || host === '::1';
}

function getReachableUrls(port) {
  if (HOST === '0.0.0.0' || HOST === '::') return getLanUrls(port);
  if (isLoopbackHost(HOST)) return [];
  return [`http://${HOST}:${port}`];
}

function readJson(req, limit = MAX_JSON_BYTES) {
  return new Promise((resolve, reject) => {
    const declared = Number(req.headers['content-length'] || 0);
    if (declared > limit) {
      reject(new HttpError(413, 'PAYLOAD_TOO_LARGE'));
      req.resume();
      return;
    }

    const chunks = [];
    let size = 0;
    let tooBig = false;
    req.on('data', (chunk) => {
      if (tooBig) return;
      size += chunk.length;
      if (size > limit) {
        tooBig = true;
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (tooBig) {
        reject(new HttpError(413, 'PAYLOAD_TOO_LARGE'));
        return;
      }
      if (!chunks.length) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(new HttpError(400, 'INVALID_JSON'));
      }
    });
    req.on('error', (error) => reject(error));
  });
}

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function fail(res, status, code, message) {
  sendJson(res, status, { ok: false, error: code, message: message || code });
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  '.ico': 'image/x-icon',
  '.xml': 'application/xml; charset=utf-8',
};

function baseHeaders() {
  return {
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'same-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
    'Content-Security-Policy':
      "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; font-src 'self'; script-src 'self'; connect-src 'self'; media-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'",
  };
}

function serveFile(res, filePath, { cache = 'no-cache' } = {}) {
  let stat;
  try {
    stat = fs.statSync(filePath);
  } catch {
    return false;
  }
  if (!stat.isFile()) return false;

  const extension = path.extname(filePath).toLowerCase();
  res.writeHead(200, {
    ...baseHeaders(),
    'Content-Type': MIME[extension] || 'application/octet-stream',
    'Content-Length': stat.size,
    'Cache-Control': cache,
  });
  fs.createReadStream(filePath).pipe(res);
  return true;
}

function resolveWithin(base, relativePath) {
  const decoded = decodeURIComponent(relativePath).replace(/\\/g, '/');
  if (decoded.includes('\0')) return null;
  const normalized = path.posix.normalize(`/${decoded}`);
  if (normalized.includes('..')) return null;
  const full = path.join(base, normalized);
  if (full !== base && !full.startsWith(base + path.sep)) return null;
  return full;
}

function readDeviceId(req, required = false) {
  const value = String(req.headers['x-device-id'] || '').trim();
  if (!value) {
    if (required) throw new HttpError(400, 'DEVICE_ID_REQUIRED');
    return '';
  }
  if (!/^[A-Za-z0-9_-]{16,80}$/.test(value)) {
    throw new HttpError(400, 'INVALID_DEVICE_ID');
  }
  return value;
}

function requireAdmin(req) {
  const supplied = req.headers['x-admin-key'];
  if (!supplied || !safeEqual(supplied, admin.key)) {
    throw new HttpError(401, 'UNAUTHORIZED');
  }
}

const loginAttempts = new Map();

function checkLoginRate(req) {
  const ip = req.socket.remoteAddress || 'unknown';
  const now = Date.now();
  const entry = loginAttempts.get(ip);
  if (!entry || now - entry.startedAt > 10 * 60 * 1000) {
    loginAttempts.set(ip, { count: 1, startedAt: now });
    return;
  }
  entry.count += 1;
  if (entry.count > 15) {
    throw new HttpError(429, 'TOO_MANY_ATTEMPTS');
  }
}

const IMAGE_TYPES = {
  'image/jpeg': {
    ext: 'jpg',
    matches: (buffer) => buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff,
  },
  'image/png': {
    ext: 'png',
    matches: (buffer) =>
      buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
  },
  'image/webp': {
    ext: 'webp',
    matches: (buffer) =>
      buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buffer.subarray(8, 12).toString('ascii') === 'WEBP',
  },
};

function parseImageDataUrl(dataUrl) {
  const match = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=\r\n]+)$/.exec(
    String(dataUrl || ''),
  );
  if (!match) throw new HttpError(400, 'INVALID_IMAGE');
  const type = IMAGE_TYPES[match[1]];
  const buffer = Buffer.from(match[2], 'base64');
  if (!type || buffer.length > 4 * 1024 * 1024) {
    throw new HttpError(413, 'IMAGE_TOO_LARGE');
  }
  if (buffer.length < 100 || !type.matches(buffer)) {
    throw new HttpError(400, 'INVALID_IMAGE');
  }
  return { buffer, ext: type.ext, mime: match[1] };
}

function mapMission(row) {
  return {
    id: row.id,
    category: row.category,
    en: row.en,
    zh: row.zh,
    hidden: Boolean(row.hidden),
    status: row.status,
    source: row.source,
    createdAt: row.created_at,
    reviewedAt: row.reviewed_at || null,
  };
}

function listMissions({ status = 'approved' } = {}) {
  const rows = db
    .prepare(
      `SELECT * FROM missions
       WHERE status = ?
       ORDER BY
         CASE category WHEN 'social' THEN 1 WHEN 'personal' THEN 2 WHEN 'kindness' THEN 3 ELSE 4 END,
         id`,
    )
    .all(status);
  return rows.map(mapMission);
}

function getPostLikeCount(postId) {
  return db.prepare('SELECT COUNT(*) AS n FROM post_likes WHERE post_id = ?').get(postId).n;
}

function mapPost(row, { ownerView = false } = {}) {
  const post = {
    id: row.id,
    alias: row.alias,
    missionId: row.mission_id,
    missionEn: row.mission_en,
    missionZh: row.mission_zh,
    category: row.category,
    hidden: Boolean(row.hidden),
    text: row.text,
    imageUrl: row.image_path || null,
    status: row.status,
    isExample: Boolean(row.is_example),
    localDate: row.local_date,
    createdAt: row.created_at,
    likeCount: Number(row.like_count || 0),
    liked: Boolean(row.liked),
  };
  if (ownerView) {
    post.reviewedAt = row.reviewed_at || null;
  }
  return post;
}

function queryPosts({ viewerDeviceId = '', mine = false, featuredOnly = false } = {}) {
  const conditions = [];
  const params = [];

  if (mine) {
    conditions.push('p.device_id = ?');
    params.push(viewerDeviceId);
  } else {
    conditions.push("p.status = 'published'");
    if (featuredOnly) conditions.push('p.hidden = 1');
  }

  params.unshift(viewerDeviceId || '');
  const rows = db
    .prepare(
      `SELECT p.*,
        (SELECT COUNT(*) FROM post_likes l WHERE l.post_id = p.id) AS like_count,
        EXISTS(
          SELECT 1 FROM post_likes l WHERE l.post_id = p.id AND l.device_id = ?
        ) AS liked
       FROM posts p
       WHERE ${conditions.join(' AND ')}
       ORDER BY p.created_at DESC
       LIMIT 100`,
    )
    .all(...params);

  return rows.map((row) => mapPost(row, { ownerView: mine }));
}

function adminPostRows(status = 'all') {
  const allowed = ['all', 'pending', 'published', 'rejected'];
  if (!allowed.includes(status)) throw new HttpError(400, 'INVALID_STATUS');
  const rows = db
    .prepare(
      `SELECT p.*,
        (SELECT COUNT(*) FROM post_likes l WHERE l.post_id = p.id) AS like_count
       FROM posts p
       ${status === 'all' ? '' : 'WHERE p.status = ?'}
       ORDER BY
         CASE p.status WHEN 'pending' THEN 0 WHEN 'published' THEN 1 ELSE 2 END,
         p.created_at DESC
       LIMIT 300`,
    )
    .all(...(status === 'all' ? [] : [status]));
  return rows.map((row) => mapPost(row));
}

function adminOverview() {
  const today = localDate();
  const scalar = (sql, ...params) => {
    const row = db.prepare(sql).get(...params);
    return Number(Object.values(row)[0] || 0);
  };
  return {
    postsPending: scalar("SELECT COUNT(*) FROM posts WHERE status = 'pending'"),
    postsPublished: scalar("SELECT COUNT(*) FROM posts WHERE status = 'published'"),
    postsRejected: scalar("SELECT COUNT(*) FROM posts WHERE status = 'rejected'"),
    missionsPending: scalar("SELECT COUNT(*) FROM missions WHERE status = 'pending'"),
    missionsApproved: scalar("SELECT COUNT(*) FROM missions WHERE status = 'approved'"),
    likesTotal: scalar('SELECT COUNT(*) FROM post_likes'),
    completionsTotal: scalar("SELECT COUNT(*) FROM event_log WHERE type = 'complete'"),
    completionsToday: scalar(
      "SELECT COUNT(*) FROM event_log WHERE type = 'complete' AND local_date = ?",
      today,
    ),
    sharesToday: scalar(
      "SELECT COUNT(*) FROM posts WHERE local_date = ? AND status != 'rejected' AND device_id != 'guild-example'",
      today,
    ),
    participantsToday: scalar(
      `SELECT COUNT(*) FROM (
         SELECT device_id FROM event_log
           WHERE local_date = ? AND device_id != 'guild-example'
         UNION
         SELECT device_id FROM posts
           WHERE local_date = ? AND device_id != 'guild-example'
         UNION
         SELECT device_id FROM post_likes
           WHERE local_date = ? AND device_id != 'guild-example'
       )`,
      today,
      today,
      today,
    ),
    today,
    siteTz: SITE_TZ,
  };
}

async function removePost(postId) {
  const row = db.prepare('SELECT * FROM posts WHERE id = ?').get(postId);
  if (!row) throw new HttpError(404, 'POST_NOT_FOUND');
  db.exec('BEGIN');
  try {
    db.prepare('DELETE FROM post_likes WHERE post_id = ?').run(postId);
    db.prepare('DELETE FROM posts WHERE id = ?').run(postId);
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
  if (row.image_path && row.image_path.startsWith('/uploads/')) {
    const fileName = path.basename(row.image_path);
    await fsp.unlink(path.join(UPLOAD_DIR, fileName)).catch(() => {});
  }
  return row;
}

async function handleApi(req, res, url) {
  const method = req.method || 'GET';
  const pathname = url.pathname;

  if (pathname === '/api/health' && method === 'GET') {
    sendJson(res, 200, {
      ok: true,
      name: 'todays-mission',
      now: nowIso(),
      siteTz: SITE_TZ,
    });
    return;
  }

  if (pathname === '/api/config' && method === 'GET') {
    sendJson(res, 200, {
      ok: true,
      publicUrl: PUBLIC_URL,
      lanUrls: getReachableUrls(runtime.port),
      siteTz: SITE_TZ,
    });
    return;
  }

  if (pathname === '/api/missions' && method === 'GET') {
    const missions = listMissions({ status: 'approved' });
    sendJson(res, 200, { ok: true, missions });
    return;
  }

  if (pathname === '/api/missions/mine' && method === 'GET') {
    const deviceId = readDeviceId(req, true);
    const rows = db
      .prepare(
        `SELECT * FROM missions
         WHERE submitted_by = ? AND source = 'community'
         ORDER BY created_at DESC
         LIMIT 50`,
      )
      .all(deviceId);
    sendJson(res, 200, { ok: true, submissions: rows.map(mapMission) });
    return;
  }

  if (pathname === '/api/missions/submit' && method === 'POST') {
    const deviceId = readDeviceId(req, true);
    const body = await readJson(req);
    const en = String(body.en || '').trim();
    const zh = String(body.zh || '').trim();
    const category = String(body.category || '');

    if (!CATEGORIES.includes(category)) throw new HttpError(400, 'INVALID_CATEGORY');
    if ((en + zh).replace(/\s/g, '').length < 6) throw new HttpError(400, 'MISSION_TOO_SHORT');
    if (en.length > 180 || zh.length > 180) throw new HttpError(400, 'MISSION_TOO_LONG');

    const pendingCount = db
      .prepare("SELECT COUNT(*) AS n FROM missions WHERE submitted_by = ? AND status = 'pending'")
      .get(deviceId).n;
    if (pendingCount >= 5) throw new HttpError(429, 'TOO_MANY_PENDING');

    const id = `idea-${crypto.randomUUID()}`;
    const now = nowIso();
    db.prepare(
      `INSERT INTO missions
         (id, category, en, zh, hidden, status, source, submitted_by, created_at)
       VALUES (?, ?, ?, ?, 0, 'pending', 'community', ?, ?)`,
    ).run(id, category, en, zh, deviceId, now);

    db.prepare(
      `INSERT INTO event_log (device_id, type, mission_id, local_date, created_at)
       VALUES (?, 'submit', ?, ?, ?)`,
    ).run(deviceId, id, localDate(), now);

    sendJson(res, 201, {
      ok: true,
      submission: { id, category, en, zh, status: 'pending', createdAt: now },
    });
    return;
  }

  if (pathname === '/api/posts' && method === 'GET') {
    const deviceId = readDeviceId(req);
    const filter = url.searchParams.get('filter') || 'all';
    const mine = filter === 'mine';
    const featuredOnly = filter === 'featured';
    if (mine && !deviceId) throw new HttpError(400, 'DEVICE_ID_REQUIRED');
    if (!['all', 'featured', 'mine'].includes(filter)) throw new HttpError(400, 'INVALID_FILTER');
    const posts = queryPosts({ viewerDeviceId: deviceId, mine, featuredOnly });
    const totalPublished = db
      .prepare("SELECT COUNT(*) AS n FROM posts WHERE status = 'published'")
      .get().n;
    const totalFeatured = db
      .prepare("SELECT COUNT(*) AS n FROM posts WHERE status = 'published' AND hidden = 1")
      .get().n;
    sendJson(res, 200, { ok: true, posts, totalPublished, totalFeatured });
    return;
  }

  if (pathname === '/api/posts' && method === 'POST') {
    const deviceId = readDeviceId(req, true);
    const body = await readJson(req);
    const missionId = String(body.missionId || '');
    const text = String(body.text || '').trim();
    const imageDataUrl = body.imageDataUrl ? String(body.imageDataUrl) : '';

    if (text.length < 4) throw new HttpError(400, 'POST_TOO_SHORT');
    if (text.length > 600) throw new HttpError(400, 'POST_TOO_LONG');
    if (imageDataUrl && body.permissionConfirmed !== true) {
      throw new HttpError(400, 'IMAGE_PERMISSION_REQUIRED');
    }
    const missionRow = db
      .prepare("SELECT * FROM missions WHERE id = ? AND status = 'approved'")
      .get(missionId);
    if (!missionRow) throw new HttpError(404, 'MISSION_NOT_FOUND');

    const today = localDate();

    const id = `post-${crypto.randomUUID()}`;
    let imagePath = null;
    let parsedImage = null;
    if (imageDataUrl) {
      parsedImage = parseImageDataUrl(imageDataUrl);
      const fileName = `${id}.${parsedImage.ext}`;
      await fsp.writeFile(path.join(UPLOAD_DIR, fileName), parsedImage.buffer);
      imagePath = `/uploads/${fileName}`;
    }

    const alias = `Anonymous #${crypto.randomInt(1, 1000).toString().padStart(3, '0')}`;
    const now = nowIso();
    try {
      db.prepare(
        `INSERT INTO posts
           (id, device_id, alias, mission_id, mission_en, mission_zh, category, hidden,
            text, image_path, status, is_example, local_date, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', 0, ?, ?)`,
      ).run(
        id,
        deviceId,
        alias,
        missionRow.id,
        missionRow.en,
        missionRow.zh,
        missionRow.category,
        missionRow.hidden,
        text,
        imagePath,
        today,
        now,
      );
    } catch (error) {
      if (parsedImage) {
        await fsp.unlink(path.join(UPLOAD_DIR, path.basename(imagePath))).catch(() => {});
      }
      throw error;
    }

    const row = db
      .prepare(
        `SELECT p.*,
          0 AS like_count,
          0 AS liked
         FROM posts p WHERE p.id = ?`,
      )
      .get(id);
    sendJson(res, 201, {
      ok: true,
      post: mapPost(row, { ownerView: true }),
      moderation: 'pending',
    });
    return;
  }

  const likeMatch = /^\/api\/posts\/([^/]+)\/like$/.exec(pathname);
  if (likeMatch && method === 'POST') {
    const postId = decodeURIComponent(likeMatch[1]);
    const deviceId = readDeviceId(req, true);
    const post = db.prepare('SELECT * FROM posts WHERE id = ?').get(postId);
    if (!post) throw new HttpError(404, 'POST_NOT_FOUND');
    if (post.status !== 'published') throw new HttpError(409, 'POST_NOT_PUBLISHED');

    const existing = db
      .prepare('SELECT 1 AS n FROM post_likes WHERE post_id = ? AND device_id = ?')
      .get(postId, deviceId);
    let liked;
    if (existing) {
      db.prepare('DELETE FROM post_likes WHERE post_id = ? AND device_id = ?').run(
        postId,
        deviceId,
      );
      liked = false;
    } else {
      db.prepare(
        'INSERT INTO post_likes (post_id, device_id, local_date, created_at) VALUES (?, ?, ?, ?)',
      ).run(postId, deviceId, localDate(), nowIso());
      liked = true;
    }
    sendJson(res, 200, {
      ok: true,
      liked,
      likeCount: getPostLikeCount(postId),
    });
    return;
  }

  const postMatch = /^\/api\/posts\/([^/]+)$/.exec(pathname);
  if (postMatch && method === 'DELETE') {
    const postId = decodeURIComponent(postMatch[1]);
    const deviceId = readDeviceId(req, true);
    const post = db.prepare('SELECT device_id FROM posts WHERE id = ?').get(postId);
    if (!post) throw new HttpError(404, 'POST_NOT_FOUND');
    if (post.device_id !== deviceId) throw new HttpError(403, 'NOT_YOUR_POST');
    await removePost(postId);
    sendJson(res, 200, { ok: true });
    return;
  }

  if (pathname === '/api/events' && method === 'POST') {
    const deviceId = readDeviceId(req, true);
    const body = await readJson(req);
    const type = String(body.type || '');
    const missionId = body.missionId ? String(body.missionId) : null;
    if (!['draw', 'redraw', 'complete'].includes(type)) {
      throw new HttpError(400, 'INVALID_EVENT');
    }
    if (missionId) {
      const mission = db
        .prepare("SELECT id FROM missions WHERE id = ? AND status = 'approved'")
        .get(missionId);
      if (!mission) throw new HttpError(404, 'MISSION_NOT_FOUND');
    }
    db.prepare(
      `INSERT OR IGNORE INTO event_log (device_id, type, mission_id, local_date, created_at)
       VALUES (?, ?, ?, ?, ?)`,
    ).run(deviceId, type, missionId, localDate(), nowIso());
    sendJson(res, 200, { ok: true });
    return;
  }

  if (pathname === '/api/admin/login' && method === 'POST') {
    checkLoginRate(req);
    const body = await readJson(req);
    if (!safeEqual(body.key, admin.key)) throw new HttpError(401, 'INVALID_KEY');
    sendJson(res, 200, { ok: true });
    return;
  }

  if (pathname.startsWith('/api/admin/')) {
    requireAdmin(req);

    if (pathname === '/api/admin/overview' && method === 'GET') {
      sendJson(res, 200, { ok: true, overview: adminOverview() });
      return;
    }

    if (pathname === '/api/admin/posts' && method === 'GET') {
      const status = url.searchParams.get('status') || 'all';
      sendJson(res, 200, { ok: true, posts: adminPostRows(status) });
      return;
    }

    if (pathname === '/api/admin/missions' && method === 'GET') {
      const status = url.searchParams.get('status') || 'all';
      if (!['all', 'pending'].includes(status)) throw new HttpError(400, 'INVALID_STATUS');
      const rows =
        status === 'pending'
          ? db
              .prepare(
                "SELECT * FROM missions WHERE status = 'pending' ORDER BY created_at DESC LIMIT 300",
              )
              .all()
          : db
              .prepare(
                `SELECT * FROM missions
                 ORDER BY CASE status WHEN 'pending' THEN 0 WHEN 'approved' THEN 1 ELSE 2 END,
                 created_at DESC LIMIT 400`,
              )
              .all();
      sendJson(res, 200, { ok: true, missions: rows.map(mapMission) });
      return;
    }

    if (pathname === '/api/admin/posts/bulk-delete' && method === 'POST') {
      const body = await readJson(req);
      const ids = Array.isArray(body.ids)
        ? [...new Set(body.ids.map((id) => String(id || '')).filter(Boolean))].slice(0, 100)
        : [];
      if (!ids.length) throw new HttpError(400, 'NO_POSTS_SELECTED');
      let deleted = 0;
      const failed = [];
      for (const id of ids) {
        try {
          await removePost(id);
          deleted += 1;
        } catch (error) {
          failed.push({ id, error: error.code || error.message || 'DELETE_FAILED' });
        }
      }
      sendJson(res, 200, { ok: true, deleted, failed });
      return;
    }

    const adminPostMatch = /^\/api\/admin\/posts\/([^/]+)$/.exec(pathname);
    if (adminPostMatch && method === 'PATCH') {
      const postId = decodeURIComponent(adminPostMatch[1]);
      const body = await readJson(req);
      const action = String(body.action || '');
      const existing = db.prepare('SELECT * FROM posts WHERE id = ?').get(postId);
      if (!existing) throw new HttpError(404, 'POST_NOT_FOUND');

      if (action === 'approve' || action === 'reject') {
        const status = action === 'approve' ? 'published' : 'rejected';
        db.prepare('UPDATE posts SET status = ?, reviewed_at = ? WHERE id = ?').run(
          status,
          nowIso(),
          postId,
        );
        const row = db
          .prepare(
            `SELECT p.*,
              (SELECT COUNT(*) FROM post_likes l WHERE l.post_id = p.id) AS like_count
             FROM posts p WHERE p.id = ?`,
          )
          .get(postId);
        sendJson(res, 200, { ok: true, post: mapPost(row) });
        return;
      }
      if (action === 'delete') {
        await removePost(postId);
        sendJson(res, 200, { ok: true });
        return;
      }
      throw new HttpError(400, 'INVALID_ACTION');
    }

    const adminMissionMatch = /^\/api\/admin\/missions\/([^/]+)$/.exec(pathname);
    if (adminMissionMatch && method === 'PATCH') {
      const missionId = decodeURIComponent(adminMissionMatch[1]);
      const body = await readJson(req);
      const action = String(body.action || '');
      const existing = db.prepare('SELECT * FROM missions WHERE id = ?').get(missionId);
      if (!existing) throw new HttpError(404, 'MISSION_NOT_FOUND');

      if (action === 'approve') {
        const category = body.category ? String(body.category) : existing.category;
        if (!ALL_CATEGORIES.includes(category)) throw new HttpError(400, 'INVALID_CATEGORY');
        const en = body.en !== undefined ? String(body.en).trim() : existing.en;
        const zh = body.zh !== undefined ? String(body.zh).trim() : existing.zh;
        if ((en + zh).replace(/\s/g, '').length < 6) {
          throw new HttpError(400, 'MISSION_TOO_SHORT');
        }
        if (en.length > 180 || zh.length > 180) throw new HttpError(400, 'MISSION_TOO_LONG');
        db.prepare(
          `UPDATE missions
           SET status = 'approved', category = ?, en = ?, zh = ?,
               hidden = ?, reviewed_at = ?
           WHERE id = ?`,
        ).run(category, en, zh, category === 'ssr' ? 1 : 0, nowIso(), missionId);
        sendJson(res, 200, {
          ok: true,
          mission: mapMission(db.prepare('SELECT * FROM missions WHERE id = ?').get(missionId)),
        });
        return;
      }
      if (action === 'reject') {
        db.prepare("UPDATE missions SET status = 'rejected', reviewed_at = ? WHERE id = ?").run(
          nowIso(),
          missionId,
        );
        sendJson(res, 200, {
          ok: true,
          mission: mapMission(db.prepare('SELECT * FROM missions WHERE id = ?').get(missionId)),
        });
        return;
      }
      throw new HttpError(400, 'INVALID_ACTION');
    }
  }

  throw new HttpError(404, 'NOT_FOUND');
}

async function handleRequest(req, res) {
  let url;
  try {
    url = new URL(req.url, 'http://localhost');
  } catch {
    fail(res, 400, 'BAD_REQUEST');
    return;
  }

  try {
    if (url.pathname.startsWith('/api/')) {
      await handleApi(req, res, url);
      return;
    }

    if (url.pathname === '/health') {
      sendJson(res, 200, { ok: true });
      return;
    }

    if (url.pathname === '/favicon.ico') {
      if (serveFile(res, path.join(PUBLIC_DIR, 'assets', 'favicon.svg'), { cache: 'public, max-age=86400' })) return;
      res.writeHead(204).end();
      return;
    }

    if (url.pathname === '/robots.txt') {
      res.writeHead(200, {
        ...baseHeaders(),
        'Content-Type': 'text/plain; charset=utf-8',
        'Cache-Control': 'no-cache',
      });
      res.end('User-agent: *\nDisallow: /admin\nDisallow: /api/\n');
      return;
    }

    if (url.pathname.startsWith('/uploads/')) {
      const fileName = path.basename(url.pathname);
      if (!/^[A-Za-z0-9-]+\.(jpg|png|webp)$/.test(fileName)) {
        res.writeHead(404, baseHeaders()).end('Not found');
        return;
      }
      if (!serveFile(res, path.join(UPLOAD_DIR, fileName), { cache: 'public, max-age=3600' })) {
        res.writeHead(404, baseHeaders()).end('Not found');
      }
      return;
    }

    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, baseHeaders()).end('Method not allowed');
      return;
    }

    if (url.pathname === '/admin' || url.pathname === '/admin/') {
      if (!serveFile(res, path.join(PUBLIC_DIR, 'admin.html'))) {
        res.writeHead(404, baseHeaders()).end('Not found');
      }
      return;
    }

    const appRoutes = new Set(['/', '/community', '/submit', '/log', '/poster']);
    if (appRoutes.has(url.pathname)) {
      serveFile(res, path.join(PUBLIC_DIR, 'index.html'));
      return;
    }

    const filePath = resolveWithin(PUBLIC_DIR, url.pathname);
    if (!filePath) {
      res.writeHead(404, baseHeaders()).end('Not found');
      return;
    }
    const cache = /\.(woff2)$/i.test(filePath) ? 'public, max-age=604800' : 'no-cache';
    if (serveFile(res, filePath, { cache })) return;

    res.writeHead(404, baseHeaders()).end('Not found');
  } catch (error) {
    if (res.headersSent) {
      res.destroy();
      return;
    }
    if (error instanceof HttpError) {
      fail(res, error.status, error.code, error.message);
      return;
    }
    console.error('[api error]', error);
    fail(res, 500, 'INTERNAL_ERROR', 'Something went wrong.');
  }
}

const server = http.createServer(handleRequest);

function start() {
  server.listen(PORT, HOST, () => {
    runtime.port = server.address().port;
    const local = `http://localhost:${runtime.port}`;
    const lan = getReachableUrls(runtime.port);
    console.log('');
    console.log("  Today's Mission — Happiness Quest Guild");
    console.log('  ─────────────────────────────────────────');
    console.log(`  Local site : ${local}`);
    for (const url of lan) console.log(`  LAN site   : ${url}`);
    console.log(`  Admin      : ${local}/admin`);
    console.log(`  Admin key  : ${admin.key}`);
    console.log(
      `  Key source : ${
        admin.source === 'environment'
          ? 'ADMIN_KEY environment variable'
          : path.join(DATA_DIR, 'admin-key.txt')
      }`,
    );
    console.log(`  Data       : ${DATA_DIR}`);
    console.log('');
  });

  server.on('error', (error) => {
    console.error(`[server error] ${error.message}`);
    process.exitCode = 1;
  });
}

function shutdown() {
  server.close(() => {
    try {
      db.close();
    } catch {
      /* already closed */
    }
    process.exit(0);
  });
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

if (require.main === module) {
  start();
}

module.exports = { server, start, runtime, localDate, admin };
