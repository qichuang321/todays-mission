import { t, detectLanguage, setLanguage } from './i18n.js';
import { icon, brandMark } from './icons.js';
import {
  storage,
  api,
  getDeviceId,
  localDateString,
  formatLongDate,
  formatPostTime,
  escapeHtml,
  resolveImageUrl,
  frontendBaseUrl,
  prepareImage,
  prefersReducedMotion,
} from './core.js';

const KEYS = {
  today: 'tm.today.v1',
  log: 'tm.log.v1',
  recent: 'tm.recent.v1',
};

const ROUTE_META = {
  '/': { name: 'draw', nav: 'draw', title: 'page.draw.title' },
  '/community': { name: 'community', nav: 'community', title: 'page.community.title' },
  '/submit': { name: 'submit', nav: 'submit', title: 'page.submit.title' },
  '/log': { name: 'log', nav: 'log', title: 'page.log.title' },
  '/poster': { name: 'poster', nav: 'poster', title: 'page.poster.title' },
};

let lastRenderedLocation = '';

function normalizeRoutePath(value) {
  const path = String(value || '')
    .split('?')[0]
    .replace(/\/+$/, '');
  return path || '/';
}

function prepareRouteLocation() {
  if (location.hash) return;
  const legacy = normalizeRoutePath(location.pathname);
  if (legacy !== '/' && ROUTE_META[legacy]) {
    history.replaceState(null, '', `#${legacy}`);
  }
}

