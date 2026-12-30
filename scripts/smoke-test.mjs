/**
 * End-to-end API smoke test. Starts an isolated server with a temporary data
 * directory so the real project data is never touched.
 *
 * Usage: npm test  (or node scripts/smoke-test.mjs)
 */
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';

const root = path.resolve(import.meta.dirname, '..');
const dataDir = mkdtempSync(path.join(tmpdir(), 'todays-mission-test-'));
const adminKey = 'smoke-test-admin-key';
let child;
let baseUrl;
let output = '';

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function startServer() {
  child = spawn(process.execPath, [path.join(root, 'server.js')], {
    cwd: root,
    env: {
      ...process.env,
      DATA_DIR: dataDir,
      HOST: '127.0.0.1',
      PORT: '0',
      ADMIN_KEY: adminKey,
      SITE_TZ: 'Asia/Shanghai',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stdout.setEncoding('utf8');
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', (chunk) => {
    output += chunk;
  });
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(
      () => reject(new Error(`Server did not start in time.\n${output}`)),
      12000,
    );
    child.stdout.on('data', (chunk) => {
      output += chunk;
      const match = /Local site : http:\/\/localhost:(\d+)/.exec(output);
      if (match) {
        clearTimeout(timeout);
        baseUrl = `http://127.0.0.1:${match[1]}`;
        resolve();
      }
    });
    child.on('exit', (code) => {
      clearTimeout(timeout);
      reject(new Error(`Server exited before ready (code ${code}).\n${output}`));
    });
  });
}

