/**
 * HireShield AI — Popup Controller
 * Manages active tab inspection state, settings persistence, and safe DOM rendering.
 */

import { DEFAULT_CONFIG, normalizeBaseUrl } from '../services/api.js';
import {
  PAGE_TYPE_LABELS,
  CREDIBILITY_MAP,
  AUTHENTICITY_MAP,
  formatModelLabel,
  formatConfidenceDisplay,
  getRiskPresentation
} from '../utils/presentation.js';

const CONFIG_STORAGE_KEY = 'hireshield_config';

const els = {
  modeBadge: document.getElementById('modeBadge'),
  mainArea: document.querySelector('.main-area'),
  settingsToggleBtn: document.getElementById('settingsToggleBtn'),
  closeSettingsBtn: document.getElementById('closeSettingsBtn'),
  settingsPanel: document.getElementById('settingsPanel'),
  modeMockBtn: document.getElementById('modeMockBtn'),
  modeApiBtn: document.getElementById('modeApiBtn'),
  apiUrlGroup: document.getElementById('apiUrlGroup'),
  apiBaseUrlInput: document.getElementById('apiBaseUrlInput'),
  settingsStatus: document.getElementById('settingsStatus'),
  testBackendBtn: document.getElementById('testBackendBtn'),
  saveSettingsBtn: document.getElementById('saveSettingsBtn'),
  clearCacheBtn: document.getElementById('clearCacheBtn'),

  currentDomain: document.getElementById('currentDomain'),
  pageTypeBadge: document.getElementById('pageTypeBadge'),

  readyState: document.getElementById('readyState'),
  scanningState: document.getElementById('scanningState'),
  unsupportedState: document.getElementById('unsupportedState'),
  errorState: document.getElementById('errorState'),
  resultsState: document.getElementById('resultsState'),

  scanBtn: document.getElementById('scanBtn'),
  scanningStageText: document.getElementById('scanningStageText'),
  unsupportedReason: document.getElementById('unsupportedReason'),
  errorMessage: document.getElementById('errorMessage'),
  retryScanBtn: document.getElementById('retryScanBtn'),
  switchMockBtn: document.getElementById('switchMockBtn'),

  scoreDial: document.getElementById('scoreDial'),
  riskScoreValue: document.getElementById('riskScoreValue'),
  riskLevelBadge: document.getElementById('riskLevelBadge'),
  modelConfidenceText: document.getElementById('modelConfidenceText'),
  modelPredictionText: document.getElementById('modelPredictionText'),
  jobHeadlineText: document.getElementById('jobHeadlineText'),
  uncertaintyNote: document.getElementById('uncertaintyNote'),

  credibilityStatus: document.getElementById('credibilityStatus'),
  credibilityHint: document.getElementById('credibilityHint'),
  authenticityStatus: document.getElementById('authenticityStatus'),
  findingsSummaryHint: document.getElementById('findingsSummaryHint'),
  topFindingsList: document.getElementById('topFindingsList'),

  openDetailedBtn: document.getElementById('openDetailedBtn'),
  rescanBtn: document.getElementById('rescanBtn')
};

let activeTab = null;
let currentConfig = { ...DEFAULT_CONFIG };
let draftMode = 'mock';

function showOnlyState(target) {
  const states = [
    els.readyState,
    els.scanningState,
    els.unsupportedState,
    els.errorState,
    els.resultsState
  ];
  for (const s of states) {
    s.classList.toggle('hidden', s !== target);
  }
}

function isTabUrlSupported(url) {
  if (!url) return { supported: false, reason: 'No active tab URL detected.' };
  const lower = url.toLowerCase();
  if (
    lower.startsWith('chrome://') ||
    lower.startsWith('chrome-extension://') ||
    lower.startsWith('edge://') ||
    lower.startsWith('about:') ||
    lower.startsWith('view-source:') ||
    lower.startsWith('devtools://')
  ) {
    return { supported: false, reason: 'Browser internal pages cannot be inspected.' };
  }
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:' && parsed.protocol !== 'file:') {
      return { supported: false, reason: `Unsupported protocol: ${parsed.protocol}` };
    }
    if (
      (parsed.hostname === 'chromewebstore.google.com' || parsed.hostname === 'chrome.google.com') &&
      parsed.pathname.includes('/webstore')
    ) {
      return { supported: false, reason: 'Chrome Web Store pages cannot be inspected.' };
    }
    return { supported: true, parsed };
  } catch {
    return { supported: false, reason: 'Unreadable page URL.' };
  }
}

