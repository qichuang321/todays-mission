import { brandMark } from './icons.js';
import { apiUrl, resolveImageUrl } from './core.js';

const sessionKey = 'tm.admin.key';
const state = {
  key: '',
  tab: 'posts',
  postStatus: 'all',
  missionStatus: 'pending',
  overview: null,
  posts: [],
  missions: [],
  selectedPosts: new Set(),
  loading: false,
};

const categoryLabels = {
  social: 'Social Connection',
  personal: 'Personal Happiness',
  kindness: 'Kindness',
  ssr: 'Hidden Mission',
};

function $(id) {
  return document.getElementById(id);
}

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function formatDateTime(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('en', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(date);
}

function toast(message, tone = 'success') {
  const stack = $('admin-toast-stack');
  if (!stack) return;
  const element = document.createElement('div');
  element.className = `admin-toast${tone === 'error' ? ' admin-toast--error' : ''}`;
  element.textContent = message;
  stack.appendChild(element);
  setTimeout(() => element.remove(), 4200);
}

function setLoading(loading) {
  state.loading = loading;
  const loadingElement = $('admin-loading');
  if (loadingElement) loadingElement.hidden = !loading;
  ['admin-refresh', 'admin-refresh-main'].forEach((id) => {
    const button = $(id);
    if (button) button.disabled = loading;
  });
  syncBulkToolbar();
}

function showLogin(message = '') {
  state.key = '';
  try {
    sessionStorage.removeItem(sessionKey);
  } catch {
    /* storage unavailable */
  }
  $('admin-login').hidden = false;
  $('admin-app').hidden = true;
  $('admin-session-actions').hidden = true;
  const error = $('admin-login-error');
  if (error) {
    error.hidden = !message;
    error.textContent = message;
  }
  document.title = "Guild Steward — Today's Mission";
  setTimeout(() => $('admin-key')?.focus(), 60);
}

function showApp() {
  $('admin-login').hidden = true;
  $('admin-app').hidden = false;
  $('admin-session-actions').hidden = false;
  document.title = "Moderation desk — Today's Mission";
}

async function adminRequest(path, { method = 'GET', body } = {}) {
  const headers = new Headers({ 'x-admin-key': state.key });
  if (body !== undefined) headers.set('content-type', 'application/json');
  let response;
  try {
    response = await fetch(apiUrl(path), {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: 'no-store',
    });
  } catch {
    const error = new Error('NETWORK_ERROR');
    error.code = 'NETWORK_ERROR';
    error.status = 0;
    throw error;
  }
  let data = {};
  try {
    data = await response.json();
  } catch {
    /* empty or non-json response */
  }
  if (!response.ok) {
    const error = new Error(data.message || data.error || 'REQUEST_FAILED');
    error.code = data.error || 'REQUEST_FAILED';
    error.status = response.status;
    throw error;
  }
  return data;
}

function handleRequestError(error) {
  if (error?.status === 401) {
    showLogin('Your session is not valid. Enter the admin key again.');
    return;
  }
  if (error?.code === 'NETWORK_ERROR') {
    toast('Could not reach the server. Check the connection and try again.', 'error');
    return;
  }
  toast(error?.message || 'The request could not be completed.', 'error');
}

function statusChip(status) {
  return `<span class="chip chip--${escapeHtml(status)}">${escapeHtml(status)}</span>`;
}

function renderOverview() {
  const overview = state.overview;
  if (!overview) return;
  $('admin-today').textContent = `Today · ${overview.today} · ${overview.siteTz}`;
  const stats = [
    {
      label: 'Pending posts',
      value: overview.postsPending,
      note: 'waiting for review',
      warn: overview.postsPending > 0,
    },
    {
      label: 'Pending ideas',
      value: overview.missionsPending,
      note: 'mission suggestions',
      warn: overview.missionsPending > 0,
    },
    { label: 'Published moments', value: overview.postsPublished, note: 'visible on the board' },
    { label: 'Likes', value: overview.likesTotal, note: 'all time' },
    { label: 'Quests completed', value: overview.completionsTotal, note: 'all time' },
    { label: 'Completed today', value: overview.completionsToday, note: 'anonymous events' },
    { label: 'Shares today', value: overview.sharesToday, note: 'new moments' },
    { label: 'Participants today', value: overview.participantsToday, note: 'active devices' },
  ];
  $('admin-stats').innerHTML = stats
    .map(
      (stat) => `<div class="stat-card${stat.warn ? ' stat-card--warn' : ''}">
        <span class="stat-card__label">${escapeHtml(stat.label)}</span>
        <span class="stat-card__value">${Number(stat.value) || 0}</span>
        <span class="stat-card__note">${escapeHtml(stat.note)}</span>
      </div>`,
    )
    .join('');
}

function syncToolbar() {
  document.querySelectorAll('[data-admin-tab]').forEach((button) => {
    const active = button.getAttribute('data-admin-tab') === state.tab;
    button.classList.toggle('is-active', active);
    button.setAttribute('aria-selected', active ? 'true' : 'false');
  });
  $('admin-post-filters').hidden = state.tab !== 'posts';
  $('admin-mission-filters').hidden = state.tab !== 'missions';
  document.querySelectorAll('[data-post-status]').forEach((button) => {
    button.classList.toggle('is-active', button.getAttribute('data-post-status') === state.postStatus);
  });
  document.querySelectorAll('[data-mission-status]').forEach((button) => {
    button.classList.toggle(
      'is-active',
      button.getAttribute('data-mission-status') === state.missionStatus,
    );
  });
}

function queueEmpty(title, text) {
  return `<div class="queue-empty">
    <span class="queue-empty__mark" aria-hidden="true">✦</span>
    <h2>${escapeHtml(title)}</h2>
    <p>${escapeHtml(text)}</p>
  </div>`;
}

function renderPostModeration(post) {
  const image = resolveImageUrl(post.imageUrl);
  const mission = post.missionEn || post.missionZh || 'Mission';
  const selected = state.selectedPosts.has(post.id);
  const actions = [];
  if (post.status !== 'published') {
    actions.push(
      `<button class="admin-btn admin-btn--primary admin-btn--small" type="button"
        data-admin-action="approve-post" data-id="${escapeHtml(post.id)}">Approve</button>`,
    );
  }
  if (post.status !== 'rejected') {
    actions.push(
      `<button class="admin-btn admin-btn--ghost admin-btn--small" type="button"
        data-admin-action="reject-post" data-id="${escapeHtml(post.id)}">${
          post.status === 'published' ? 'Unpublish' : 'Reject'
        }</button>`,
    );
  }
  actions.push(
    `<button class="admin-btn admin-btn--danger admin-btn--small" type="button"
      data-admin-action="delete-post" data-id="${escapeHtml(post.id)}">Delete</button>`,
  );

  return `<article class="mod-card${post.hidden ? ' is-ssr' : ''}${selected ? ' is-selected' : ''}">
    <div class="mod-card__head">
      <label class="mod-select">
        <input type="checkbox" data-select-post="${escapeHtml(post.id)}" ${
          selected ? 'checked' : ''
        } aria-label="Select post for bulk deletion">
      </label>
      ${statusChip(post.status)}
      <span class="chip chip--category">${escapeHtml(categoryLabels[post.category] || post.category)}</span>
      ${post.hidden ? '<span class="chip chip--ssr">SSR</span>' : ''}
      ${post.isExample ? '<span class="chip chip--example">Guild example</span>' : ''}
      <span class="mod-card__meta">${escapeHtml(post.alias)} · ${escapeHtml(
        formatDateTime(post.createdAt),
      )} · ${Number(post.likeCount) || 0} likes</span>
    </div>
    <p class="mod-card__mission">${escapeHtml(mission)}</p>
    <div class="mod-card__body${image ? '' : ' mod-card__body--text'}">
      <p class="mod-card__text">${escapeHtml(post.text)}</p>
      ${image ? `<img src="${escapeHtml(image)}" alt="Community post image" loading="lazy">` : ''}
    </div>
    <div class="mod-card__actions">${actions.join('')}</div>
  </article>`;
}

function selectedPostIds() {
  return state.posts.filter((post) => state.selectedPosts.has(post.id)).map((post) => post.id);
}

function syncBulkToolbar() {
  const ids = selectedPostIds();
  const button = $('admin-bulk-delete');
  const selectAll = $('admin-select-all-posts');
  if (button) {
    button.disabled = ids.length === 0 || state.loading;
    button.textContent = ids.length ? `Delete selected (${ids.length})` : 'Delete selected';
  }
  if (selectAll) {
    selectAll.checked = state.posts.length > 0 && ids.length === state.posts.length;
    selectAll.indeterminate = ids.length > 0 && ids.length < state.posts.length;
  }
}

function renderPosts() {
  const panel = $('admin-panel');
  if (!panel) return;
  if (!state.posts.length) {
    panel.innerHTML = queueEmpty(
      state.postStatus === 'pending' ? 'The review queue is clear.' : 'No posts in this view.',
      state.postStatus === 'pending'
        ? 'New anonymous moments will wait here until the Guild approves them.'
        : 'Try another filter or check back after someone shares a moment.',
    );
    return;
  }
  panel.innerHTML = `<div class="queue-toolbar">
      <label class="queue-toolbar__check">
        <input type="checkbox" id="admin-select-all-posts">
        <span>Select all posts in this view</span>
      </label>
      <button class="admin-btn admin-btn--danger admin-btn--small" id="admin-bulk-delete" type="button" disabled>
        Delete selected
      </button>
    </div>
    <div class="queue-list">${state.posts.map(renderPostModeration).join('')}</div>`;
  syncBulkToolbar();
}

function renderMissionIdeaBlocks(mission) {
  return `<div class="mod-card__body mod-card__body--text">
    <div>
      ${
        mission.en
          ? `<div class="mod-card__idea">
              <span class="mod-card__idea-label">English</span>
              <p>${escapeHtml(mission.en)}</p>
            </div>`
          : ''
      }
      ${
        mission.zh
          ? `<div class="mod-card__idea">
              <span class="mod-card__idea-label">中文</span>
              <p>${escapeHtml(mission.zh)}</p>
            </div>`
          : ''
      }
    </div>
  </div>`;
}

function renderMissionEditor(mission) {
  const categories = ['social', 'personal', 'kindness'];
  return `<form class="mission-edit" data-mission-id="${escapeHtml(mission.id)}">
    <div class="mission-edit__grid">
      <label>
        Category
        <select name="category">
          ${categories
            .map(
              (category) =>
                `<option value="${category}"${
                  mission.category === category ? ' selected' : ''
                }>${escapeHtml(categoryLabels[category])}</option>`,
            )
            .join('')}
        </select>
      </label>
      <label>
        Mission · English
        <textarea name="en" maxlength="180">${escapeHtml(mission.en || '')}</textarea>
      </label>
      <label>
        Mission · 中文
        <textarea name="zh" maxlength="180">${escapeHtml(mission.zh || '')}</textarea>
      </label>
    </div>
    <div class="mission-edit__actions">
      <button class="admin-btn admin-btn--primary admin-btn--small" type="submit">
        Approve &amp; add to pool
      </button>
      <button class="admin-btn admin-btn--danger admin-btn--small" type="button"
        data-admin-action="reject-mission" data-id="${escapeHtml(mission.id)}">Reject</button>
    </div>
  </form>`;
}

function renderMissionCard(mission) {
  const pending = mission.status === 'pending';
  const canRemove = !pending && mission.source === 'community' && mission.status === 'approved';
  return `<article class="mod-card${mission.hidden ? ' is-ssr' : ''}">
    <div class="mod-card__head">
      ${statusChip(mission.status)}
      <span class="chip chip--category">${escapeHtml(
        categoryLabels[mission.category] || mission.category,
      )}</span>
      ${mission.hidden ? '<span class="chip chip--ssr">SSR</span>' : ''}
      <span class="chip">${mission.source === 'community' ? 'Community idea' : 'Initial pool'}</span>
      <span class="mod-card__meta">${escapeHtml(formatDateTime(mission.createdAt))}</span>
    </div>
    ${pending ? renderMissionEditor(mission) : renderMissionIdeaBlocks(mission)}
    ${
      canRemove
        ? `<div class="mod-card__actions">
            <button class="admin-btn admin-btn--danger admin-btn--small" type="button"
              data-admin-action="reject-mission" data-id="${escapeHtml(mission.id)}">Remove from pool</button>
          </div>`
        : ''
    }
  </article>`;
}

function renderMissions() {
  const panel = $('admin-panel');
  if (!panel) return;
  if (!state.missions.length) {
    panel.innerHTML = queueEmpty(
      state.missionStatus === 'pending' ? 'No mission ideas are waiting.' : 'No mission ideas yet.',
      state.missionStatus === 'pending'
        ? 'When someone sends a quest idea, it will appear here for a quick review.'
        : 'Approved and original missions will be listed here.',
    );
    return;
  }
  panel.innerHTML = `<div class="queue-list">${state.missions.map(renderMissionCard).join('')}</div>`;
}

function renderPanel() {
  syncToolbar();
  if (state.tab === 'posts') renderPosts();
  else renderMissions();
}

async function loadPosts() {
  const data = await adminRequest(
    `/api/admin/posts?status=${encodeURIComponent(state.postStatus)}`,
  );
  state.posts = Array.isArray(data.posts) ? data.posts : [];
}

async function loadMissions() {
  const data = await adminRequest(
    `/api/admin/missions?status=${encodeURIComponent(state.missionStatus)}`,
  );
  state.missions = Array.isArray(data.missions) ? data.missions : [];
}

async function refreshAll({ silent = false } = {}) {
  if (!state.key) return;
  setLoading(true);
  try {
    const [overviewData, postsData, missionsData] = await Promise.all([
      adminRequest('/api/admin/overview'),
      adminRequest(`/api/admin/posts?status=${encodeURIComponent(state.postStatus)}`),
      adminRequest(`/api/admin/missions?status=${encodeURIComponent(state.missionStatus)}`),
    ]);
    state.overview = overviewData.overview;
    state.posts = Array.isArray(postsData.posts) ? postsData.posts : [];
    state.missions = Array.isArray(missionsData.missions) ? missionsData.missions : [];
    state.selectedPosts.clear();
    renderOverview();
    renderPanel();
    if (!silent) toast('Queue refreshed.');
  } catch (error) {
    handleRequestError(error);
  } finally {
    setLoading(false);
  }
}

async function performBulkDelete() {
  const ids = selectedPostIds();
  if (!ids.length) return;
  const confirmed = window.confirm(
    `Delete ${ids.length} selected post${ids.length === 1 ? '' : 's'} permanently? Their images and likes will also be removed.`,
  );
  if (!confirmed) return;
  setLoading(true);
  try {
    const result = await adminRequest('/api/admin/posts/bulk-delete', {
      method: 'POST',
      body: { ids },
    });
    const failed = Array.isArray(result.failed) ? result.failed.length : 0;
    if (failed) {
      toast(`Deleted ${result.deleted} post(s); ${failed} could not be deleted.`, 'error');
    } else {
      toast(`Deleted ${result.deleted} post(s) permanently.`);
    }
    state.selectedPosts.clear();
    await refreshAll({ silent: true });
  } catch (error) {
    handleRequestError(error);
  } finally {
    setLoading(false);
  }
}

async function performPostAction(action, postId) {
  if (action === 'delete-post') {
    const confirmed = window.confirm(
      'Delete this post permanently? This also removes its image and likes.',
    );
    if (!confirmed) return;
  }
  const endpointAction =
    action === 'approve-post' ? 'approve' : action === 'reject-post' ? 'reject' : 'delete';
  try {
    await adminRequest(`/api/admin/posts/${encodeURIComponent(postId)}`, {
      method: 'PATCH',
      body: { action: endpointAction },
    });
    const message = {
      approve: 'Post approved and published.',
      reject: 'Post moved out of the public board.',
      delete: 'Post deleted permanently.',
    }[endpointAction];
    toast(message);
    await refreshAll({ silent: true });
  } catch (error) {
    handleRequestError(error);
  }
}

async function performMissionReject(missionId) {
  const confirmed = window.confirm(
    'Mark this mission idea as rejected? It will not be drawn from the pool.',
  );
  if (!confirmed) return;
  try {
    await adminRequest(`/api/admin/missions/${encodeURIComponent(missionId)}`, {
      method: 'PATCH',
      body: { action: 'reject' },
    });
    toast('Mission idea rejected.');
    await refreshAll({ silent: true });
  } catch (error) {
    handleRequestError(error);
  }
}

async function approveMissionFromForm(form) {
  const missionId = form.getAttribute('data-mission-id');
  const formData = new FormData(form);
  const category = String(formData.get('category') || '');
  const en = String(formData.get('en') || '').trim();
  const zh = String(formData.get('zh') || '').trim();
  if ((en + zh).replace(/\s/g, '').length < 6) {
    toast('Keep at least 6 characters before approving.', 'error');
    return;
  }
  try {
    await adminRequest(`/api/admin/missions/${encodeURIComponent(missionId)}`, {
      method: 'PATCH',
      body: { action: 'approve', category, en, zh },
    });
    toast('Mission approved and added to the pool.');
    await refreshAll({ silent: true });
  } catch (error) {
    handleRequestError(error);
  }
}

async function submitLogin(key) {
  const trimmed = key.trim();
  if (!trimmed) {
    const error = $('admin-login-error');
    if (error) {
      error.hidden = false;
      error.textContent = 'Enter the admin key.';
    }
    return;
  }
  const submitButton = $('admin-login-form')?.querySelector('button[type="submit"]');
  if (submitButton) submitButton.disabled = true;
  try {
    state.key = trimmed;
    await adminRequest('/api/admin/overview');
    try {
      sessionStorage.setItem(sessionKey, state.key);
    } catch {
      /* session storage unavailable */
    }
    showApp();
    await refreshAll({ silent: true });
  } catch (error) {
    state.key = '';
    const errorElement = $('admin-login-error');
    if (errorElement) {
      errorElement.hidden = false;
      errorElement.textContent =
        error?.status === 401
          ? 'That key was not recognised. Check data/admin-key.txt on the server.'
          : error?.code === 'NETWORK_ERROR'
            ? 'Could not reach the server. Try again.'
            : 'The login could not be completed.';
    }
  } finally {
    if (submitButton) submitButton.disabled = false;
  }
}

async function boot() {
  const mark = $('admin-brand-mark');
  if (mark) mark.innerHTML = brandMark();

  const savedKey = (() => {
    try {
      return sessionStorage.getItem(sessionKey) || '';
    } catch {
      return '';
    }
  })();

  if (!savedKey) {
    showLogin();
  } else {
    state.key = savedKey;
    try {
      const overviewData = await adminRequest('/api/admin/overview');
      state.overview = overviewData.overview;
      showApp();
      await refreshAll({ silent: true });
    } catch (error) {
      if (error?.status === 401) showLogin('Your saved session is no longer valid. Enter the key again.');
      else showLogin('Could not reach the server. Check the connection and try again.');
    }
  }
}

function initAdmin() {
  $('admin-login-form')?.addEventListener('submit', (event) => {
    event.preventDefault();
    submitLogin($('admin-key')?.value || '');
  });

  $('admin-logout')?.addEventListener('click', () => showLogin());

  ['admin-refresh', 'admin-refresh-main'].forEach((id) => {
    $(id)?.addEventListener('click', () => refreshAll());
  });

  document.addEventListener('click', (event) => {
    const target = event.target instanceof Element ? event.target : null;
    if (!target) return;

    const tab = target.closest('[data-admin-tab]');
    if (tab) {
      state.tab = tab.getAttribute('data-admin-tab') || 'posts';
      state.selectedPosts.clear();
      renderPanel();
      return;
    }

    const postStatus = target.closest('[data-post-status]');
    if (postStatus) {
      state.postStatus = postStatus.getAttribute('data-post-status') || 'pending';
      state.selectedPosts.clear();
      syncToolbar();
      setLoading(true);
      loadPosts()
        .then(() => renderPanel())
        .catch(handleRequestError)
        .finally(() => setLoading(false));
      return;
    }

    const missionStatus = target.closest('[data-mission-status]');
    if (missionStatus) {
      state.missionStatus = missionStatus.getAttribute('data-mission-status') || 'pending';
      state.selectedPosts.clear();
      syncToolbar();
      setLoading(true);
      loadMissions()
        .then(() => renderPanel())
        .catch(handleRequestError)
        .finally(() => setLoading(false));
      return;
    }

    if (target.closest('#admin-bulk-delete')) {
      performBulkDelete();
      return;
    }

    const actionButton = target.closest('[data-admin-action]');
    if (actionButton) {
      const action = actionButton.getAttribute('data-admin-action') || '';
      const id = actionButton.getAttribute('data-id') || '';
      if (action.endsWith('-post')) performPostAction(action, id);
      else if (action === 'reject-mission') performMissionReject(id);
    }
  });

  document.addEventListener('change', (event) => {
    const target = event.target;
    if (!(target instanceof HTMLInputElement)) return;

    if (target.id === 'admin-select-all-posts') {
      for (const post of state.posts) {
        if (target.checked) state.selectedPosts.add(post.id);
        else state.selectedPosts.delete(post.id);
      }
      document.querySelectorAll('[data-select-post]').forEach((checkbox) => {
        checkbox.checked = target.checked;
        checkbox.closest('.mod-card')?.classList.toggle('is-selected', target.checked);
      });
      syncBulkToolbar();
      return;
    }

    if (target.matches('[data-select-post]')) {
      const id = target.getAttribute('data-select-post') || '';
      if (target.checked) state.selectedPosts.add(id);
      else state.selectedPosts.delete(id);
      target.closest('.mod-card')?.classList.toggle('is-selected', target.checked);
      syncBulkToolbar();
    }
  });

  document.addEventListener('submit', (event) => {
    const form = event.target;
    if (!(form instanceof HTMLFormElement)) return;
    if (form.matches('.mission-edit')) {
      event.preventDefault();
      approveMissionFromForm(form);
    }
  });

  boot();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initAdmin, { once: true });
} else {
  initAdmin();
}
