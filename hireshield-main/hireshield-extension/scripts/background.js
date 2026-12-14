/**
 * HireShield AI — Manifest V3 Background Service Worker
 * Coordinates on-demand script injection, analysis execution, session caching, and badge status.
 */

import { DEFAULT_CONFIG, analyzeRecruitmentPage, checkBackendHealth } from '../services/api.js';

const CONFIG_STORAGE_KEY = 'hireshield_config';
const SESSION_LATEST_KEY = 'hireshield_latest_scan';

const CONTENT_MODULE_FILES = [
  'utils/sanitize.js',
  'extractors/generic.js',
  'extractors/linkedin.js',
  'extractors/internshala.js',
  'extractors/company.js',
  'detectors/website-authenticity.js',
  'scripts/content.js'
];

const UNSUPPORTED_PREFIXES = [
  'chrome://',
  'chrome-extension://',
  'edge://',
  'about:',
  'view-source:',
  'devtools://',
  'data:',
  'javascript:'
];

const UNSUPPORTED_HOSTS = new Set([
  'chromewebstore.google.com',
  'chrome.google.com'
]);

const BADGE_STYLE = {
  low: { text: 'LOW', color: '#2D5632' },
  moderate: { text: 'MOD', color: '#734F10' },
  high: { text: 'HIGH', color: '#8C332D' },
  critical: { text: 'CRIT', color: '#6E221E' }
};

const memorySessionFallback = new Map();

export function isUnsupportedUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') {
    return { unsupported: true, reason: 'No active page URL detected.' };
  }
  const lower = rawUrl.toLowerCase();
  if (UNSUPPORTED_PREFIXES.some((p) => lower.startsWith(p))) {
    return { unsupported: true, reason: 'Browser internal pages cannot be inspected by extensions.' };
  }
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:' && parsed.protocol !== 'file:') {
      return { unsupported: true, reason: `Unsupported URL protocol (${parsed.protocol}).` };
    }
    if (UNSUPPORTED_HOSTS.has(parsed.hostname.toLowerCase()) && parsed.pathname.includes('/webstore')) {
      return { unsupported: true, reason: 'Chrome Web Store pages are restricted by browser security policy.' };
    }
    return { unsupported: false, reason: null, parsed };
  } catch {
    return { unsupported: true, reason: 'Invalid or unreadable page URL.' };
  }
}

async function getConfig() {
  try {
    const stored = await chrome.storage.local.get(CONFIG_STORAGE_KEY);
    return { ...DEFAULT_CONFIG, ...(stored?.[CONFIG_STORAGE_KEY] || {}) };
  } catch {
    return { ...DEFAULT_CONFIG };
  }
}

async function saveSessionResult(tabId, result) {
  const tabKey = `hireshield_scan_tab_${tabId}`;
  const payload = { [tabKey]: result, [SESSION_LATEST_KEY]: result };
  memorySessionFallback.set(tabKey, result);
  memorySessionFallback.set(SESSION_LATEST_KEY, result);
  try {
    if (chrome.storage?.session) {
      await chrome.storage.session.set(payload);
    }
  } catch {
    // Non-fatal; memory fallback remains available during worker lifetime
  }
}

async function getSessionResult(tabId) {
  const key = tabId ? `hireshield_scan_tab_${tabId}` : SESSION_LATEST_KEY;
  try {
    if (chrome.storage?.session) {
      const data = await chrome.storage.session.get(key);
      if (data?.[key]) return data[key];
    }
  } catch {
    // Fall through to memory cache
  }
  return memorySessionFallback.get(key) || null;
}

async function ensureContentScriptsInjected(tabId) {
  try {
    const pong = await chrome.tabs.sendMessage(tabId, { type: 'HIRESHIELD_PING' });
    if (pong?.ok) return;
  } catch {
    // Not injected yet; proceed with on-demand injection
  }

  await chrome.scripting.executeScript({
    target: { tabId },
    files: CONTENT_MODULE_FILES
  });
}

