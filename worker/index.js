/**
 * Cloudflare Worker API for Today's Mission.
 *
 * Bindings:
 *   DB       D1 database (missions, posts, likes, events)
 *   UPLOADS  Workers KV namespace (community images)
 *
 * Images are kept in KV rather than R2 so the project can stay on Cloudflare's
 * free plan without enabling R2 billing. Each image is capped at 4 MB and KV
 * values allow up to 25 MB.
 *
 * Secrets / vars:
 *   ADMIN_KEY      required for /api/admin/*
 *   SITE_TZ        defaults to Asia/Shanghai
 *   ALLOWED_ORIGIN optional CORS origin, defaults to *
 */

const CATEGORIES = ['social', 'personal', 'kindness'];
const ALL_CATEGORIES = [...CATEGORIES, 'ssr'];
const MAX_JSON_BYTES = 6 * 1024 * 1024;
const IMAGE_LIMIT_BYTES = 4 * 1024 * 1024;

class HttpError extends Error {
  constructor(status, code, message = code) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function siteTz(env) {
  return env.SITE_TZ || 'Asia/Shanghai';
}

function localDate(env, date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: siteTz(env),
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

function corsHeaders(env) {
  return {
    'Access-Control-Allow-Origin': env.ALLOWED_ORIGIN || '*',
    'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'content-type, x-device-id, x-admin-key',
    'Access-Control-Max-Age': '86400',
  };
}

function json(env, status, payload) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      ...corsHeaders(env),
    },
  });
}

function fail(env, status, code) {
  return json(env, status, { ok: false, error: code, message: code });
}

async function readJson(req) {
  const declared = Number(req.headers.get('content-length') || 0);
  if (declared > MAX_JSON_BYTES) throw new HttpError(413, 'PAYLOAD_TOO_LARGE');
  try {
    const data = await req.json();
    return data && typeof data === 'object' ? data : {};
  } catch {
    throw new HttpError(400, 'INVALID_JSON');
  }
}

function readDeviceId(req, required = false) {
  const value = String(req.headers.get('x-device-id') || '').trim();
  if (!value) {
    if (required) throw new HttpError(400, 'DEVICE_ID_REQUIRED');
    return '';
  }
  if (!/^[A-Za-z0-9_-]{16,80}$/.test(value)) {
    throw new HttpError(400, 'INVALID_DEVICE_ID');
  }
  return value;
}

async function safeEqual(a, b) {
  const encoder = new TextEncoder();
  const [leftHash, rightHash] = await Promise.all([
    crypto.subtle.digest('SHA-256', encoder.encode(String(a || ''))),
    crypto.subtle.digest('SHA-256', encoder.encode(String(b || ''))),
  ]);
  const left = new Uint8Array(leftHash);
  const right = new Uint8Array(rightHash);
  let diff = left.length ^ right.length;
  for (let index = 0; index < left.length; index += 1) diff |= left[index] ^ right[index];
  return diff === 0;
}

async function requireAdmin(req, env) {
  if (!env.ADMIN_KEY) throw new HttpError(503, 'ADMIN_NOT_CONFIGURED');
  const supplied = req.headers.get('x-admin-key');
  if (!supplied || !(await safeEqual(supplied, env.ADMIN_KEY))) {
    throw new HttpError(401, 'UNAUTHORIZED');
  }
}

const IMAGE_TYPES = {
  'image/jpeg': {
    ext: 'jpg',
    matches: (bytes) => bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff,
  },
  'image/png': {
    ext: 'png',
    matches: (bytes) =>
      bytes[0] === 0x89 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x4e &&
      bytes[3] === 0x47 &&
      bytes[4] === 0x0d &&
      bytes[5] === 0x0a &&
      bytes[6] === 0x1a &&
      bytes[7] === 0x0a,
  },
  'image/webp': {
    ext: 'webp',
    matches: (bytes) =>
      String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]) === 'RIFF' &&
      String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]) === 'WEBP',
  },
};