async function loadConfig() {
  try {
    const data = await chrome.storage.local.get(CONFIG_STORAGE_KEY);
    currentConfig = { ...DEFAULT_CONFIG, ...(data?.[CONFIG_STORAGE_KEY] || {}) };
  } catch {
    currentConfig = { ...DEFAULT_CONFIG };
  }
  draftMode = currentConfig.analysisMode;
  renderConfigUI();
}

function renderConfigUI() {
  const isApi = draftMode === 'api';
  els.modeBadge.textContent = currentConfig.analysisMode === 'api' ? 'FastAPI' : 'Offline';
  els.modeMockBtn.classList.toggle('active', !isApi);
  els.modeApiBtn.classList.toggle('active', isApi);
  els.modeMockBtn.setAttribute('aria-checked', String(!isApi));
  els.modeApiBtn.setAttribute('aria-checked', String(isApi));
  els.modeMockBtn.tabIndex = isApi ? -1 : 0;
  els.modeApiBtn.tabIndex = isApi ? 0 : -1;
  els.apiUrlGroup.classList.toggle('hidden', !isApi);
  els.testBackendBtn.classList.toggle('hidden', !isApi);
  els.apiBaseUrlInput.value = currentConfig.apiBaseUrl || DEFAULT_CONFIG.apiBaseUrl;
}

function openSettings() {
  draftMode = currentConfig.analysisMode;
  renderConfigUI();
  els.settingsStatus.classList.add('hidden');
  els.settingsPanel.classList.remove('hidden');
  els.mainArea?.classList.add('hidden');
  els.settingsToggleBtn.setAttribute('aria-expanded', 'true');
  const focusTarget = draftMode === 'api' ? els.modeApiBtn : els.modeMockBtn;
  focusTarget.focus();
}

function closeSettings({ restoreFocus = true } = {}) {
  els.settingsPanel.classList.add('hidden');
  els.mainArea?.classList.remove('hidden');
  els.settingsToggleBtn.setAttribute('aria-expanded', 'false');
  els.settingsStatus.classList.add('hidden');
  draftMode = currentConfig.analysisMode;
  renderConfigUI();
  if (restoreFocus) {
    els.settingsToggleBtn.focus();
  }
}

function setSettingsFeedback(message, tone = '') {
  els.settingsStatus.textContent = message;
  els.settingsStatus.className = `settings-status${tone ? ` ${tone}` : ''}`;
  els.settingsStatus.classList.remove('hidden');
}

function createFindingRow({ categoryLabel, badgeClass, badgeText, evidence, explanation }) {
  const li = document.createElement('li');
  li.className = 'finding-row';

  const topRow = document.createElement('div');
  topRow.className = 'finding-top';

  const catSpan = document.createElement('span');
  catSpan.className = 'finding-cat';
  catSpan.textContent = categoryLabel;

  const sevBadge = document.createElement('span');
  sevBadge.className = badgeClass;
  sevBadge.textContent = badgeText;

  topRow.appendChild(catSpan);
  topRow.appendChild(sevBadge);
  li.appendChild(topRow);

  if (evidence) {
    const evP = document.createElement('p');
    evP.className = 'finding-evidence';
    evP.textContent = evidence;
    evP.title = evidence;
    li.appendChild(evP);
  }

  if (explanation) {
    const expP = document.createElement('p');
    expP.className = 'finding-explanation';
    expP.textContent = explanation;
    li.appendChild(expP);
  }

  return li;
}