async function updateTabBadge(tabId, riskLevel) {
  const style = BADGE_STYLE[riskLevel];
  if (!style || !chrome.action) return;
  try {
    await chrome.action.setBadgeText({ tabId, text: style.text });
    await chrome.action.setBadgeBackgroundColor({ tabId, color: style.color });
    if (typeof chrome.action.setBadgeTextColor === 'function') {
      await chrome.action.setBadgeTextColor({ tabId, color: '#FFFFFF' });
    }
  } catch {
    // Tab may have closed
  }
}

async function clearActionBadges(preferredTabId) {
  if (!chrome.action?.setBadgeText) return;
  try {
    if (typeof chrome.tabs?.query === 'function') {
      const tabs = await chrome.tabs.query({});
      await Promise.all(
        tabs
          .filter((t) => typeof t?.id === 'number')
          .map((t) => chrome.action.setBadgeText({ tabId: t.id, text: '' }).catch(() => {}))
      );
      return;
    }
    if (typeof preferredTabId === 'number') {
      await chrome.action.setBadgeText({ tabId: preferredTabId, text: '' });
    }
  } catch {
    // Non-fatal
  }
}

async function runScanForTab(tabId, tabUrl) {
  const check = isUnsupportedUrl(tabUrl);
  if (check.unsupported) {
    throw new Error(check.reason);
  }

  try {
    await ensureContentScriptsInjected(tabId);
  } catch (err) {
    if (String(tabUrl).startsWith('file://')) {
      throw new Error('Cannot inspect local file:// pages unless "Allow access to file URLs" is enabled in chrome://extensions.');
    }
    throw new Error(`Unable to attach inspector to this page (${err?.message || 'permission denied'}).`);
  }

  const inspection = await chrome.tabs.sendMessage(tabId, { type: 'HIRESHIELD_INSPECT_PAGE' });
  if (!inspection?.ok || !inspection.data) {
    throw new Error(inspection?.error || 'Page inspection returned no structured data.');
  }

  const config = await getConfig();
  const analysis = await analyzeRecruitmentPage(inspection.data, config);
  await saveSessionResult(tabId, analysis);
  await updateTabBadge(tabId, analysis.risk_level);

  console.info(
    `[HireShield] Scan complete for ${check.parsed.hostname}: level=${analysis.risk_level}, score=${analysis.risk_score}, mode=${analysis.source_mode}`
  );

  return analysis;
}

if (typeof chrome !== 'undefined' && chrome.runtime) {
  chrome.runtime.onInstalled.addListener(async () => {
    try {
      const existing = await chrome.storage.local.get(CONFIG_STORAGE_KEY);
      if (!existing?.[CONFIG_STORAGE_KEY]) {
        await chrome.storage.local.set({ [CONFIG_STORAGE_KEY]: { ...DEFAULT_CONFIG } });
      }
      console.info('[HireShield] Extension initialized.');
    } catch (err) {
      console.warn('[HireShield] Config initialization skipped:', err?.message);
    }
  });

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (!message || typeof message.type !== 'string') return false;

    if (message.type === 'HIRESHIELD_RUN_SCAN') {
      runScanForTab(message.tabId, message.tabUrl)
        .then((result) => sendResponse({ ok: true, result }))
        .catch((err) => sendResponse({ ok: false, error: err?.message || 'Scan failed.' }));
      return true;
    }

    if (message.type === 'HIRESHIELD_GET_SCAN_RESULT') {
      getSessionResult(message.tabId)
        .then((result) => sendResponse({ ok: true, result }))
        .catch((err) => sendResponse({ ok: false, error: err?.message || 'Failed to load result.' }));
      return true;
    }

    if (message.type === 'HIRESHIELD_CLEAR_CACHE') {
      memorySessionFallback.clear();
      Promise.all([
        Promise.resolve(chrome.storage?.session?.clear?.()),
        clearActionBadges(message.tabId)
      ])
        .then(() => sendResponse({ ok: true }))
        .catch(() => sendResponse({ ok: true }));
      return true;
    }

    if (message.type === 'HIRESHIELD_TEST_BACKEND') {
      checkBackendHealth(message.apiBaseUrl)
        .then((health) => sendResponse({ ok: health.ok, message: health.message }))
        .catch((err) => sendResponse({ ok: false, message: err?.message || 'Health check failed.' }));
      return true;
    }

    return false;
  });
}