function currentRoutePath() {
  if (location.hash) {
    return normalizeRoutePath(location.hash.replace(/^#/, ''));
  }
  const legacy = normalizeRoutePath(location.pathname);
  return legacy === '/' ? '/' : ROUTE_META[legacy] ? legacy : '/';
}

const state = {
  lang: 'en',
  route: '/',
  missions: [],
  missionsError: null,
  today: null,
  log: [],
  recent: [],
  drawing: false,
  feedFilter: 'all',
  feedPosts: [],
  feedLoading: false,
  feedError: null,
  feedSeq: 0,
  totalPublished: 0,
  totalFeatured: 0,
  mineSubmissions: [],
  mineLoading: true,
  mineError: false,
  mineSeq: 0,
  composeImage: null,
  posterUrl: '',
  config: null,
};

let missionsPromise = null;
let activeConfirm = null;

function $(id) {
  return document.getElementById(id);
}

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function missionTextPair(mission = {}) {
  const en = typeof mission.en === 'string' ? mission.en : '';
  const zh = typeof mission.zh === 'string' ? mission.zh : '';
  if (state.lang === 'zh') {
    return { primary: zh || en, secondary: en && zh ? en : '' };
  }
  return { primary: en || zh, secondary: zh && en ? zh : '' };
}

function missionSnapshot(mission) {
  return {
    id: mission.id,
    category: mission.category,
    en: mission.en || '',
    zh: mission.zh || '',
    hidden: Boolean(mission.hidden || mission.category === 'ssr'),
  };
}

function categoryLabel(category) {
  return t(`category.${category in { social: 1, personal: 1, kindness: 1, ssr: 1 } ? category : 'personal'}`);
}

function categoryIcon(category) {
  if (category === 'social') return 'chat';
  if (category === 'kindness') return 'heart';
  if (category === 'ssr') return 'starFilled';
  return 'sun';
}

function categoryPill(category) {
  return `<span class="category-pill">${icon(categoryIcon(category))} ${escapeHtml(categoryLabel(category))}</span>`;
}

function readToday() {
  const saved = storage.get(KEYS.today);
  if (!saved || typeof saved !== 'object' || !saved.mission || typeof saved.mission.id !== 'string') {
    return null;
  }
  if (saved.date !== localDateString()) {
    storage.remove(KEYS.today);
    return null;
  }
  return saved;
}

function readLog() {
  const saved = storage.get(KEYS.log, []);
  if (!Array.isArray(saved)) return [];
  return saved
    .filter(
      (entry) =>
        entry &&
        typeof entry.date === 'string' &&
        typeof entry.missionId === 'string' &&
        typeof entry.en === 'string' &&
        typeof entry.zh === 'string',
    )
    .map((entry) => ({
      date: entry.date,
      missionId: entry.missionId,
      category: entry.category || 'personal',
      en: entry.en,
      zh: entry.zh,
      hidden: Boolean(entry.hidden),
      completedAt: entry.completedAt || `${entry.date}T12:00:00.000Z`,
    }));
}

function readRecent() {
  const saved = storage.get(KEYS.recent, []);
  return Array.isArray(saved) ? saved.filter((id) => typeof id === 'string').slice(-12) : [];
}

function saveToday(today) {
  state.today = today || null;
  if (today) storage.set(KEYS.today, today);
  else storage.remove(KEYS.today);
}

function saveRecent(id) {
  const next = state.recent.filter((item) => item !== id);
  next.push(id);
  state.recent = next.slice(-12);
  storage.set(KEYS.recent, state.recent);
}

function addLogEntry(today) {
  const entry = {
    date: today.date,
    missionId: today.mission.id,
    category: today.mission.category,
    en: today.mission.en || '',
    zh: today.mission.zh || '',
    hidden: Boolean(today.mission.hidden),
    completedAt: today.completedAt || new Date().toISOString(),
  };
  const log = state.log.filter(
    (item) => !(item.date === entry.date && item.missionId === entry.missionId),
  );
  log.push(entry);
  state.log = log;
  storage.set(KEYS.log, log);
}

function applyStaticI18n() {
  document.documentElement.lang = state.lang === 'zh' ? 'zh-CN' : 'en';
  document.querySelectorAll('[data-i18n]').forEach((element) => {
    const key = element.getAttribute('data-i18n');
    if (key) element.textContent = t(key);
  });
  document.querySelectorAll('[data-i18n-attr]').forEach((element) => {
    const pairs = element.getAttribute('data-i18n-attr')?.split(',') || [];
    for (const pair of pairs) {
      const [attribute, key] = pair.split(':').map((part) => part.trim());
      if (attribute && key) element.setAttribute(attribute, t(key));
    }
  });
  document.querySelectorAll('[data-lang-label]').forEach((element) => {
    element.classList.toggle('is-current', element.getAttribute('data-lang-label') === state.lang);
  });
  $('lang-toggle')?.setAttribute('aria-label', t('language.aria'));
}

function applyStaticIcons() {
  document.querySelectorAll('[data-icon]').forEach((element) => {
    const name = element.getAttribute('data-icon');
    if (!name) return;
    element.innerHTML = name === 'brandMark' ? brandMark() : icon(name);
    element.removeAttribute('data-icon');
  });
}

function safeText(value) {
  return escapeHtml(value ?? '');
}

function showToast(message, tone = 'success', timeout = 4300) {
  const stack = $('toast-stack');
  if (!stack) return;
  const toast = document.createElement('div');
  toast.className = `toast${tone === 'error' ? ' toast--error' : tone === 'warning' ? ' toast--warning' : ''}`;
  toast.textContent = message;
  stack.appendChild(toast);
  setTimeout(() => {
    toast.classList.add('is-leaving');
    setTimeout(() => toast.remove(), 280);
  }, timeout);
}

function launchConfetti() {
  if (prefersReducedMotion()) return;
  const layer = $('confetti-layer');
  if (!layer) return;
  const colors = ['#c29a56', '#e2c17e', '#b4554a', '#8fa98b', '#f8eed6', '#2b4b39'];
  for (let index = 0; index < 34; index += 1) {
    const piece = document.createElement('span');
    piece.className = 'confetti-piece';
    piece.style.left = `${8 + Math.random() * 84}vw`;
    piece.style.background = colors[index % colors.length];
    piece.style.animationDuration = `${2.3 + Math.random() * 1.9}s`;
    piece.style.animationDelay = `${Math.random() * 0.25}s`;
    piece.style.setProperty('--drift', `${-120 + Math.random() * 240}px`);
    piece.style.setProperty('--spin', `${300 + Math.random() * 720}deg`);
    piece.style.width = `${6 + Math.random() * 6}px`;
    piece.style.height = `${9 + Math.random() * 8}px`;
    layer.appendChild(piece);
    setTimeout(() => piece.remove(), 4700);
  }
}

function pickMission(redraw) {
  const regular = state.missions.filter((mission) => !mission.hidden);
  const ssr = state.missions.filter((mission) => mission.hidden);
  let pool = regular.length ? regular : ssr;
  if (ssr.length && Math.random() < 0.05) pool = ssr;
  if (!pool.length) return null;

  const currentId = redraw ? state.today?.mission?.id : null;
  const recent = new Set(state.recent);
  let candidates = pool.filter((mission) => mission.id !== currentId && !recent.has(mission.id));
  if (!candidates.length) candidates = pool.filter((mission) => mission.id !== currentId);
  if (!candidates.length) candidates = pool;
  return candidates[Math.floor(Math.random() * candidates.length)];
}

async function ensureMissions(force = false) {
  if (!force && state.missions.length) return state.missions;
  if (missionsPromise && !force) return missionsPromise;
  missionsPromise = api('/api/missions')
    .then((data) => {
      state.missions = Array.isArray(data.missions) ? data.missions : [];
      state.missionsError = null;
      refreshMissionViews();
      return state.missions;
    })
    .catch((error) => {
      state.missionsError = error;
      throw error;
    })
    .finally(() => {
      missionsPromise = null;
    });
  return missionsPromise;
}

function refreshMissionViews() {
  const count = state.missions.length;
  const poolCount = $('pool-count');
  if (poolCount) {
    poolCount.textContent = t('draw.poolCount', { n: count || '—' });
  }
  const poolNumber = $('submit-pool-number');
  if (poolNumber) poolNumber.textContent = String(count || '—');
  const poolCaption = $('submit-pool-caption');
  if (poolCaption) {
    poolCaption.textContent = count ? t('submit.poolUnit') : t('common.loading');
  }
}

function missionCardStars() {
  return `<svg class="card-stars" viewBox="0 0 400 560" preserveAspectRatio="none" aria-hidden="true">
    <g fill="#e7c680">
      <circle cx="46" cy="96" r="1.4" opacity=".55"/>
      <circle cx="352" cy="74" r="1.1" opacity=".5"/>
      <circle cx="72" cy="478" r="1.3" opacity=".45"/>
      <circle cx="326" cy="508" r="1.6" opacity=".52"/>
      <circle cx="378" cy="256" r="1.1" opacity=".4"/>
      <circle cx="34" cy="286" r="1" opacity=".4"/>
      <path d="M315 112l2.6 8.6 8.6 2.6-8.6 2.6-2.6 8.6-2.6-8.6-8.6-2.6 8.6-2.6z" opacity=".52"/>
      <path d="M78 187l1.9 6.2 6.2 1.9-6.2 1.9-1.9 6.2-1.9-6.2-6.2-1.9 6.2-1.9z" opacity=".37"/>
      <path d="M290 398l1.8 6 6 1.8-6 1.8-1.8 6-1.8-6-6-1.8 6-1.8z" opacity=".35"/>
      <path d="M57 352l1.5 5 5 1.5-5 1.5-1.5 5-1.5-5-5-1.5 5-1.5z" opacity=".32"/>
    </g>
  </svg>`;
}

function cardFrontMarkup() {
  return `<div class="quest-card__face quest-card__front">
    ${missionCardStars()}
    <div class="quest-card__content">
      <p class="card-kicker">${safeText(t('brand.sub'))}</p>
      <div class="front-emblem">${icon('compass')}</div>
      <h2 class="front-title">${safeText(t('draw.frontTitle'))}</h2>
      <p class="front-sub">${safeText(t('draw.frontSub'))}</p>
      <span class="front-tap">${icon('sparkles')} ${safeText(t('draw.tap'))} ${icon('sparkles')}</span>
      <p class="front-chance">${safeText(t('draw.ssrChance'))}</p>
    </div>
  </div>`;
}

function renderBackFaceContent(today) {
  const { primary, secondary } = missionTextPair(today.mission);
  return `${missionCardStars()}
    <div class="quest-card__content">
      <div class="card-meta-row">
        <p class="card-kicker">${safeText(t('draw.todayLabel'))}</p>
        <span class="card-date">${safeText(formatLongDate(today.date, state.lang))}</span>
      </div>
      <div class="card-pill-row">
        ${categoryPill(today.mission.category)}
        ${today.mission.hidden ? `<span class="rare-label">${safeText(t('draw.rareLabel'))}</span>` : ''}
      </div>
      <div class="mission-copy">
        <p class="mission-primary">${safeText(primary)}</p>
        ${secondary ? `<p class="mission-secondary">${safeText(secondary)}</p>` : ''}
      </div>
      <div class="card-divider" aria-hidden="true"><span></span>✦<span></span></div>
      <p class="card-note">${safeText(
        today.mission.hidden ? t('draw.rareFound') : t('draw.chooseNote'),
      )}</p>
      ${today.completed ? `<div class="quest-stamp" aria-hidden="true">${safeText(t('draw.doneStamp'))}</div>` : ''}
    </div>`;
}

function renderQuestActions(today) {
  if (state.drawing) {
    return `<button class="btn btn--primary btn--wide" type="button" disabled>${icon('sparkles')} ${safeText(t('draw.drawing'))}</button>
      <p class="quest-actions__note">${safeText(today ? t('draw.dailyNote') : t('draw.localOnly'))}</p>`;
  }

  if (!today) {
    return `<button class="btn btn--primary btn--wide" type="button" data-action="draw">${icon('sparkles')} ${safeText(t('draw.drawCta'))}</button>
      <p class="quest-actions__note">${safeText(t('draw.localOnly'))}</p>`;
  }

  if (today.completed) {
    return `<div class="reward-note">
        <span class="reward-note__icon">${icon('gift')}</span>
        <div>
          <strong>${safeText(t('draw.rewardTitle'))}</strong>
          <p>${safeText(t('draw.rewardText'))}</p>
        </div>
      </div>
      <div class="btn-row">
        <button class="btn btn--primary" type="button" data-action="share-current">${icon('share')} ${safeText(t('draw.shareCta'))}</button>
        <button class="btn btn--ghost" type="button" data-action="open-log">${icon('book')} ${safeText(t('draw.logCta'))}</button>
      </div>
      <p class="quest-actions__note">${safeText(t('draw.localOnly'))}</p>`;
  }

  return `<div class="btn-row">
      <button class="btn btn--primary" type="button" data-action="complete">${icon('check')} ${safeText(t('draw.completeCta'))}</button>
      <button class="btn btn--ghost" type="button" data-action="redraw">${icon('shuffle')} ${safeText(t('draw.redraw'))}</button>
    </div>
    <p class="quest-actions__note">${safeText(t('draw.dailyNote'))}</p>`;
}

function renderQuestCard(today) {
  const classes = ['quest-card'];
  if (today) {
    classes.push('is-flipped', 'no-transition');
    if (today.mission.hidden) classes.push('is-ssr');
    if (today.completed) classes.push('is-complete');
  } else {
    classes.push('is-front');
  }
  const { primary } = today ? missionTextPair(today.mission) : { primary: '' };
  const attrs = today
    ? `aria-label="${escapeHtml(`${t('draw.cardAria')}: ${primary}`)}"`
    : `role="button" tabindex="0" aria-label="${escapeHtml(t('draw.frontAria'))}"`;
  return `<article class="${classes.join(' ')}" id="quest-card" ${attrs}>
    <div class="quest-card__inner">
      ${cardFrontMarkup()}
      <div class="quest-card__face quest-card__back">${today ? renderBackFaceContent(today) : ''}</div>
    </div>
  </article>`;
}

function updateQuestActionsOnly() {
  const actions = $('quest-actions');
  if (actions) actions.innerHTML = renderQuestActions(state.today);
}

function updateQuestUI() {
  const card = $('quest-card');
  const today = state.today;
  if (card) {
    const active = Boolean(today);
    card.classList.toggle('is-front', !active);
    card.classList.toggle('is-flipped', active);
    card.classList.toggle('is-ssr', Boolean(today?.mission?.hidden));
    card.classList.toggle('is-complete', Boolean(today?.completed));
    card.classList.remove('no-transition');

    const back = card.querySelector('.quest-card__back');
    if (back && active) back.innerHTML = renderBackFaceContent(today);

    if (active) {
      card.removeAttribute('role');
      card.removeAttribute('tabindex');
      const { primary } = missionTextPair(today.mission);
      card.setAttribute('aria-label', `${t('draw.cardAria')}: ${primary}`);
    } else {
      card.setAttribute('role', 'button');
      card.setAttribute('tabindex', '0');
      card.setAttribute('aria-label', t('draw.frontAria'));
    }
  }
  updateQuestActionsOnly();
}

async function drawMission(redraw = false) {
  if (state.drawing) return;
  state.drawing = true;
  updateQuestActionsOnly();

  try {
    if (!state.missions.length) await ensureMissions();
    if (!state.missions.length) {
      state.drawing = false;
      updateQuestActionsOnly();
      showToast(t('draw.noMissions'), 'warning');
      return;
    }

    const mission = pickMission(redraw);
    if (!mission) {
      state.drawing = false;
      updateQuestActionsOnly();
      showToast(t('draw.noMissions'), 'warning');
      return;
    }

    const hadActive = Boolean(state.today);
    if (!hadActive) {
      await wait(prefersReducedMotion() ? 40 : 620);
    } else {
      await wait(prefersReducedMotion() ? 40 : 580);
    }

    const today = {
      date: localDateString(),
      mission: missionSnapshot(mission),
      completed: false,
      drawnAt: new Date().toISOString(),
    };
    saveToday(today);
    saveRecent(mission.id);
    state.drawing = false;
    updateQuestUI();

    if (hadActive) {
      const card = $('quest-card');
      if (card) {
        card.classList.add('is-swapping');
        card.addEventListener(
          'animationend',
          () => card.classList.remove('is-swapping'),
          { once: true },
        );
      }
    }

    api('/api/events', {
      method: 'POST',
      body: { type: redraw ? 'redraw' : 'draw', missionId: mission.id },
    }).catch(() => {});
  } catch (error) {
    state.drawing = false;
    if (state.route === '/') updateQuestUI();
    if (error?.code === 'NETWORK_ERROR') {
      showToast(t('common.networkError'), 'error');
    } else {
      showToast(t('draw.error'), 'error');
    }
  }
}

function completeMission() {
  if (!state.today || state.today.completed) return;
  state.today.completed = true;
  state.today.completedAt = new Date().toISOString();
  saveToday(state.today);
  addLogEntry(state.today);
  updateQuestUI();
  showToast(t('draw.completedToast'));
  launchConfetti();
  api('/api/events', {
    method: 'POST',
    body: { type: 'complete', missionId: state.today.mission.id },
  }).catch(() => {});
}

function renderWaySection() {
  const steps = [
    { icon: 'draw', title: 'way.step1.title', text: 'way.step1.text' },
    { icon: 'check', title: 'way.step2.title', text: 'way.step2.text' },
    { icon: 'community', title: 'way.step3.title', text: 'way.step3.text' },
    { icon: 'gift', title: 'way.step4.title', text: 'way.step4.text' },
    { icon: 'feather', title: 'way.step5.title', text: 'way.step5.text' },
  ];
  return `<section class="section" aria-labelledby="way-title">
    <div class="section-head section-head--center">
      <p class="eyebrow">${safeText(t('way.eyebrow'))}</p>
      <h2 class="section-title" id="way-title">${safeText(t('way.title'))}</h2>
      <p class="section-copy">${safeText(t('way.sub'))}</p>
    </div>
    <div class="way-grid" role="list" aria-label="${escapeHtml(t('way.stepsAria'))}">
      ${steps
        .map(
          (step, index) => `<div class="way-step" role="listitem">
            <span class="way-step__num" aria-hidden="true">${String(index + 1).padStart(2, '0')}</span>
            <span class="way-step__icon">${icon(step.icon)}</span>
            <h3>${safeText(t(step.title))}</h3>
            <p>${safeText(t(step.text))}</p>
          </div>`,
        )
        .join('')}
    </div>
  </section>`;
}

function renderWhyPanel() {
  const pillars = [
    { title: 'why.social.title', text: 'why.social.text', cite: 'why.social.cite', num: '01' },
    { title: 'why.personal.title', text: 'why.personal.text', cite: 'why.personal.cite', num: '02' },
    { title: 'why.kindness.title', text: 'why.kindness.text', cite: 'why.kindness.cite', num: '03' },
    {
      title: 'why.sustainable.title',
      text: 'why.sustainable.text',
      cite: 'why.sustainable.cite',
      num: '04',
    },
  ];
  return `<section class="why-panel" aria-labelledby="why-title">
    <div class="section-head">
      <p class="eyebrow eyebrow--light">${safeText(t('why.eyebrow'))}</p>
      <h2 class="section-title" id="why-title">${safeText(t('why.title'))}</h2>
      <p class="section-copy">${safeText(t('why.sub'))}</p>
    </div>
    <div class="why-pillars">
      ${pillars
        .map(
          (pillar) => `<div class="why-pillar">
            <span class="why-pillar__num" aria-hidden="true">${pillar.num}</span>
            <h3>${safeText(t(pillar.title))}</h3>
            <p>${safeText(t(pillar.text))}</p>
            <cite>${safeText(t(pillar.cite))}</cite>
          </div>`,
        )
        .join('')}
    </div>
  </section>`;
}

function renderOfflinePanel() {
  return `<section class="offline-panel" aria-labelledby="offline-title">
    <div class="offline-copy">
      <p class="eyebrow">${safeText(t('offline.eyebrow'))}</p>
      <h2 class="section-title" id="offline-title">${safeText(t('offline.title'))}</h2>
      <p>${safeText(t('offline.text'))}</p>
      <a class="btn btn--primary" href="#/poster" data-link>${icon('printer')} ${safeText(t('offline.cta'))}</a>
      <p class="offline-note">${safeText(t('offline.note'))}</p>
    </div>
    <div class="offline-ticket" aria-label="${escapeHtml(t('offline.posterLabel'))}">
      <p class="offline-ticket__label">${safeText(t('offline.posterLabel'))}</p>
      <span class="offline-ticket__icon">${brandMark()}</span>
      <h3>${safeText(t('brand.sub'))}</h3>
      <div class="offline-ticket__line"></div>
      <p class="offline-ticket__scan">${safeText(t('offline.qr'))}</p>
    </div>
  </section>`;
}

function renderDrawPage() {
  const today = state.today;
  const count = state.missions.length || '—';
  return `<div class="page-shell draw-page">
    <section class="draw-hero" aria-labelledby="draw-title">
      <div class="draw-hero__copy">
        <p class="eyebrow">${safeText(t('draw.eyebrow'))}</p>
        <h1 class="hero-title" id="draw-title">
          <span class="hero-title__line">${safeText(t('draw.title1'))}</span>
          <span class="hero-title__line"><em>${safeText(t('draw.title2'))}</em></span>
        </h1>
        <p class="hero-lede">${safeText(t('draw.lede'))}</p>
        <div class="hero-meta">
          <span class="meta-pill">${icon('sparkles')} <span id="pool-count">${escapeHtml(
            t('draw.poolCount', { n: count }),
          )}</span></span>
          <span class="meta-pill">${icon('shield')} ${safeText(t('draw.noAccount'))}</span>
        </div>
      </div>
      <div class="quest-stage">
        <div class="quest-stage__halo" aria-hidden="true"></div>
        <span class="quest-stage__star quest-stage__star--one" aria-hidden="true">✦</span>
        <span class="quest-stage__star quest-stage__star--two" aria-hidden="true">✦</span>
        <span class="quest-stage__star quest-stage__star--three" aria-hidden="true">✦</span>
        ${renderQuestCard(today)}
        <div class="quest-actions" id="quest-actions">${renderQuestActions(today)}</div>
      </div>
    </section>
    ${renderWaySection()}
    ${renderWhyPanel()}
    ${renderOfflinePanel()}
  </div>`;
}

/* ── Community ─────────────────────────────────────────────────────── */

function feedTabButton(filter) {
  const labels = {
    all: 'community.tab.all',
    featured: 'community.tab.featured',
    mine: 'community.tab.mine',
  };
  const active = state.feedFilter === filter;
  return `<button class="tab${active ? ' is-active' : ''}" type="button" role="tab"
    aria-selected="${active}" aria-controls="community-feed" data-feed-filter="${filter}">
    ${safeText(t(labels[filter]))}
  </button>`;
}

function renderBoardSide() {
  return `<aside class="board-side" aria-label="${escapeHtml(t('community.eyebrow'))}">
    <div class="side-card side-card--dark">
      <p class="eyebrow">${safeText(t('compose.eyebrow'))}</p>
      <h3>${safeText(t('community.sideTitle'))}</h3>
      <p>${safeText(t('community.oneDay'))}</p>
      <button class="btn btn--light" type="button" data-open-compose>${icon('edit')} ${safeText(t('community.share'))}</button>
    </div>
    <div class="side-card">
      <h3>${safeText(t('community.howTitle'))}</h3>
      <ul class="side-list">
        <li>${icon('check')} <span>${safeText(t('community.oneDay'))}</span></li>
        <li>${icon('check')} <span>${safeText(t('footer.safety'))}</span></li>
        <li>${icon('check')} <span>${safeText(t('community.pendingNote'))}</span></li>
        <li>${icon('check')} <span>${safeText(t('community.ruleFour'))}</span></li>
      </ul>
      <p class="side-note">${safeText(t('community.mineNote'))}</p>
    </div>
  </aside>`;
}

function renderCommunityPage() {
  return `<div class="page-shell">
    <section class="page-intro page-intro--row">
      <div class="page-intro__text">
        <p class="eyebrow">${safeText(t('community.eyebrow'))}</p>
        <h1 class="page-title">${safeText(t('community.title'))}</h1>
        <p class="page-lede">${safeText(t('community.sub'))}</p>
      </div>
      <button class="btn btn--primary" type="button" data-open-compose>${icon('edit')} ${safeText(t('community.share'))}</button>
    </section>
    <div class="community-layout">
      <div class="community-main">
        <div class="board-toolbar">
          <div class="tabs" role="tablist" aria-label="${escapeHtml(t('community.tabsAria'))}">
            ${feedTabButton('all')}
            ${feedTabButton('featured')}
            ${feedTabButton('mine')}
          </div>
          <p class="board-count" id="board-count">${safeText(t('community.loading'))}</p>
        </div>
        <p class="board-note" id="board-note" hidden></p>
        <div class="feed-list" id="community-feed" role="tabpanel" aria-live="polite">
          ${renderFeedSkeleton()}
        </div>
        <p class="board-end" id="board-end"></p>
      </div>
      ${renderBoardSide()}
    </div>
  </div>`;
}

function renderFeedSkeleton() {
  return Array.from({ length: 3 })
    .map(
      () => `<div class="skeleton-card" aria-hidden="true">
        <div class="skeleton-row">
          <div class="skeleton skeleton-circle"></div>
          <div style="flex:1">
            <div class="skeleton skeleton-line skeleton-line--short"></div>
            <div class="skeleton skeleton-line" style="width:22%;margin:0"></div>
          </div>
        </div>
        <div class="skeleton skeleton-line skeleton-line--medium"></div>
        <div class="skeleton skeleton-image"></div>
        <div class="skeleton skeleton-line" style="width:42%;margin-bottom:0"></div>
      </div>`,
    )
    .join('');
}

function emptyState({ iconName = 'leaf', title, text, cta = '' }) {
  return `<div class="empty-state">
    <span class="empty-state__icon">${icon(iconName)}</span>
    <h3>${safeText(title)}</h3>
    <p>${safeText(text)}</p>
    ${cta}
  </div>`;
}

function renderPostCard(post) {
  const { primary } = missionTextPair({ en: post.missionEn, zh: post.missionZh });
  const imageUrl = resolveImageUrl(post.imageUrl);
  const published = post.status === 'published';
  const mine = state.feedFilter === 'mine';
  const classes = ['post-card'];
  if (post.hidden) classes.push('is-ssr');

  let statusBanner = '';
  if (mine && post.status === 'pending') {
    statusBanner = `<div class="post-status-banner">${icon('clock')} <span>${safeText(
      t('community.awaitingReview'),
    )}</span></div>`;
  } else if (mine && post.status === 'rejected') {
    statusBanner = `<div class="post-status-banner post-status-banner--rejected">${icon('info')} <span>${safeText(
      t('community.rejectedHint'),
    )}</span></div>`;
  }

  let footerNote;
  if (post.isExample) {
    footerNote = `<span class="post-example-badge">${icon('sparkles')} ${safeText(t('community.example'))}</span>`;
  } else if (post.status === 'rejected') {
    footerNote = `<span class="post-footer__note">${safeText(t('community.rejectedHint'))}</span>`;
  } else {
    footerNote = `<span class="post-footer__note">${safeText(t('community.commentsClosed'))}</span>`;
  }

  return `<article class="${classes.join(' ')}" data-post-id="${escapeHtml(post.id)}" aria-label="${escapeHtml(
    t('community.postAria'),
  )}">
    <header class="post-card__head">
      <span class="post-avatar" aria-hidden="true">${icon(post.hidden ? 'starFilled' : 'leaf')}</span>
      <div class="post-head-text">
        <span class="post-author">${safeText(post.isExample ? t('community.example') : post.alias)}</span>
        <div class="post-meta">
          <span>${
            post.isExample
              ? safeText(formatLongDate(post.localDate, state.lang))
              : safeText(formatPostTime(post.createdAt, state.lang))
          }</span>
          ${post.hidden ? `<span class="dot">·</span><span>${safeText(t('draw.rareLabel'))}</span>` : ''}
        </div>
      </div>
      <div class="post-head-side">
        <span class="post-tag post-category${post.hidden ? ' post-tag--ssr' : ''}">
          ${icon(categoryIcon(post.category))} ${safeText(categoryLabel(post.category))}
        </span>
        ${
          mine && !post.isExample
            ? `<button class="icon-button post-menu" type="button" data-delete-post="${escapeHtml(
                post.id,
              )}" aria-label="${escapeHtml(t('community.deleteAria'))}" title="${escapeHtml(
                t('community.deleteAria'),
              )}">${icon('trash')}</button>`
            : ''
        }
      </div>
    </header>
    ${statusBanner}
    <div class="post-mission">
      ${icon('compass')}
      <span><span class="post-mission__label">${safeText(t('community.missionLabel'))}</span><strong>${safeText(
        primary,
      )}</strong></span>
    </div>
    <p class="post-text">${safeText(post.text)}</p>
    ${
      imageUrl
        ? `<figure class="post-figure">
            <img src="${escapeHtml(imageUrl)}" alt="${escapeHtml(t('community.photoAlt'))}" loading="lazy"
              decoding="async" data-lightbox-src="${escapeHtml(imageUrl)}"
              data-lightbox-alt="${escapeHtml(t('community.photoAlt'))}">
          </figure>`
        : ''
    }
    <footer class="post-footer">
      ${
        published
          ? `<button class="like-btn${post.liked ? ' is-liked' : ''}" type="button"
              data-like="${escapeHtml(post.id)}" aria-pressed="${post.liked ? 'true' : 'false'}"
              aria-label="${escapeHtml(
                post.liked ? t('community.unlikeAria') : t('community.likeAria'),
              )}">
              ${icon(post.liked ? 'heartFilled' : 'heart')}
              <span class="like-count">${Number(post.likeCount) || 0}</span>
            </button>`
          : `<span></span>`
      }
      ${footerNote}
    </footer>
  </article>`;
}

function renderFeedEmpty(filter) {
  const config = {
    all: {
      iconName: 'leaf',
      title: t('community.empty.allTitle'),
      text: t('community.empty.allText'),
    },
    featured: {
      iconName: 'sparkles',
      title: t('community.empty.featuredTitle'),
      text: t('community.empty.featuredText'),
    },
    mine: {
      iconName: 'feather',
      title: t('community.empty.mineTitle'),
      text: t('community.empty.mineText'),
    },
  }[filter];
  const cta =
    filter === 'mine'
      ? `<button class="btn btn--primary" type="button" data-open-compose>${icon('edit')} ${safeText(
          t('community.share'),
        )}</button>`
      : '';
  return emptyState({ ...config, cta });
}

function renderCommunityFeed() {
  const feed = $('community-feed');
  if (!feed) return;
  if (state.feedError) {
    feed.innerHTML = `<div class="error-state">
      <p>${safeText(t('community.loadError'))}</p>
      <button class="btn btn--ghost btn--small" type="button" data-action="retry-feed">${icon('shuffle')} ${safeText(
        t('actions.retry'),
      )}</button>
    </div>`;
  } else if (!state.feedPosts.length) {
    feed.innerHTML = renderFeedEmpty(state.feedFilter);
  } else {
    feed.innerHTML = state.feedPosts.map((post) => renderPostCard(post)).join('');
  }
  const boardEnd = $('board-end');
  if (boardEnd) {
    boardEnd.textContent = state.feedPosts.length ? t('community.noMore') : '';
  }
}

function syncBoardChrome({ loading = false } = {}) {
  document.querySelectorAll('[data-feed-filter]').forEach((button) => {
    const active = button.getAttribute('data-feed-filter') === state.feedFilter;
    button.classList.toggle('is-active', active);
    button.setAttribute('aria-selected', active ? 'true' : 'false');
  });

  const count = $('board-count');
  if (count) {
    if (loading) {
      count.textContent = t('community.loading');
    } else if (state.feedError) {
      count.textContent = t('community.filterError');
    } else if (state.feedFilter === 'mine') {
      count.textContent = t('community.mineCount', { n: state.feedPosts.length });
    } else if (state.feedFilter === 'featured') {
      count.textContent = t('community.count', {
        n: state.totalFeatured || state.feedPosts.length,
      });
    } else {
      count.textContent = t('community.count', { n: state.totalPublished });
    }
  }

  const note = $('board-note');
  if (note) {
    const visible = state.feedFilter === 'mine' && !state.feedError;
    note.hidden = !visible;
    note.textContent = visible ? t('community.mineNote') : '';
  }
}

async function loadCommunityFeed() {
  const seq = ++state.feedSeq;
  state.feedLoading = true;
  state.feedError = null;
  const feed = $('community-feed');
  if (feed) feed.innerHTML = renderFeedSkeleton();
  syncBoardChrome({ loading: true });

  try {
    const data = await api(`/api/posts?filter=${encodeURIComponent(state.feedFilter)}`);
    if (seq !== state.feedSeq || state.route !== '/community') return;
    state.feedPosts = Array.isArray(data.posts) ? data.posts : [];
    state.totalPublished = Number(data.totalPublished) || 0;
    state.totalFeatured = Number(data.totalFeatured) || 0;
    state.feedLoading = false;
    state.feedError = null;
    renderCommunityFeed();
    syncBoardChrome();
  } catch (error) {
    if (seq !== state.feedSeq || state.route !== '/community') return;
    state.feedLoading = false;
    state.feedError = error;
    state.feedPosts = [];
    renderCommunityFeed();
    syncBoardChrome();
  }
}

function changeFeedFilter(filter) {
  if (filter === state.feedFilter) return;
  state.feedFilter = filter;
  state.feedError = null;
  loadCommunityFeed();
}

function updateLikeButton(button, liked, count) {
  button.classList.toggle('is-liked', liked);
  button.setAttribute('aria-pressed', liked ? 'true' : 'false');
  button.setAttribute('aria-label', liked ? t('community.unlikeAria') : t('community.likeAria'));
  button.innerHTML = `${icon(liked ? 'heartFilled' : 'heart')}<span class="like-count">${Number(count) || 0}</span>`;
}

async function toggleLike(postId, button) {
  if (!button || button.dataset.busy === 'true') return;
  button.dataset.busy = 'true';
  const wasLiked = button.classList.contains('is-liked');
  const countElement = button.querySelector('.like-count');
  const previousCount = Number(countElement?.textContent || 0);
  updateLikeButton(button, !wasLiked, previousCount + (wasLiked ? -1 : 1));

  try {
    const data = await api(`/api/posts/${encodeURIComponent(postId)}/like`, { method: 'POST' });
    updateLikeButton(button, Boolean(data.liked), data.likeCount);
    const cached = state.feedPosts.find((post) => post.id === postId);
    if (cached) {
      cached.liked = Boolean(data.liked);
      cached.likeCount = Number(data.likeCount) || 0;
    }
  } catch {
    updateLikeButton(button, wasLiked, previousCount);
    showToast(t('community.likeError'), 'error');
  } finally {
    delete button.dataset.busy;
  }
}

/* ── Compose dialog ────────────────────────────────────────────────── */

function populateMissionSelect(selectedId = '') {
  const select = $('compose-mission');
  if (!select) return;
  const categories = ['social', 'personal', 'kindness', 'ssr'];
  let html = `<option value="">${safeText(t('compose.missionPlaceholder'))}</option>`;
  for (const category of categories) {
    const items = state.missions.filter((mission) => mission.category === category);
    if (!items.length) continue;
    html += `<optgroup label="${escapeHtml(categoryLabel(category))}">`;
    for (const mission of items) {
      const { primary } = missionTextPair(mission);
      html += `<option value="${escapeHtml(mission.id)}">${escapeHtml(primary)}</option>`;
    }
    html += '</optgroup>';
  }
  select.innerHTML = html;
  select.value = state.missions.some((mission) => mission.id === selectedId) ? selectedId : '';
}

function hideComposeError() {
  const error = $('compose-error');
  if (error) {
    error.hidden = true;
    error.textContent = '';
  }
}

function showComposeError(message) {
  const error = $('compose-error');
  if (error) {
    error.textContent = message;
    error.hidden = false;
  }
}

function updateComposeCount() {
  const text = $('compose-text');
  const count = $('compose-count');
  if (text && count) count.textContent = t('compose.charCount', { n: text.value.length });
}

function resetComposeImage() {
  state.composeImage = null;
  const preview = $('photo-preview');
  const image = $('photo-preview-img');
  const permissionRow = $('permission-row');
  const permission = $('compose-permission');
  const input = $('compose-photo');
  const label = $('upload-label');
  if (preview) preview.hidden = true;
  if (image) image.removeAttribute('src');
  if (permissionRow) permissionRow.hidden = true;
  if (permission) permission.checked = false;
  if (input) input.value = '';
  if (label) label.textContent = t('compose.photoChoose');
}

function resetComposeForm() {
  const form = $('compose-form');
  const select = $('compose-mission');
  const text = $('compose-text');
  const permission = $('compose-permission');
  if (select) select.value = '';
  if (text) text.value = '';
  if (permission) permission.checked = false;
  hideComposeError();
  resetComposeImage();
  updateComposeCount();
  if (form) form.reset();
}

async function openComposer({ missionId = '' } = {}) {
  const dialog = $('compose-dialog');
  if (!dialog || dialog.open) return;

  if (!state.missions.length) {
    try {
      await ensureMissions();
    } catch (error) {
      if (error?.code === 'NETWORK_ERROR') showToast(t('common.networkError'), 'error');
      else showToast(t('common.genericError'), 'error');
      return;
    }
  }
  if (!state.missions.length) {
    showToast(t('draw.noMissions'), 'warning');
    return;
  }

  resetComposeForm();
  populateMissionSelect(missionId || state.today?.mission?.id || '');
  dialog.showModal();
  requestAnimationFrame(() => {
    const missionSelected = Boolean($('compose-mission')?.value);
    (missionSelected ? $('compose-text') : $('compose-mission'))?.focus();
  });
}

function setButtonBusy(button, busy) {
  if (!button) return;
  button.disabled = busy;
  const label = button.querySelector('[data-button-label]');
  if (label) {
    const key = busy ? label.dataset.labelBusy : label.dataset.labelIdle;
    if (key) label.textContent = t(key);
  }
}

async function handleComposeSubmit() {
  const form = $('compose-form');
  const missionId = $('compose-mission')?.value || '';
  const text = ($('compose-text')?.value || '').trim();
  const permission = Boolean($('compose-permission')?.checked);
  hideComposeError();

  if (!missionId || text.length < 4) {
    showComposeError(t('compose.missing'));
    return;
  }
  if (state.composeImage && !permission) {
    showComposeError(t('compose.permissionError'));
    return;
  }

  const button = $('compose-submit');
  setButtonBusy(button, true);
  try {
    await api('/api/posts', {
      method: 'POST',
      body: {
        missionId,
        text,
        imageDataUrl: state.composeImage?.dataUrl || null,
        permissionConfirmed: permission,
      },
    });
    const dialog = $('compose-dialog');
    dialog?.close();
    resetComposeForm();
    showToast(t('compose.success'));
    state.feedFilter = 'mine';
    if (state.route === '/community') {
      syncBoardChrome();
      await loadCommunityFeed();
    } else {
      navigate('/community', { filter: 'mine' });
    }
  } catch (error) {
    let message = t('compose.genericError');
    if (error?.code === 'ALREADY_POSTED_TODAY') message = t('compose.already');
    else if (error?.code === 'IMAGE_PERMISSION_REQUIRED') message = t('compose.permissionError');
    else if (error?.code === 'INVALID_IMAGE' || error?.code === 'IMAGE_TOO_LARGE') {
      message = t('compose.photoError');
    } else if (error?.code === 'POST_TOO_SHORT') message = t('compose.missing');
    else if (error?.code === 'NETWORK_ERROR') message = t('common.networkError');
    showComposeError(message);
  } finally {
    setButtonBusy(button, false);
  }
}

function clearComposeErrorOnInput() {
  hideComposeError();
}

async function handleComposePhotoChange() {
  const input = $('compose-photo');
  const file = input?.files?.[0];
  if (!file) return;
  hideComposeError();
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
    showToast(t('compose.photoWrongType'), 'error');
    input.value = '';
    return;
  }
  if (file.size > 8 * 1024 * 1024) {
    showToast(t('compose.photoTooBig'), 'error');
    input.value = '';
    return;
  }

  const label = $('upload-label');
  if (label) label.textContent = t('compose.photoProcessing');
  try {
    const dataUrl = await prepareImage(file);
    state.composeImage = { dataUrl, name: file.name };
    const preview = $('photo-preview');
    const image = $('photo-preview-img');
    const name = $('photo-name');
    const permissionRow = $('permission-row');
    const permission = $('compose-permission');
    if (image) {
      image.src = dataUrl;
      image.alt = t('community.photoAlt');
    }
    if (name) name.textContent = file.name;
    if (preview) preview.hidden = false;
    if (permissionRow) permissionRow.hidden = false;
    if (permission) permission.checked = false;
    if (label) label.textContent = t('compose.photoChange');
  } catch {
    state.composeImage = null;
    showToast(t('compose.photoError'), 'error');
    if (label) label.textContent = t('compose.photoChoose');
  } finally {
    if (input) input.value = '';
  }
}

/* ── Submit page ────────────────────────────────────────────────────── */

function renderSubmitPage() {
  const categories = ['social', 'personal', 'kindness'];
  return `<div class="page-shell">
    <section class="page-intro">
      <p class="eyebrow">${safeText(t('submit.eyebrow'))}</p>
      <h1 class="page-title">${safeText(t('submit.title'))}</h1>
      <p class="page-lede">${safeText(t('submit.sub'))}</p>
    </section>
    <div class="submit-layout">
      <div class="form-card">
        <div class="form-card__head">
          <h2>${safeText(t('submit.formTitle'))}</h2>
          <p>${safeText(t('submit.formNote'))}</p>
        </div>
        <form id="submit-mission-form" novalidate>
          <div class="form-field">
            <label for="submit-category">${safeText(t('submit.categoryLabel'))}</label>
            <div class="select-wrap">
              <select id="submit-category" name="category" required>
                ${categories
                  .map(
                    (category) =>
                      `<option value="${category}">${escapeHtml(categoryLabel(category))}</option>`,
                  )
                  .join('')}
              </select>
              <span class="select-wrap__icon">${icon('chevronDown')}</span>
            </div>
          </div>
          <div class="form-grid">
            <div class="form-field">
              <label for="submit-en">${safeText(t('submit.enLabel'))}</label>
              <textarea id="submit-en" name="en" rows="3" maxlength="180" dir="auto"
                placeholder="${escapeHtml(t('submit.enPlaceholder'))}"></textarea>
            </div>
            <div class="form-field">
              <label for="submit-zh">${safeText(t('submit.zhLabel'))}</label>
              <textarea id="submit-zh" name="zh" rows="3" maxlength="180" dir="auto"
                placeholder="${escapeHtml(t('submit.zhPlaceholder'))}"></textarea>
            </div>
          </div>
          <p class="field-hint">${safeText(t('submit.oneLanguage'))}</p>
          <p class="form-error" id="submit-error" role="alert" hidden></p>
          <div class="form-actions" style="justify-content:flex-start;margin-top:20px">
            <button class="btn btn--primary" id="submit-idea-button" type="submit">
              ${icon('feather')}
              <span data-button-label data-label-idle="submit.submit" data-label-busy="submit.submitting">${safeText(
                t('submit.submit'),
              )}</span>
            </button>
          </div>
        </form>
      </div>
      <aside class="submit-side">
        <div class="pool-card">
          <p class="pool-card__label">${safeText(t('submit.poolTitle'))}</p>
          <p class="pool-card__count" id="submit-pool-number">${state.missions.length || '—'}</p>
          <p class="pool-card__caption" id="submit-pool-caption">${
            state.missions.length ? safeText(t('submit.poolUnit')) : safeText(t('common.loading'))
          }</p>
          <p class="pool-card__note">${safeText(t('submit.poolNote'))}</p>
        </div>
        <div class="guide-card">
          <h2>${safeText(t('submit.guidelinesTitle'))}</h2>
          <ul class="guide-list">
            <li>${icon('check')} <span>${safeText(t('submit.guideline1'))}</span></li>
            <li>${icon('check')} <span>${safeText(t('submit.guideline2'))}</span></li>
            <li>${icon('check')} <span>${safeText(t('submit.guideline3'))}</span></li>
            <li>${icon('check')} <span>${safeText(t('submit.guideline4'))}</span></li>
          </ul>
        </div>
        <div class="mine-card">
          <div class="mine-card__head">
            <h2>${safeText(t('submit.mineTitle'))}</h2>
            <span class="mine-card__note">${safeText(t('submit.mineNote'))}</span>
          </div>
          <div id="submit-mine-body">
            <p class="mine-empty">${safeText(t('submit.mineLoading'))}</p>
          </div>
        </div>
      </aside>
    </div>
  </div>`;
}

function hideSubmitError() {
  const error = $('submit-error');
  if (error) {
    error.hidden = true;
    error.textContent = '';
  }
}

function showSubmitError(message) {
  const error = $('submit-error');
  if (error) {
    error.textContent = message;
    error.hidden = false;
  }
}

function renderMineSubmissions() {
  const body = $('submit-mine-body');
  if (!body) return;
  if (state.mineLoading && !state.mineSubmissions.length) {
    body.innerHTML = `<p class="mine-empty">${safeText(t('submit.mineLoading'))}</p>`;
    return;
  }
  if (state.mineError) {
    body.innerHTML = `<p class="mine-empty">${safeText(t('submit.mineError'))}</p>`;
    return;
  }
  if (!state.mineSubmissions.length) {
    body.innerHTML = `<p class="mine-empty">${safeText(t('submit.mineEmpty'))}</p>`;
    return;
  }
  body.innerHTML = `<ul class="idea-list">${state.mineSubmissions
    .map((mission) => {
      const status = ['pending', 'approved', 'rejected'].includes(mission.status)
        ? mission.status
        : 'pending';
      return `<li class="idea-item">
        <div class="idea-item__top">
          <span class="idea-item__category">${safeText(categoryLabel(mission.category))}</span>
          <span class="idea-status idea-status--${status}">${safeText(t(`submit.status.${status}`))}</span>
        </div>
        ${mission.en ? `<p class="idea-item__text">${safeText(mission.en)}</p>` : ''}
        ${mission.zh ? `<p class="idea-item__text">${safeText(mission.zh)}</p>` : ''}
      </li>`;
    })
    .join('')}</ul>`;
}

async function loadSubmitPageData() {
  const seq = ++state.mineSeq;
  state.mineLoading = true;
  state.mineError = false;
  renderMineSubmissions();

  const [missionsResult, mineResult] = await Promise.allSettled([
    ensureMissions(),
    api('/api/missions/mine'),
  ]);
  if (seq !== state.mineSeq || state.route !== '/submit') return;

  if (missionsResult.status === 'fulfilled') refreshMissionViews();
  if (mineResult.status === 'fulfilled') {
    state.mineSubmissions = Array.isArray(mineResult.value.submissions)
      ? mineResult.value.submissions
      : [];
    state.mineError = false;
  } else {
    state.mineError = true;
    state.mineSubmissions = [];
  }
  state.mineLoading = false;
  renderMineSubmissions();
}

async function handleSubmitMission() {
  const form = $('submit-mission-form');
  const category = $('submit-category')?.value || '';
  const en = ($('submit-en')?.value || '').trim();
  const zh = ($('submit-zh')?.value || '').trim();
  hideSubmitError();

  if ((en + zh).replace(/\s/g, '').length < 6) {
    showSubmitError(t('submit.error.short'));
    return;
  }
  if (en.length > 180 || zh.length > 180) {
    showSubmitError(t('submit.error.long'));
    return;
  }

  const button = $('submit-idea-button');
  setButtonBusy(button, true);
  try {
    await api('/api/missions/submit', {
      method: 'POST',
      body: { category, en, zh },
    });
    form?.reset();
    hideSubmitError();
    showToast(t('submit.success'));
    state.mineError = false;
    try {
      const data = await api('/api/missions/mine');
      state.mineSubmissions = Array.isArray(data.submissions) ? data.submissions : [];
      state.mineLoading = false;
      renderMineSubmissions();
    } catch {
      state.mineError = true;
      renderMineSubmissions();
    }
  } catch (error) {
    let message = t('submit.error.generic');
    if (error?.code === 'MISSION_TOO_SHORT') message = t('submit.error.short');
    else if (error?.code === 'MISSION_TOO_LONG') message = t('submit.error.long');
    else if (error?.code === 'TOO_MANY_PENDING') message = t('submit.error.pending');
    else if (error?.code === 'NETWORK_ERROR') message = t('common.networkError');
    showSubmitError(message);
  } finally {
    setButtonBusy(button, false);
  }
}

/* ── Quest log ─────────────────────────────────────────────────────── */

function getWeekStartDateString() {
  const now = new Date();
  const daysSinceMonday = (now.getDay() + 6) % 7;
  const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - daysSinceMonday, 12);
  return localDateString(monday);
}

function dateParts(dateString) {
  const date = new Date(`${dateString}T12:00:00`);
  const locale = state.lang === 'zh' ? 'zh-CN' : 'en';
  return {
    day: String(date.getDate()),
    month: new Intl.DateTimeFormat(locale, { month: 'short' }).format(date),
  };
}

function renderLogEntry(entry) {
  const monthView = missionTextPair({ en: entry.en, zh: entry.zh });
  const { day, month } = dateParts(entry.date);
  const isToday = entry.date === localDateString();
  return `<div class="log-entry">
    <div class="log-entry__date" aria-hidden="true">
      <span class="log-entry__day">${day}</span>
      <span class="log-entry__month">${safeText(month)}</span>
    </div>
    <div class="log-entry__card${entry.hidden ? ' is-ssr' : ''}">
      <div class="log-entry__top">
        ${categoryPill(entry.category)}
        <span class="log-entry__stamp">${icon('check')} ${safeText(t('draw.doneStamp'))}</span>
      </div>
      <h3 class="log-entry__mission">${safeText(monthView.primary)}</h3>
      ${monthView.secondary ? `<p class="log-entry__secondary">${safeText(monthView.secondary)}</p>` : ''}
      <div class="log-entry__footer">
        <span class="log-entry__completed">${safeText(
          t('log.entryCompleted', { date: formatLongDate(entry.date, state.lang) }),
        )}</span>
        ${
          isToday
            ? `<button class="text-button log-entry__action" type="button" data-open-compose
                data-mission-id="${escapeHtml(entry.missionId)}">${safeText(t('log.share'))}</button>`
            : ''
        }
      </div>
    </div>
  </div>`;
}

function renderLogPage() {
  const entries = [...state.log].sort((a, b) => {
    const left = new Date(b.completedAt || b.date).getTime();
    const right = new Date(a.completedAt || a.date).getTime();
    return left - right;
  });
  const weekStart = getWeekStartDateString();
  const today = localDateString();
  const thisWeek = entries.filter((entry) => entry.date >= weekStart && entry.date <= today).length;
  const distinctDays = new Set(entries.map((entry) => entry.date)).size;
  const todayState = state.today;
  const todayIsOpen = Boolean(todayState && !todayState.completed);
  const activeMissionText = todayState ? missionTextPair(todayState.mission).primary : '';

  const empty = emptyState({
    iconName: 'book',
    title: t('log.emptyTitle'),
    text: t('log.emptyText'),
    cta: `<a class="btn btn--primary" href="#/" data-link>${icon('sparkles')} ${safeText(t('log.emptyCta'))}</a>`,
  });

  return `<div class="page-shell">
    <div class="log-shell">
      <section class="page-intro">
        <p class="eyebrow">${safeText(t('log.eyebrow'))}</p>
        <h1 class="page-title">${safeText(t('log.title'))}</h1>
        <p class="page-lede">${safeText(t('log.sub'))}</p>
      </section>
      <div class="log-stats">
        <div class="log-stat">
          <span class="log-stat__number">${entries.length}</span>
          <span class="log-stat__label">${safeText(t('log.stats.total'))}</span>
        </div>
        <div class="log-stat">
          <span class="log-stat__number">${thisWeek}</span>
          <span class="log-stat__label">${safeText(t('log.stats.week'))}</span>
        </div>
        <div class="log-stat">
          <span class="log-stat__number">${distinctDays}</span>
          <span class="log-stat__label">${safeText(t('log.stats.days'))}</span>
        </div>
      </div>
      ${
        todayIsOpen
          ? `<div class="log-active">
              <div class="log-active__text">
                <span class="log-active__icon">${icon('draw')}</span>
                <div>
                  <span class="log-active__label">${safeText(t('log.todayActive'))}</span>
                  <span class="log-active__mission">${safeText(activeMissionText)}</span>
                </div>
              </div>
              <a class="btn btn--primary btn--small" href="#/" data-link>${safeText(t('log.todayActiveCta'))} ${icon('arrowRight')}</a>
            </div>`
          : ''
      }
      <div class="log-toolbar">
        <h2>${safeText(t('log.historyTitle'))}</h2>
        ${
          entries.length
            ? `<button class="btn btn--ghost btn--small" type="button" data-action="clear-log">${icon('trash')} ${safeText(
                t('log.clear'),
              )}</button>`
            : ''
        }
      </div>
      ${entries.length ? `<div class="log-list">${entries.map((entry) => renderLogEntry(entry)).join('')}</div>` : empty}
      ${entries.length ? `<p class="log-reminder">${safeText(t('log.reminder'))}</p>` : ''}
      <p class="log-privacy">${safeText(t('log.privacy'))}</p>
    </div>
  </div>`;
}

async function clearLog() {
  const confirmed = await confirmDialog(t('log.clearConfirm'), t('log.clear'));
  if (!confirmed) return;
  state.log = [];
  storage.remove(KEYS.log);
  if (state.today?.completed) saveToday(null);
  showToast(t('log.cleared'));
  if (state.route === '/log') renderRoute({ preserveScroll: true });
}

/* ── Poster ────────────────────────────────────────────────────────── */

function renderPosterSheet() {
  return `<div class="poster-sheet" aria-label="Today's Mission poster">
    <div class="poster-stars" aria-hidden="true"><span>✦</span><span>✦</span><span>✦</span><span>✦</span></div>
    <div class="poster-frame">
      <div class="poster-brand">
        <span class="poster-brand__mark">${brandMark()}</span>
        <div class="poster-brand__copy">
          <p class="poster-brand__name">Today's Mission</p>
          <p class="poster-brand__sub">Happiness Quest Guild · 幸福任务工会</p>
        </div>
        <span class="poster-badge">Happiness<br>Quest Guild</span>
      </div>
      <div class="poster-hero">
        <div>
          <h1 class="poster-headline">A tiny quest.<br><em>A brighter day.</em></h1>
          <p class="poster-headline-zh">一个小小的任务，让今天亮一点。</p>
          <p class="poster-blurb">Small missions for more connection, kindness and everyday joy.</p>
          <ul class="poster-checks">
            <li>${icon('check')} <span>More connection <span class="poster-check-zh">多一点连接</span></span></li>
            <li>${icon('check')} <span>More kindness <span class="poster-check-zh">多一点善意</span></span></li>
            <li>${icon('check')} <span>More everyday joy <span class="poster-check-zh">多一点日常快乐</span></span></li>
          </ul>
        </div>
        <div class="poster-qr-card">
          <div class="poster-qr" id="poster-qr" role="img" aria-label="QR code to open Today's Mission">
            <span aria-hidden="true">…</span>
          </div>
          <p class="poster-qr__caption">Scan to draw<span>扫码抽取每日任务</span></p>
        </div>
      </div>
      <div class="poster-steps">
        <div class="poster-steps__head">
          <h2>How to join</h2>
          <span>如何参与</span>
        </div>
        <div class="poster-step-grid">
          <div class="poster-step">
            <span class="poster-step__num">1</span>
            <div>
              <p class="poster-step__en">Scan the QR and draw a random daily mission.</p>
              <p class="poster-step__zh">扫码，随机领取一个今日任务。</p>
            </div>
          </div>
          <div class="poster-step">
            <span class="poster-step__num">2</span>
            <div>
              <p class="poster-step__en">Complete it during the day.</p>
              <p class="poster-step__zh">在一天中完成它。</p>
            </div>
          </div>
          <div class="poster-step">
            <span class="poster-step__num">3</span>
            <div>
              <p class="poster-step__en">Optionally share a few words and one photo.</p>
              <p class="poster-step__zh">可选地分享几句话和一张照片。</p>
            </div>
          </div>
          <div class="poster-step">
            <span class="poster-step__num">4</span>
            <div>
              <p class="poster-step__en">Come back the next day for a small candy.</p>
              <p class="poster-step__zh">第二天可以来领一颗小糖果。</p>
            </div>
          </div>
        </div>
      </div>
      <div class="poster-kinds">
        <div class="poster-kinds__head">
          <h2>Four kinds of quests</h2>
          <span>四种小任务</span>
        </div>
        <div class="poster-kind-grid">
          <div class="poster-kind">
            <span class="poster-kind__icon">${icon('chat')}</span>
            <strong>Connect</strong>
            <span>社交连接</span>
          </div>
          <div class="poster-kind">
            <span class="poster-kind__icon">${icon('sun')}</span>
            <strong>Notice</strong>
            <span>个人幸福</span>
          </div>
          <div class="poster-kind">
            <span class="poster-kind__icon">${icon('heart')}</span>
            <strong>Give</strong>
            <span>善意行动</span>
          </div>
          <div class="poster-kind">
            <span class="poster-kind__icon">${icon('starFilled')}</span>
            <strong>Rare SSR</strong>
            <span>隐藏任务</span>
          </div>
        </div>
      </div>
      <div class="poster-bottom">
        <p class="poster-bottom__booth">Self-service booth · outside the cafeteria<span>自助小摊 · 食堂外</span></p>
        <p class="poster-bottom__note">
          <strong>Voluntary. Anonymous. No comments or rankings.</strong>
          Sharing is not required to receive a reward.<br>
          自愿参与，匿名分享，不设评论与排名。不分享也可以领取奖励。
          <span class="poster-bottom__credit">A Happiness Project by Steven, Shawn &amp; Jay</span>
        </p>
      </div>
    </div>
  </div>`;
}

function renderPosterPage() {
  return `<div class="poster-page">
    <div class="poster-toolbar">
      <div class="poster-toolbar__left">
        <a class="poster-toolbar__back" href="#/" data-link aria-label="${escapeHtml(t('poster.backToSite'))}">${icon('arrowLeft')}</a>
        <div class="poster-toolbar__title">
          <strong>${safeText(t('poster.title'))}</strong>
          <span>${safeText(t('poster.toolbarSub'))}</span>
        </div>
      </div>
      <div class="poster-toolbar__actions">
        <button class="btn btn--ghost btn--small" type="button" data-action="copy-poster-url">${icon('copy')} ${safeText(
          t('actions.copyLink'),
        )}</button>
        <button class="btn btn--primary btn--small" type="button" data-action="print-poster">${icon('printer')} ${safeText(
          t('actions.print'),
        )}</button>
      </div>
    </div>
    <div class="poster-info">
      <div>
        <p class="poster-info__label">${safeText(t('poster.urlLabel'))}</p>
        <p class="poster-info__url" id="poster-url">${safeText(t('common.loading'))}</p>
        <div class="poster-url-choice" id="poster-url-choice" hidden>
          <label for="poster-url-select">${safeText(t('poster.chooseUrl'))}</label>
          <select id="poster-url-select"></select>
        </div>
        <p class="poster-info__note" id="poster-note">${safeText(t('poster.qrNote'))}</p>
      </div>
      <p class="poster-info__note">${safeText(t('poster.printHint'))}</p>
    </div>
    <div class="poster-wrap">${renderPosterSheet()}</div>
  </div>`;
}

function lanUrlScore(url) {
  try {
    const host = new URL(url).hostname;
    if (host.startsWith('192.168.')) return 4;
    if (host.startsWith('10.')) return 3;
    if (/^172\.(1[6-9]|2\d|3[01])\./.test(host)) return 3;
    if (host.startsWith('169.254.')) return 0;
    return 1;
  } catch {
    return 0;
  }
}

function choosePosterUrl(config) {
  if (config?.publicUrl) {
    return { candidates: [config.publicUrl], note: t('poster.qrNote'), warning: false };
  }
  const host = location.hostname;
  const isLocal =
    host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === '[::1]';
  if (isLocal && Array.isArray(config?.lanUrls) && config.lanUrls.length) {
    const sorted = [...new Set(config.lanUrls)].sort((a, b) => lanUrlScore(b) - lanUrlScore(a));
    return { candidates: sorted, note: t('poster.lanNote'), warning: false };
  }
  const siteHome = frontendBaseUrl();
  if (isLocal) {
    return { candidates: [siteHome], note: t('poster.localNote'), warning: true };
  }
  return { candidates: [siteHome], note: t('poster.qrNote'), warning: false };
}

function generatePosterQr(url) {
  const container = $('poster-qr');
  if (!container) return;
  if (typeof window.qrcode !== 'function') {
    container.textContent = '';
    const message = document.createElement('span');
    message.textContent = t('poster.qrError');
    container.appendChild(message);
    return;
  }
  try {
    const qr = window.qrcode(0, 'M');
    qr.addData(url);
    qr.make();
    container.innerHTML = qr.createSvgTag({ cellSize: 4, margin: 1, scalable: true });
  } catch {
    container.textContent = '';
    const message = document.createElement('span');
    message.textContent = t('poster.qrError');
    container.appendChild(message);
  }
}

async function initPoster() {
  let config = state.config;
  if (!config) {
    try {
      config = await api('/api/config');
      state.config = config;
    } catch {
      config = { publicUrl: null, lanUrls: [] };
    }
  }
  if (state.route !== '/poster') return;

  const chosen = choosePosterUrl(config);
  const candidates = [...new Set(chosen.candidates)];
  const applyUrl = (url) => {
    state.posterUrl = url;
    const urlElement = $('poster-url');
    if (urlElement) urlElement.textContent = url;
    const note = $('poster-note');
    if (note) {
      note.textContent = chosen.note;
      note.classList.toggle('poster-info__note--warn', chosen.warning);
    }
    generatePosterQr(url);
    const qr = $('poster-qr');
    if (qr) qr.setAttribute('aria-label', `${t('poster.urlLabel')}: ${url}`);
  };

  const choiceWrap = $('poster-url-choice');
  const select = $('poster-url-select');
  if (choiceWrap && select) {
    if (candidates.length > 1) {
      select.innerHTML = candidates
        .map((url) => `<option value="${escapeHtml(url)}">${escapeHtml(url)}</option>`)
        .join('');
      select.value = candidates[0];
      choiceWrap.hidden = false;
      select.onchange = () => applyUrl(select.value);
    } else {
      select.innerHTML = '';
      choiceWrap.hidden = true;
      select.onchange = null;
    }
  }
  applyUrl(candidates[0]);
}

function legacyCopy(text) {
  const field = document.createElement('textarea');
  field.value = text;
  field.setAttribute('readonly', '');
  field.style.position = 'fixed';
  field.style.opacity = '0';
  document.body.appendChild(field);
  field.select();
  let copied = false;
  try {
    copied = document.execCommand('copy');
  } catch {
    copied = false;
  }
  field.remove();
  return copied;
}

async function copyPosterUrl() {
  if (!state.posterUrl) return;
  try {
    await navigator.clipboard.writeText(state.posterUrl);
    showToast(t('actions.copied'));
  } catch {
    if (legacyCopy(state.posterUrl)) showToast(t('actions.copied'));
    else showToast(t('common.genericError'), 'error');
  }
}

/* ── Chrome, routing and events ────────────────────────────────────── */

function closeAllDialogs() {
  if (activeConfirm) activeConfirm(false);
  document.querySelectorAll('dialog[open]').forEach((dialog) => {
    if (dialog.id === 'confirm-dialog') return;
    dialog.close();
  });
}

function applyNav(meta) {
  document.querySelectorAll('[data-nav]').forEach((element) => {
    if (meta?.nav && element.getAttribute('data-nav') === meta.nav) {
      element.setAttribute('aria-current', 'page');
    } else {
      element.removeAttribute('aria-current');
    }
  });
}

function renderRoute({ preserveScroll = false } = {}) {
  closeAllDialogs();
  const rawPath = currentRoutePath();
  const meta = ROUTE_META[rawPath];
  lastRenderedLocation = `${location.pathname}${location.search}${location.hash}`;
  const main = $('main');
  if (!main) return;

  state.route = rawPath;
  state.today = readToday();
  state.log = readLog();
  state.recent = readRecent();
  document.body.dataset.route = meta?.name || 'notfound';
  applyNav(meta);
  document.title = meta ? t(meta.title) : t('common.notFound');

  const scrollY = window.scrollY;
  if (!meta) {
    main.innerHTML = `<div class="page-shell">
      <div class="empty-state" style="min-height:420px">
        <span class="empty-state__icon">${icon('compass')}</span>
        <h3>${safeText(t('common.notFound'))}</h3>
        <a class="btn btn--primary" href="#/" data-link>${icon('arrowLeft')} ${safeText(t('common.backHome'))}</a>
      </div>
    </div>`;
  } else if (rawPath === '/') {
    main.innerHTML = renderDrawPage();
    requestAnimationFrame(() => $('quest-card')?.classList.remove('no-transition'));
    if (!state.missions.length) {
      ensureMissions().catch(() => {});
    }
  } else if (rawPath === '/community') {
    main.innerHTML = renderCommunityPage();
    loadCommunityFeed();
  } else if (rawPath === '/submit') {
    main.innerHTML = renderSubmitPage();
    loadSubmitPageData();
  } else if (rawPath === '/log') {
    main.innerHTML = renderLogPage();
  } else if (rawPath === '/poster') {
    main.innerHTML = renderPosterPage();
    initPoster();
  }

  if (preserveScroll) {
    requestAnimationFrame(() => window.scrollTo({ top: scrollY, behavior: 'auto' }));
  } else {
    window.scrollTo({ top: 0, behavior: 'auto' });
  }
}

function navigate(path, { replace = false, filter = null, preserveScroll = false } = {}) {
  let target = String(path || '/').trim();
  if (target.startsWith('#')) target = target.slice(1);
  if (!target.startsWith('/')) target = `/${target}`;
  const route = normalizeRoutePath(target);

  if (filter) state.feedFilter = filter;
  else if (route === '/community') state.feedFilter = 'all';

  const nextHash = `#${target}`;
  if (location.hash !== nextHash) {
    if (replace) history.replaceState({}, '', nextHash);
    else history.pushState({}, '', nextHash);
  }
  renderRoute({ preserveScroll });
  const main = $('main');
  if (main) main.focus({ preventScroll: true });
}