function parseImageDataUrl(dataUrl) {
  const match = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(
    String(dataUrl || ''),
  );
  if (!match) throw new HttpError(400, 'INVALID_IMAGE');
  let binary;
  try {
    binary = atob(match[2]);
  } catch {
    throw new HttpError(400, 'INVALID_IMAGE');
  }
  if (binary.length > IMAGE_LIMIT_BYTES) throw new HttpError(413, 'IMAGE_TOO_LARGE');
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  const type = IMAGE_TYPES[match[1]];
  if (!type || bytes.length < 100 || !type.matches(bytes)) {
    throw new HttpError(400, 'INVALID_IMAGE');
  }
  return { bytes, ext: type.ext, mime: match[1] };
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

async function listMissions(env, status = 'approved') {
  const { results } = await env.DB.prepare(
    `SELECT * FROM missions
     WHERE status = ?
     ORDER BY
       CASE category WHEN 'social' THEN 1 WHEN 'personal' THEN 2 WHEN 'kindness' THEN 3 ELSE 4 END,
       id`,
  )
    .bind(status)
    .all();
  return results.map(mapMission);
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
  if (ownerView) post.reviewedAt = row.reviewed_at || null;
  return post;
}

async function queryPosts(env, { viewerDeviceId = '', mine = false, featuredOnly = false } = {}) {
  const conditions = [];
  const params = [viewerDeviceId || ''];

  if (mine) {
    conditions.push('p.device_id = ?');
    params.push(viewerDeviceId);
  } else {
    conditions.push("p.status = 'published'");
    if (featuredOnly) conditions.push('p.hidden = 1');
  }

  const { results } = await env.DB.prepare(
    `SELECT p.*,
      (SELECT COUNT(*) FROM post_likes l WHERE l.post_id = p.id) AS like_count,
      EXISTS(SELECT 1 FROM post_likes l WHERE l.post_id = p.id AND l.device_id = ?) AS liked
     FROM posts p
     WHERE ${conditions.join(' AND ')}
     ORDER BY p.created_at DESC
     LIMIT 100`,
  )
    .bind(...params)
    .all();
  return results.map((row) => mapPost(row, { ownerView: mine }));
}

async function adminPostRows(env, status = 'all') {
  const allowed = ['all', 'pending', 'published', 'rejected'];
  if (!allowed.includes(status)) throw new HttpError(400, 'INVALID_STATUS');
  const statement = env.DB.prepare(
    `SELECT p.*,
      (SELECT COUNT(*) FROM post_likes l WHERE l.post_id = p.id) AS like_count
     FROM posts p
     ${status === 'all' ? '' : 'WHERE p.status = ?'}
     ORDER BY
       CASE p.status WHEN 'pending' THEN 0 WHEN 'published' THEN 1 ELSE 2 END,
       p.created_at DESC
     LIMIT 300`,
  );
  const { results } = await (status === 'all' ? statement : statement.bind(status)).all();
  return results.map((row) => mapPost(row));
}

async function scalar(env, sql, ...params) {
  const row = await env.DB.prepare(sql)
    .bind(...params)
    .first();
  if (!row) return 0;
  return Number(Object.values(row)[0] || 0);
}

async function adminOverview(env) {
  const today = localDate(env);
  return {
    postsPending: await scalar(env, "SELECT COUNT(*) FROM posts WHERE status = 'pending'"),
    postsPublished: await scalar(env, "SELECT COUNT(*) FROM posts WHERE status = 'published'"),
    postsRejected: await scalar(env, "SELECT COUNT(*) FROM posts WHERE status = 'rejected'"),
    missionsPending: await scalar(env, "SELECT COUNT(*) FROM missions WHERE status = 'pending'"),
    missionsApproved: await scalar(env, "SELECT COUNT(*) FROM missions WHERE status = 'approved'"),
    likesTotal: await scalar(env, 'SELECT COUNT(*) FROM post_likes'),
    completionsTotal: await scalar(env, "SELECT COUNT(*) FROM event_log WHERE type = 'complete'"),
    completionsToday: await scalar(
      env,
      "SELECT COUNT(*) FROM event_log WHERE type = 'complete' AND local_date = ?",
      today,
    ),
    sharesToday: await scalar(
      env,
      "SELECT COUNT(*) FROM posts WHERE local_date = ? AND status != 'rejected' AND device_id != 'guild-example'",
      today,
    ),
    participantsToday: await scalar(
      env,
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
    siteTz: siteTz(env),
  };
}

async function removePost(env, postId) {
  const row = await env.DB.prepare('SELECT * FROM posts WHERE id = ?').bind(postId).first();
  if (!row) throw new HttpError(404, 'POST_NOT_FOUND');
  await env.DB.batch([
    env.DB.prepare('DELETE FROM post_likes WHERE post_id = ?').bind(postId),
    env.DB.prepare('DELETE FROM posts WHERE id = ?').bind(postId),
  ]);
  if (row.image_path && row.image_path.startsWith('/uploads/')) {
    await env.UPLOADS.delete(row.image_path.slice('/uploads/'.length)).catch(() => {});
  }
  return row;
}

async function serveUpload(env, pathname) {
  const fileName = pathname.slice('/uploads/'.length);
  if (!/^[A-Za-z0-9-]+\.(jpg|png|webp)$/.test(fileName)) {
    return new Response('Not found', { status: 404 });
  }
  const object = await env.UPLOADS.getWithMetadata(fileName, 'arrayBuffer');
  const body = object?.value;
  if (!body) return new Response('Not found', { status: 404 });
  const headers = new Headers(corsHeaders(env));
  headers.set('Content-Type', object.metadata?.contentType || 'application/octet-stream');
  headers.set('Content-Length', String(body.byteLength));
  headers.set('Cache-Control', 'public, max-age=3600');
  headers.set('X-Content-Type-Options', 'nosniff');
  return new Response(body, { status: 200, headers });
}

async function handleApi(req, env, url) {
  const method = req.method || 'GET';
  const pathname = url.pathname;

  if (pathname === '/api/health' && method === 'GET') {
    return json(env, 200, {
      ok: true,
      name: 'todays-mission-worker',
      now: nowIso(),
      siteTz: siteTz(env),
    });
  }

  if (pathname === '/api/config' && method === 'GET') {
    return json(env, 200, {
      ok: true,
      publicUrl: env.PUBLIC_SITE_URL || null,
      lanUrls: [],
      siteTz: siteTz(env),
    });
  }

  if (pathname === '/api/missions' && method === 'GET') {
    return json(env, 200, { ok: true, missions: await listMissions(env) });
  }

  if (pathname === '/api/missions/mine' && method === 'GET') {
    const deviceId = readDeviceId(req, true);
    const { results } = await env.DB.prepare(
      `SELECT * FROM missions
       WHERE submitted_by = ? AND source = 'community'
       ORDER BY created_at DESC
       LIMIT 50`,
    )
      .bind(deviceId)
      .all();
    return json(env, 200, { ok: true, submissions: results.map(mapMission) });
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

    const pendingCount = await scalar(
      env,
      "SELECT COUNT(*) FROM missions WHERE submitted_by = ? AND status = 'pending'",
      deviceId,
    );
    if (pendingCount >= 5) throw new HttpError(429, 'TOO_MANY_PENDING');

    const id = `idea-${crypto.randomUUID()}`;
    const now = nowIso();
    await env.DB.prepare(
      `INSERT INTO missions
         (id, category, en, zh, hidden, status, source, submitted_by, created_at)
       VALUES (?, ?, ?, ?, 0, 'pending', 'community', ?, ?)`,
    )
      .bind(id, category, en, zh, deviceId, now)
      .run();
    await env.DB.prepare(
      `INSERT INTO event_log (device_id, type, mission_id, local_date, created_at)
       VALUES (?, 'submit', ?, ?, ?)`,
    )
      .bind(deviceId, id, localDate(env), now)
      .run();
    return json(env, 201, {
      ok: true,
      submission: { id, category, en, zh, status: 'pending', createdAt: now },
    });
  }

  if (pathname === '/api/posts' && method === 'GET') {
    const deviceId = readDeviceId(req);
    const filter = url.searchParams.get('filter') || 'all';
    if (!['all', 'featured', 'mine'].includes(filter)) {
      throw new HttpError(400, 'INVALID_FILTER');
    }
    if (filter === 'mine' && !deviceId) throw new HttpError(400, 'DEVICE_ID_REQUIRED');
    const posts = await queryPosts(env, {
      viewerDeviceId: deviceId,
      mine: filter === 'mine',
      featuredOnly: filter === 'featured',
    });
    const totalPublished = await scalar(
      env,
      "SELECT COUNT(*) FROM posts WHERE status = 'published'",
    );
    const totalFeatured = await scalar(
      env,
      "SELECT COUNT(*) FROM posts WHERE status = 'published' AND hidden = 1",
    );
    return json(env, 200, { ok: true, posts, totalPublished, totalFeatured });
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

    const missionRow = await env.DB.prepare(
      "SELECT * FROM missions WHERE id = ? AND status = 'approved'",
    )
      .bind(missionId)
      .first();
    if (!missionRow) throw new HttpError(404, 'MISSION_NOT_FOUND');

    const today = localDate(env);
    const existing = await env.DB.prepare(
      'SELECT id FROM posts WHERE device_id = ? AND local_date = ?',
    )
      .bind(deviceId, today)
      .first();
    if (existing) throw new HttpError(409, 'ALREADY_POSTED_TODAY');

    const id = `post-${crypto.randomUUID()}`;
    let imagePath = null;
    let uploadedKey = null;
    if (imageDataUrl) {
      const parsedImage = parseImageDataUrl(imageDataUrl);
      uploadedKey = `${id}.${parsedImage.ext}`;
      await env.UPLOADS.put(uploadedKey, parsedImage.bytes.buffer, {
        metadata: { contentType: parsedImage.mime },
      });
      imagePath = `/uploads/${uploadedKey}`;
    }

    const alias = `Anonymous #${String(Math.floor(Math.random() * 999) + 1).padStart(3, '0')}`;
    const now = nowIso();
    try {
      await env.DB.prepare(
        `INSERT INTO posts
           (id, device_id, alias, mission_id, mission_en, mission_zh, category, hidden,
            text, image_path, status, is_example, local_date, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', 0, ?, ?)`,
      )
        .bind(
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
        )
        .run();
    } catch (error) {
      if (uploadedKey) await env.UPLOADS.delete(uploadedKey).catch(() => {});
      if (String(error?.message || '').includes('UNIQUE')) {
        throw new HttpError(409, 'ALREADY_POSTED_TODAY');
      }
      throw error;
    }

    const row = await env.DB.prepare(
      'SELECT p.*, 0 AS like_count, 0 AS liked FROM posts p WHERE p.id = ?',
    )
      .bind(id)
      .first();
    return json(env, 201, {
      ok: true,
      post: mapPost(row, { ownerView: true }),
      moderation: 'pending',
    });
  }

  const likeMatch = /^\/api\/posts\/([^/]+)\/like$/.exec(pathname);
  if (likeMatch && method === 'POST') {
    const postId = decodeURIComponent(likeMatch[1]);
    const deviceId = readDeviceId(req, true);
    const post = await env.DB.prepare('SELECT * FROM posts WHERE id = ?').bind(postId).first();
    if (!post) throw new HttpError(404, 'POST_NOT_FOUND');
    if (post.status !== 'published') throw new HttpError(409, 'POST_NOT_PUBLISHED');

    const existing = await env.DB.prepare(
      'SELECT 1 AS n FROM post_likes WHERE post_id = ? AND device_id = ?',
    )
      .bind(postId, deviceId)
      .first();
    let liked;
    if (existing) {
      await env.DB.prepare('DELETE FROM post_likes WHERE post_id = ? AND device_id = ?')
        .bind(postId, deviceId)
        .run();
      liked = false;
    } else {
      await env.DB.prepare(
        'INSERT INTO post_likes (post_id, device_id, local_date, created_at) VALUES (?, ?, ?, ?)',
      )
        .bind(postId, deviceId, localDate(env), nowIso())
        .run();
      liked = true;
    }
    const likeCount = await scalar(
      env,
      'SELECT COUNT(*) FROM post_likes WHERE post_id = ?',
      postId,
    );
    return json(env, 200, { ok: true, liked, likeCount });
  }

  const postMatch = /^\/api\/posts\/([^/]+)$/.exec(pathname);
  if (postMatch && method === 'DELETE') {
    const postId = decodeURIComponent(postMatch[1]);
    const deviceId = readDeviceId(req, true);
    const post = await env.DB.prepare('SELECT device_id FROM posts WHERE id = ?')
      .bind(postId)
      .first();
    if (!post) throw new HttpError(404, 'POST_NOT_FOUND');
    if (post.device_id !== deviceId) throw new HttpError(403, 'NOT_YOUR_POST');
    await removePost(env, postId);
    return json(env, 200, { ok: true });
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
      const mission = await env.DB.prepare(
        "SELECT id FROM missions WHERE id = ? AND status = 'approved'",
      )
        .bind(missionId)
        .first();
      if (!mission) throw new HttpError(404, 'MISSION_NOT_FOUND');
    }
    await env.DB.prepare(
      `INSERT OR IGNORE INTO event_log (device_id, type, mission_id, local_date, created_at)
       VALUES (?, ?, ?, ?, ?)`,
    )
      .bind(deviceId, type, missionId, localDate(env), nowIso())
      .run();
    return json(env, 200, { ok: true });
  }

  if (pathname === '/api/admin/login' && method === 'POST') {
    if (!env.ADMIN_KEY) throw new HttpError(503, 'ADMIN_NOT_CONFIGURED');
    const body = await readJson(req);
    if (!(await safeEqual(body.key, env.ADMIN_KEY))) {
      throw new HttpError(401, 'INVALID_KEY');
    }
    return json(env, 200, { ok: true });
  }

  if (pathname.startsWith('/api/admin/')) {
    await requireAdmin(req, env);

    if (pathname === '/api/admin/overview' && method === 'GET') {
      return json(env, 200, { ok: true, overview: await adminOverview(env) });
    }

    if (pathname === '/api/admin/posts' && method === 'GET') {
      const status = url.searchParams.get('status') || 'all';
      return json(env, 200, { ok: true, posts: await adminPostRows(env, status) });
    }

    if (pathname === '/api/admin/missions' && method === 'GET') {
      const status = url.searchParams.get('status') || 'all';
      if (!['all', 'pending'].includes(status)) throw new HttpError(400, 'INVALID_STATUS');
      const { results } = await env.DB.prepare(
        status === 'pending'
          ? "SELECT * FROM missions WHERE status = 'pending' ORDER BY created_at DESC LIMIT 300"
          : `SELECT * FROM missions
             ORDER BY CASE status WHEN 'pending' THEN 0 WHEN 'approved' THEN 1 ELSE 2 END,
             created_at DESC LIMIT 400`,
      ).all();
      return json(env, 200, { ok: true, missions: results.map(mapMission) });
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
          await removePost(env, id);
          deleted += 1;
        } catch (error) {
          failed.push({ id, error: error.code || error.message || 'DELETE_FAILED' });
        }
      }
      return json(env, 200, { ok: true, deleted, failed });
    }

    const adminPostMatch = /^\/api\/admin\/posts\/([^/]+)$/.exec(pathname);
    if (adminPostMatch && method === 'PATCH') {
      const postId = decodeURIComponent(adminPostMatch[1]);
      const body = await readJson(req);
      const action = String(body.action || '');
      const existing = await env.DB.prepare('SELECT * FROM posts WHERE id = ?')
        .bind(postId)
        .first();
      if (!existing) throw new HttpError(404, 'POST_NOT_FOUND');

      if (action === 'approve' || action === 'reject') {
        const status = action === 'approve' ? 'published' : 'rejected';
        await env.DB.prepare('UPDATE posts SET status = ?, reviewed_at = ? WHERE id = ?')
          .bind(status, nowIso(), postId)
          .run();
        const row = await env.DB.prepare(
          `SELECT p.*,
            (SELECT COUNT(*) FROM post_likes l WHERE l.post_id = p.id) AS like_count
           FROM posts p WHERE p.id = ?`,
        )
          .bind(postId)
          .first();
        return json(env, 200, { ok: true, post: mapPost(row) });
      }
      if (action === 'delete') {
        await removePost(env, postId);
        return json(env, 200, { ok: true });
      }
      throw new HttpError(400, 'INVALID_ACTION');
    }

    const adminMissionMatch = /^\/api\/admin\/missions\/([^/]+)$/.exec(pathname);
    if (adminMissionMatch && method === 'PATCH') {
      const missionId = decodeURIComponent(adminMissionMatch[1]);
      const body = await readJson(req);
      const action = String(body.action || '');
      const existing = await env.DB.prepare('SELECT * FROM missions WHERE id = ?')
        .bind(missionId)
        .first();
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
        await env.DB.prepare(
          `UPDATE missions
           SET status = 'approved', category = ?, en = ?, zh = ?,
               hidden = ?, reviewed_at = ?
           WHERE id = ?`,
        )
          .bind(category, en, zh, category === 'ssr' ? 1 : 0, nowIso(), missionId)
          .run();
        const row = await env.DB.prepare('SELECT * FROM missions WHERE id = ?')
          .bind(missionId)
          .first();
        return json(env, 200, { ok: true, mission: mapMission(row) });
      }
      if (action === 'reject') {
        await env.DB.prepare(
          "UPDATE missions SET status = 'rejected', reviewed_at = ? WHERE id = ?",
        )
          .bind(nowIso(), missionId)
          .run();
        const row = await env.DB.prepare('SELECT * FROM missions WHERE id = ?')
          .bind(missionId)
          .first();
        return json(env, 200, { ok: true, mission: mapMission(row) });
      }
      throw new HttpError(400, 'INVALID_ACTION');
    }
  }

  throw new HttpError(404, 'NOT_FOUND');
}

export default {
  async fetch(req, env) {
    if (req.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders(env) });
    }

    let url;
    try {
      url = new URL(req.url);
    } catch {
      return fail(env, 400, 'BAD_REQUEST');
    }

    try {
      if (url.pathname.startsWith('/uploads/')) {
        return await serveUpload(env, url.pathname);
      }
      if (url.pathname.startsWith('/api/')) {
        return await handleApi(req, env, url);
      }
      if (url.pathname === '/' || url.pathname === '/health') {
        return json(env, 200, {
          ok: true,
          service: "Today's Mission API",
          health: '/api/health',
        });
      }
      throw new HttpError(404, 'NOT_FOUND');
    } catch (error) {
      if (error instanceof HttpError) {
        return fail(env, error.status, error.code);
      }
      console.error('[worker error]', error);
      return fail(env, 500, 'INTERNAL_ERROR');
    }
  },
};