function renderResultsSummary(analysis) {
  const presentation = getRiskPresentation(analysis);
  els.scoreDial.dataset.level = presentation.dialLevel;
  els.riskScoreValue.textContent = String(analysis.risk_score ?? 0);

  els.riskLevelBadge.textContent = presentation.badgeLabel;
  els.riskLevelBadge.className = presentation.badgeClass;

  const confDisplay = formatConfidenceDisplay(analysis.model_prediction?.confidence, analysis.source_mode);
  els.modelConfidenceText.textContent = confDisplay.popupText;

  els.modelPredictionText.textContent = formatModelLabel(analysis.model_prediction?.label);
  els.uncertaintyNote.textContent = presentation.uncertaintyLine;

  const overview = analysis.extracted_overview || {};
  const headlineParts = [overview.job_title, overview.company].filter(Boolean);
  const headlineText = headlineParts.join(' — ') || overview.page_url || '';
  els.jobHeadlineText.textContent = headlineText;
  els.jobHeadlineText.title = headlineText;

  const pageType = overview.page_type;
  if (pageType && PAGE_TYPE_LABELS[pageType]) {
    els.pageTypeBadge.textContent = PAGE_TYPE_LABELS[pageType];
    els.pageTypeBadge.classList.remove('hidden');
  } else {
    els.pageTypeBadge.classList.add('hidden');
  }

  const cred = analysis.company_credibility || { status: 'unverified', signals: [] };
  const credStatus = cred.status || 'unverified';
  const credMeta = CREDIBILITY_MAP[credStatus] || CREDIBILITY_MAP.unverified;
  els.credibilityStatus.textContent = credMeta.short;
  els.credibilityStatus.className = `badge ${credMeta.badge}`;

  const topCredSignal = Array.isArray(cred.signals)
    ? cred.signals.find((s) => s.severity === 'high' || s.severity === 'moderate') || cred.signals[0]
    : null;
  els.credibilityHint.textContent = topCredSignal?.label || 'Publicly visible identity & contact clues';
  els.credibilityHint.title = els.credibilityHint.textContent;

  const authStatus = analysis.website_authenticity?.status || 'inconclusive';
  const authMeta = AUTHENTICITY_MAP[authStatus] || AUTHENTICITY_MAP.inconclusive;
  els.authenticityStatus.textContent = authMeta.short;
  els.authenticityStatus.className = `badge ${authStatus === 'likely_authentic' ? 'badge-neutral' : authMeta.badge}`;

  // Render up to 2 top sorted findings so credibility, clues, and actions stay visible in 600px Chrome popup
  const findings = Array.isArray(analysis.findings) ? analysis.findings : [];
  els.topFindingsList.replaceChildren();
  const severityOrder = { critical: 0, high: 1, moderate: 2, low: 3 };
  const sorted = [...findings].sort(
    (a, b) => (severityOrder[a.severity] ?? 4) - (severityOrder[b.severity] ?? 4)
  );
  const top = sorted.slice(0, 2);

  if (top.length === 0) {
    els.findingsSummaryHint.textContent = presentation.emptyFindingsTone === 'caution'
      ? 'Verify employer'
      : '0 red flags';

    const emptyLi = document.createElement('li');
    emptyLi.className = presentation.emptyFindingsTone === 'caution'
      ? 'inline-status-note inline-caution'
      : presentation.emptyFindingsTone === 'neutral'
        ? 'inline-status-note inline-neutral'
        : 'inline-status-note inline-safe';
    emptyLi.textContent = presentation.emptyFindingsMessage;
    els.topFindingsList.appendChild(emptyLi);

    if (presentation.emptyFindingsTone === 'caution') {
      const credSignals = Array.isArray(cred.signals)
        ? cred.signals.filter((s) => s.severity === 'high' || s.severity === 'moderate')
        : [];
      for (const sig of credSignals.slice(0, 2)) {
        els.topFindingsList.appendChild(createFindingRow({
          categoryLabel: 'Credibility concern',
          badgeClass: 'badge badge-warning',
          badgeText: 'VERIFY',
          evidence: sig.label || sig.evidence || 'Credibility signal observed',
          explanation: sig.explanation || ''
        }));
      }
    }
  } else {
    els.findingsSummaryHint.textContent = findings.length > 2
      ? `Top 2 of ${findings.length}`
      : `${findings.length} detected`;

    for (const item of top) {
      const sev = ['critical', 'high', 'moderate', 'low'].includes(item.severity) ? item.severity : 'moderate';
      const sevClass = sev === 'low' ? 'badge badge-neutral' : `badge badge-${sev}`;
      els.topFindingsList.appendChild(createFindingRow({
        categoryLabel: String(item.category || 'indicator').replace(/_/g, ' '),
        badgeClass: sevClass,
        badgeText: sev.toUpperCase(),
        evidence: item.evidence || item.explanation || 'Indicator observed',
        explanation: item.evidence && item.explanation ? item.explanation : ''
      }));
    }
  }

  showOnlyState(els.resultsState);
}