function switchLanguage() {
  state.lang = state.lang === 'en' ? 'zh' : 'en';
  setLanguage(state.lang);
  applyStaticI18n();
  renderRoute({ preserveScroll: true });
}

function confirmDialog(message, confirmLabel) {
  const dialog = $('confirm-dialog');
  const okButton = $('confirm-ok');
  const cancelButton = $('confirm-cancel');
  const messageElement = $('confirm-message');
  if (!dialog || !okButton || !cancelButton || !messageElement) return Promise.resolve(false);

  return new Promise((resolve) => {
    let finished = false;
    const finish = (value) => {
      if (finished) return;
      finished = true;
      activeConfirm = null;
      okButton.onclick = null;
      cancelButton.onclick = null;
      dialog.oncancel = null;
      dialog.close();
      resolve(value);
    };
    activeConfirm = finish;
    messageElement.textContent = message;
    okButton.textContent = confirmLabel || t('actions.delete');
    cancelButton.textContent = t('actions.cancel');
    okButton.onclick = () => finish(true);
    cancelButton.onclick = () => finish(false);
    dialog.oncancel = (event) => {
      event.preventDefault();
      finish(false);
    };
    dialog.showModal();
  });
}

function openLightbox(src, alt) {
  let safeSrc = '';
  try {
    const parsed = new URL(src, location.href);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') safeSrc = parsed.href;
  } catch {
    safeSrc = '';
  }
  if (!safeSrc) return;
  const dialog = $('lightbox');
  const image = $('lightbox-img');
  const caption = $('lightbox-caption');
  if (!dialog || !image) return;
  image.src = safeSrc;
  image.alt = alt || t('community.photoAlt');
  if (caption) caption.textContent = alt || t('community.photoAlt');
  dialog.showModal();
}

