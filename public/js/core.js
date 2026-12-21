const DEVICE_KEY = 'tm.device.v1';
const memoryStore = new Map();

function readRaw(key) {
  try {
    return localStorage.getItem(key);
  } catch {
    return memoryStore.get(key) ?? null;
  }
}

function writeRaw(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch {
    memoryStore.set(key, value);
  }
}

function removeRaw(key) {
  try {
    localStorage.removeItem(key);
  } catch {
    memoryStore.delete(key);
  }
}

export const storage = {
  get(key, fallback = null) {
    const raw = readRaw(key);
    if (raw === null) return fallback;
    try {
      return JSON.parse(raw);
    } catch {
      return fallback;
    }
  },
  set(key, value) {
    writeRaw(key, JSON.stringify(value));
  },
  remove(key) {
    removeRaw(key);
  },
  text(key, fallback = null) {
    return readRaw(key) ?? fallback;
  },
  setText(key, value) {
    writeRaw(key, value);
  },
};

export function getDeviceId() {
  let id = readRaw(DEVICE_KEY);
  if (id && /^[A-Za-z0-9_-]{16,80}$/.test(id)) return id;
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    id = crypto.randomUUID();
  } else {
    id = `tm-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 14)}`;
  }
  writeRaw(DEVICE_KEY, id);
  return id;
}

export function localDateString(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function formatLongDate(dateString, language = 'en') {
  const date = new Date(`${dateString}T12:00:00`);
  if (Number.isNaN(date.getTime())) return dateString;
  return new Intl.DateTimeFormat(language === 'zh' ? 'zh-CN' : 'en', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }).format(date);
}

export function formatShortDate(isoString, language = 'en') {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat(language === 'zh' ? 'zh-CN' : 'en', {
    month: 'short',
    day: 'numeric',
  }).format(date);
}

export function formatPostTime(isoString, language = 'en') {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return '';
  const seconds = Math.round((Date.now() - date.getTime()) / 1000);
  if (seconds < 45) return language === 'zh' ? '刚刚' : 'just now';
  const formatter = new Intl.RelativeTimeFormat(language === 'zh' ? 'zh-CN' : 'en', {
    numeric: 'auto',
  });
  if (seconds < 3600) return formatter.format(-Math.round(seconds / 60), 'minute');
  if (seconds < 86400) return formatter.format(-Math.round(seconds / 3600), 'hour');
  if (seconds < 86400 * 7) return formatter.format(-Math.round(seconds / 86400), 'day');
  return formatShortDate(isoString, language);
}

export function escapeHtml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function shuffle(items) {
  const array = [...items];
  for (let i = array.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [array[i], array[j]] = [array[j], array[i]];
  }
  return array;
}

export function getApiBase() {
  const configured = window.TM_CONFIG?.apiBase;
  return typeof configured === 'string' ? configured.replace(/\/+$/, '') : '';
}

export function apiUrl(path) {
  if (!path) return getApiBase();
  if (/^https?:\/\//i.test(path)) return path;
  const base = getApiBase();
  if (!base) return path;
  return `${base}${path.startsWith('/') ? path : `/${path}`}`;
}

export function frontendBaseUrl() {
  try {
    return new URL('./', location.href).href;
  } catch {
    return `${location.origin}/`;
  }
}

export function resolveImageUrl(url) {
  const safe = safeImageUrl(url);
  if (!safe) return '';
  if (safe.startsWith('/uploads/')) {
    return `${getApiBase()}${safe}`;
  }
  try {
    return new URL(safe.replace(/^\//, ''), frontendBaseUrl()).href;
  } catch {
    return safe;
  }
}

export async function api(path, options = {}) {
  const headers = new Headers(options.headers || {});
  if (!headers.has('x-device-id')) headers.set('x-device-id', getDeviceId());
  if (options.body !== undefined && !headers.has('content-type')) {
    headers.set('content-type', 'application/json');
  }
  let response;
  try {
    response = await fetch(apiUrl(path), {
      method: options.method || 'GET',
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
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

export function canShowImageError(error) {
  return error && (error.code === 'IMAGE_TOO_LARGE' || error.code === 'INVALID_IMAGE');
}

const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const ALLOWED_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

export async function prepareImage(file) {
  if (!file) throw new Error('IMAGE_MISSING');
  if (!ALLOWED_IMAGE_TYPES.has(file.type)) {
    const error = new Error('IMAGE_TYPE');
    error.code = 'IMAGE_TYPE';
    throw error;
  }
  if (file.size > MAX_IMAGE_BYTES) {
    const error = new Error('IMAGE_TOO_LARGE');
    error.code = 'IMAGE_TOO_LARGE';
    throw error;
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.decoding = 'async';
    image.src = objectUrl;
    await new Promise((resolve, reject) => {
      image.onload = resolve;
      image.onerror = () => reject(new Error('IMAGE_DECODE'));
    });

    const longest = Math.max(image.naturalWidth || image.width, image.naturalHeight || image.height);
    const maxDimension = 1600;
    const scale = longest > maxDimension ? maxDimension / longest : 1;
    const width = Math.max(1, Math.round((image.naturalWidth || image.width) * scale));
    const height = Math.max(1, Math.round((image.naturalHeight || image.height) * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, width, height);
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = 'high';
    context.drawImage(image, 0, 0, width, height);

    let quality = 0.84;
    let dataUrl = canvas.toDataURL('image/jpeg', quality);
    while (dataUrl.length > 3_800_000 && quality > 0.5) {
      quality -= 0.1;
      dataUrl = canvas.toDataURL('image/jpeg', quality);
    }
    if (dataUrl.length > 4_800_000) {
      const smaller = document.createElement('canvas');
      const ratio = Math.sqrt(4_200_000 / dataUrl.length);
      smaller.width = Math.max(1, Math.round(width * ratio));
      smaller.height = Math.max(1, Math.round(height * ratio));
      const smallerContext = smaller.getContext('2d');
      smallerContext.fillStyle = '#ffffff';
      smallerContext.fillRect(0, 0, smaller.width, smaller.height);
      smallerContext.drawImage(canvas, 0, 0, smaller.width, smaller.height);
      dataUrl = smaller.toDataURL('image/jpeg', 0.78);
    }
    return dataUrl;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export function safeImageUrl(url) {
  if (!url) return '';
  return /^\/(?:uploads|assets)\/[A-Za-z0-9._/-]+$/.test(url) ? url : '';
}

export function prefersReducedMotion() {
  return window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches ?? false;
}