async function runScan() {
  if (!activeTab?.id || !activeTab?.url) return;

  showOnlyState(els.scanningState);
  els.scanningStageText.textContent = 'Inspecting recruitment metadata and page signals…';

  const stageTimer = setTimeout(() => {
    els.scanningStageText.textContent = currentConfig.analysisMode === 'api'
      ? 'Sending sanitized payload to FastAPI backend…'
      : 'Running risk & authenticity heuristics…';
  }, 180);

  try {
    const response = await chrome.runtime.sendMessage({
      type: 'HIRESHIELD_RUN_SCAN',
      tabId: activeTab.id,
      tabUrl: activeTab.url
    });

    clearTimeout(stageTimer);

    if (!response?.ok || !response.result) {
      throw new Error(response?.error || 'Scan failed unexpectedly.');
    }

    renderResultsSummary(response.result);
  } catch (err) {
    clearTimeout(stageTimer);
    els.errorMessage.textContent = err?.message || 'Unable to complete inspection.';
    els.switchMockBtn.classList.toggle('hidden', currentConfig.analysisMode !== 'api');
    showOnlyState(els.errorState);
  }
}

async function requestHostPermissionIfNeeded(baseUrl) {
  try {
    const parsed = new URL(baseUrl);
    if (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1') {
      return true;
    }
    if (chrome.permissions?.request) {
      return await chrome.permissions.request({ origins: [`${parsed.origin}/*`] });
    }
  } catch {
    return false;
  }
  return true;
}

function selectDraftMode(mode, moveFocus = false) {
  draftMode = mode === 'api' ? 'api' : 'mock';
  renderConfigUI();
  if (moveFocus) {
    (draftMode === 'api' ? els.modeApiBtn : els.modeMockBtn).focus();
  }
}