async function deletePostById(postId) {
  const confirmed = await confirmDialog(t('community.deleteConfirm'), t('actions.delete'));
  if (!confirmed) return;
  try {
    await api(`/api/posts/${encodeURIComponent(postId)}`, { method: 'DELETE' });
    showToast(t('community.deleted'));
    if (state.route === '/community') await loadCommunityFeed();
  } catch {
    showToast(t('community.deleteError'), 'error');
  }
}

function handleAction(action, element) {
  switch (action) {
    case 'draw':
      drawMission(false);
      break;
    case 'redraw':
      drawMission(true);
      break;
    case 'complete':
      completeMission();
      break;
    case 'share-current':
      openComposer({ missionId: element?.dataset?.missionId || '' });
      break;
    case 'open-log':
      navigate('/log');
      break;
    case 'clear-log':
      clearLog();
      break;
    case 'retry-feed':
      loadCommunityFeed();
      break;
    case 'retry-missions':
      ensureMissions(true)
        .then(() => {
          refreshMissionViews();
          if (state.route === '/') updateQuestUI();
        })
        .catch(() => showToast(t('common.networkError'), 'error'));
      break;
    case 'print-poster':
      window.print();
      break;
    case 'copy-poster-url':
      copyPosterUrl();
      break;
    default:
      break;
  }
}