async function request(pathname, { method = 'GET', body, device, admin } = {}) {
  const headers = {};
  if (device) headers['x-device-id'] = device;
  if (admin) headers['x-admin-key'] = admin;
  if (body !== undefined) headers['content-type'] = 'application/json';
  const response = await fetch(`${baseUrl}${pathname}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let data = {};
  try {
    data = await response.json();
  } catch {
    /* empty response */
  }
  return { status: response.status, data };
}

async function main() {
  await startServer();

  const tests = [];
  const check = (name, condition, details) => {
    tests.push({ name, ok: Boolean(condition), details });
    if (!condition) console.error(`✗ ${name}`, details ?? '');
    else console.log(`✓ ${name}`);
  };

  let response = await request('/api/health');
  check('health endpoint responds', response.status === 200 && response.data.ok === true, response.data);

  response = await request('/api/missions');
  check('seed mission pool has 35 approved quests', response.status === 200 && response.data.missions.length === 35, {
    count: response.data.missions?.length,
  });

  response = await request('/api/posts?filter=all');
  check(
    'community seed contains four published moments and one SSR feature',
    response.status === 200 && response.data.totalPublished === 4 && response.data.totalFeatured === 1,
    { totalPublished: response.data.totalPublished, totalFeatured: response.data.totalFeatured },
  );

  const deviceA = 'smoke-device-a-0123456789';
  const deviceB = 'smoke-device-b-0123456789';
  const postBody = {
    missionId: 'social-01',
    text: 'A smoke-test moment for the community board.',
  };
  response = await request('/api/posts', { method: 'POST', device: deviceA, body: postBody });
  check('anonymous post enters the pending queue', response.status === 201 && response.data.post?.status === 'pending', response.data);
  const postId = response.data.post?.id;

  response = await request('/api/posts', { method: 'POST', device: deviceA, body: postBody });
  check(
    'the same browser can post more than once in a day',
    response.status === 201 && response.data.post?.status === 'pending',
    response.data,
  );
  const secondPostId = response.data.post?.id;
  response = await request(`/api/posts/${secondPostId}`, { method: 'DELETE', device: deviceA });
  check('extra post can be removed by its author', response.status === 200, response.data);

  response = await request('/api/admin/overview');
  check('admin overview requires a key', response.status === 401, response.data);

  response = await request('/api/admin/login', { method: 'POST', body: { key: 'not-the-key' } });
  check('wrong admin key is rejected', response.status === 401, response.data);

  response = await request('/api/admin/login', { method: 'POST', body: { key: adminKey } });
  check('admin login accepts the configured key', response.status === 200 && response.data.ok === true, response.data);

  response = await request('/api/admin/overview', { admin: adminKey });
  check('overview counts the pending post', response.data.overview?.postsPending === 1, response.data.overview);

  response = await request(`/api/admin/posts/${postId}`, {
    method: 'PATCH',
    admin: adminKey,
    body: { action: 'approve' },
  });
  check('admin can publish a pending post', response.status === 200 && response.data.post?.status === 'published', response.data);

  response = await request('/api/posts?filter=all');
  check('published post appears on the public board', response.data.totalPublished === 5, {
    totalPublished: response.data.totalPublished,
  });

  response = await request(`/api/posts/${postId}/like`, { method: 'POST', device: deviceB });
  check('a visitor can like a post', response.status === 200 && response.data.liked === true && response.data.likeCount === 1, response.data);

  response = await request(`/api/posts/${postId}/like`, { method: 'POST', device: deviceB });
  check('the same visitor can undo a like', response.status === 200 && response.data.liked === false && response.data.likeCount === 0, response.data);

  response = await request(`/api/posts/${postId}`, { method: 'DELETE', device: deviceB });
  check('another device cannot delete the post', response.status === 403 && response.data.error === 'NOT_YOUR_POST', response.data);

  response = await request(`/api/posts/${postId}`, { method: 'DELETE', device: deviceA });
  check('the author can delete the post', response.status === 200, response.data);

  const postOne = await request('/api/posts', {
    method: 'POST',
    device: deviceA,
    body: { missionId: 'social-01', text: 'Bulk delete example one.' },
  });
  const postTwo = await request('/api/posts', {
    method: 'POST',
    device: 'smoke-device-c-0123456789',
    body: { missionId: 'kindness-01', text: 'Bulk delete example two.' },
  });
  response = await request('/api/admin/posts/bulk-delete', {
    method: 'POST',
    admin: adminKey,
    body: { ids: [postOne.data.post?.id, postTwo.data.post?.id] },
  });
  check(
    'admin can bulk delete posts',
    response.status === 200 && response.data.deleted === 2 && response.data.failed?.length === 0,
    response.data,
  );

  response = await request('/api/admin/posts?status=all', { admin: adminKey });
  check(
    'bulk deleted posts are gone from the admin list',
    !response.data.posts?.some(
      (post) => post.id === postOne.data.post?.id || post.id === postTwo.data.post?.id,
    ),
    { count: response.data.posts?.length },
  );

  const idea = {
    category: 'kindness',
    en: 'Write a short thank-you note to someone who helped you this week.',
    zh: '给这周帮助过你的人写一张短短的感谢便签。',
  };
  response = await request('/api/missions/submit', { method: 'POST', device: deviceA, body: idea });
  check('mission suggestion enters the pending queue', response.status === 201 && response.data.submission?.status === 'pending', response.data);
  const ideaId = response.data.submission?.id;

  response = await request('/api/admin/missions?status=pending', { admin: adminKey });
  check('admin can see the pending mission idea', response.data.missions?.some((mission) => mission.id === ideaId), {
    count: response.data.missions?.length,
  });

  response = await request(`/api/admin/missions/${ideaId}`, {
    method: 'PATCH',
    admin: adminKey,
    body: { action: 'approve', ...idea },
  });
  check('admin can approve a mission idea', response.status === 200 && response.data.mission?.status === 'approved', response.data);

  response = await request('/api/missions');
  check('approved idea joins the public mission pool', response.data.missions?.length === 36, {
    count: response.data.missions?.length,
  });

  const failed = tests.filter((test) => !test.ok);
  console.log(`\n${tests.length - failed.length}/${tests.length} checks passed.`);
  if (failed.length) process.exitCode = 1;
  await wait(50);
}

try {
  await main();
} catch (error) {
  console.error(error);
  process.exitCode = 1;
} finally {
  if (child && !child.killed) {
    child.kill();
  }
  await wait(150);
  try {
    child?.kill('SIGKILL');
  } catch {
    /* already gone */
  }
  try {
    rmSync(dataDir, { recursive: true, force: true });
  } catch {
    /* temp cleanup */
  }
}