function bindEvents() {
  els.settingsToggleBtn.addEventListener('click', () => {
    const opening = els.settingsPanel.classList.contains('hidden');
    if (opening) {
      openSettings();
    } else {
      closeSettings({ restoreFocus: false });
    }
  });

  els.closeSettingsBtn.addEventListener('click', () => {
    closeSettings({ restoreFocus: true });
  });

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !els.settingsPanel.classList.contains('hidden')) {
      event.preventDefault();
      closeSettings({ restoreFocus: true });
    }
  });

  els.modeMockBtn.addEventListener('click', () => selectDraftMode('mock'));
  els.modeApiBtn.addEventListener('click', () => selectDraftMode('api'));

  const handleRadioKeyDown = (event) => {
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown' || event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
      event.preventDefault();
      selectDraftMode(draftMode === 'mock' ? 'api' : 'mock', true);
    } else if (event.key === 'Home') {
      event.preventDefault();
      selectDraftMode('mock', true);
    } else if (event.key === 'End') {
      event.preventDefault();
      selectDraftMode('api', true);
    }
  };
  els.modeMockBtn.addEventListener('keydown', handleRadioKeyDown);
  els.modeApiBtn.addEventListener('keydown', handleRadioKeyDown);

  els.saveSettingsBtn.addEventListener('click', async () => {
    const previousMode = currentConfig.analysisMode;
    const previousUrl = currentConfig.apiBaseUrl;
    let normalized = currentConfig.apiBaseUrl;

    if (draftMode === 'api') {
      normalized = normalizeBaseUrl(els.apiBaseUrlInput.value);
      if (!normalized) {
        setSettingsFeedback('Enter a valid http:// or https:// backend URL.', 'err');
        return;
      }
      const granted = await requestHostPermissionIfNeeded(normalized);
      if (!granted) {
        setSettingsFeedback('Host permission is required to call a remote backend URL.', 'err');
        return;
      }
    }

    currentConfig = {
      analysisMode: draftMode,
      apiBaseUrl: normalized || DEFAULT_CONFIG.apiBaseUrl
    };
    await chrome.storage.local.set({ [CONFIG_STORAGE_KEY]: currentConfig });
    renderConfigUI();

    const engineChanged = previousMode !== currentConfig.analysisMode ||
      (currentConfig.analysisMode === 'api' && previousUrl !== currentConfig.apiBaseUrl);

    const hasResultsOrError = !els.resultsState.classList.contains('hidden') ||
      !els.errorState.classList.contains('hidden');

    if (engineChanged && hasResultsOrError && isTabUrlSupported(activeTab?.url).supported) {
      closeSettings({ restoreFocus: false });
      await runScan();
      return;
    }

    setSettingsFeedback(`Saved (${currentConfig.analysisMode === 'api' ? 'FastAPI Backend' : 'Offline Mock'}).`, 'ok');
  });

  els.testBackendBtn.addEventListener('click', async () => {
    const normalized = normalizeBaseUrl(els.apiBaseUrlInput.value);
    if (!normalized) {
      setSettingsFeedback('Enter a valid http:// or https:// backend URL.', 'err');
      return;
    }
    const granted = await requestHostPermissionIfNeeded(normalized);
    if (!granted) {
      setSettingsFeedback('Host permission is required to test a remote backend URL.', 'err');
      return;
    }
    setSettingsFeedback('Testing backend health…');
    const resp = await chrome.runtime.sendMessage({
      type: 'HIRESHIELD_TEST_BACKEND',
      apiBaseUrl: normalized
    });
    setSettingsFeedback(resp?.message || 'Test completed.', resp?.ok ? 'ok' : 'err');
  });

  els.clearCacheBtn.addEventListener('click', async () => {
    await chrome.runtime.sendMessage({
      type: 'HIRESHIELD_CLEAR_CACHE',
      tabId: activeTab?.id
    });
    els.pageTypeBadge.textContent = 'Page';
    els.pageTypeBadge.classList.add('hidden');
    setSettingsFeedback('Session cache cleared.', 'ok');
    if (isTabUrlSupported(activeTab?.url).supported) {
      showOnlyState(els.readyState);
    }
  });

  els.scanBtn.addEventListener('click', runScan);
  els.rescanBtn.addEventListener('click', runScan);
  els.retryScanBtn.addEventListener('click', runScan);

  els.switchMockBtn.addEventListener('click', async () => {
    currentConfig.analysisMode = 'mock';
    draftMode = 'mock';
    await chrome.storage.local.set({ [CONFIG_STORAGE_KEY]: currentConfig });
    renderConfigUI();
    runScan();
  });

  els.openDetailedBtn.addEventListener('click', () => {
    const query = activeTab?.id ? `?tabId=${encodeURIComponent(activeTab.id)}` : '';
    const url = chrome.runtime.getURL(`results/results.html${query}`);
    chrome.tabs.create({ url });
  });
}

async function init() {
  bindEvents();
  const [, tabs] = await Promise.all([
    loadConfig(),
    chrome.tabs.query({ active: true, currentWindow: true })
  ]);
  activeTab = tabs?.[0] || null;

  const urlCheck = isTabUrlSupported(activeTab?.url);
  if (!urlCheck.supported) {
    const restrictedText = activeTab?.url || 'Restricted page';
    els.currentDomain.textContent = restrictedText;
    els.currentDomain.title = restrictedText;
    els.unsupportedReason.textContent = urlCheck.reason;
    showOnlyState(els.unsupportedState);
    return;
  }

  const displayDomain = urlCheck.parsed.protocol === 'file:'
    ? `file://${urlCheck.parsed.pathname}`
    : urlCheck.parsed.hostname;
  els.currentDomain.textContent = displayDomain;
  els.currentDomain.title = activeTab.url;

  // Load cached result for the active tab if available & matching current URL
  try {
    const cached = await chrome.runtime.sendMessage({
      type: 'HIRESHIELD_GET_SCAN_RESULT',
      tabId: activeTab.id
    });
    if (cached?.ok && cached.result && cached.result.extracted_overview?.page_url === activeTab.url) {
      renderResultsSummary(cached.result);
      return;
    }
  } catch {
    // Fall back to ready state
  }

  showOnlyState(els.readyState);
}

init();