function bindEvents() {
  document.addEventListener('click', (event) => {
    const target = event.target instanceof Element ? event.target : null;
    if (!target) return;

    const link = target.closest('a[data-link]');
    if (link && event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) {
      const href = link.getAttribute('href');
      if (href && href.startsWith('#')) {
        event.preventDefault();
        navigate(href);
        return;
      }
      if (href && href.startsWith('/')) {
        event.preventDefault();
        navigate(href);
        return;
      }
    }

    const openComposerButton = target.closest('[data-open-compose]');
    if (openComposerButton) {
      event.preventDefault();
      openComposer({ missionId: openComposerButton.getAttribute('data-mission-id') || '' });
      return;
    }

    const closeButton = target.closest('[data-close-dialog]');
    if (closeButton) {
      closeButton.closest('dialog')?.close();
      return;
    }

    const closeLightbox = target.closest('[data-close-lightbox]');
    if (closeLightbox) {
      closeLightbox.closest('dialog')?.close();
      return;
    }

    const tab = target.closest('[data-feed-filter]');
    if (tab) {
      changeFeedFilter(tab.getAttribute('data-feed-filter') || 'all');
      return;
    }

    const likeButton = target.closest('[data-like]');
    if (likeButton) {
      toggleLike(likeButton.getAttribute('data-like') || '', likeButton);
      return;
    }

    const deleteButton = target.closest('[data-delete-post]');
    if (deleteButton) {
      deletePostById(deleteButton.getAttribute('data-delete-post') || '');
      return;
    }

    const imageTrigger = target.closest('[data-lightbox-src]');
    if (imageTrigger) {
      openLightbox(
        imageTrigger.getAttribute('data-lightbox-src') || '',
        imageTrigger.getAttribute('data-lightbox-alt') || '',
      );
      return;
    }

    const card = target.closest('#quest-card.is-front');
    if (card) {
      drawMission(false);
      return;
    }

    const actionElement = target.closest('[data-action]');
    if (actionElement) {
      handleAction(actionElement.getAttribute('data-action') || '', actionElement);
    }
  });

  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    const target = event.target instanceof Element ? event.target : null;
    const card = target?.closest('#quest-card.is-front');
    if (!card) return;
    event.preventDefault();
    drawMission(false);
  });

  document.addEventListener('submit', (event) => {
    const form = event.target;
    if (!(form instanceof HTMLFormElement)) return;
    if (form.id === 'compose-form') {
      event.preventDefault();
      handleComposeSubmit();
    } else if (form.id === 'submit-mission-form') {
      event.preventDefault();
      handleSubmitMission();
    }
  });

  document.addEventListener('input', (event) => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    if (target.id === 'compose-text') {
      updateComposeCount();
      hideComposeError();
    }
    if (target.closest('#submit-mission-form') || target.closest('#compose-form')) {
      hideComposeError();
      if (target.closest('#submit-mission-form')) hideSubmitError();
    }
  });

  $('lang-toggle')?.addEventListener('click', switchLanguage);

  $('compose-photo')?.addEventListener('change', handleComposePhotoChange);
  $('photo-remove')?.addEventListener('click', () => {
    resetComposeImage();
    hideComposeError();
  });

  for (const dialogId of ['compose-dialog', 'confirm-dialog', 'lightbox']) {
    const dialog = $(dialogId);
    if (!dialog) continue;
    dialog.addEventListener('click', (event) => {
      if (event.target !== dialog) return;
      if (dialogId === 'confirm-dialog' && activeConfirm) {
        activeConfirm(false);
      } else {
        dialog.close();
      }
    });
  }

  const handleLocationChange = () => {
    const key = `${location.pathname}${location.search}${location.hash}`;
    if (key === lastRenderedLocation) return;
    renderRoute();
  };
  window.addEventListener('popstate', handleLocationChange);
  window.addEventListener('hashchange', handleLocationChange);

  window.addEventListener('focus', () => {
    if (state.route === '/' && state.today && state.today.date !== localDateString()) {
      state.today = null;
      storage.remove(KEYS.today);
      updateQuestUI();
    }
  });
}

function init() {
  state.lang = detectLanguage();
  setLanguage(state.lang);
  state.today = readToday();
  state.log = readLog();
  state.recent = readRecent();
  getDeviceId();
  applyStaticI18n();
  applyStaticIcons();
  prepareRouteLocation();
  bindEvents();
  renderRoute();
  ensureMissions().catch(() => {});
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init, { once: true });
} else {
  init();
}
