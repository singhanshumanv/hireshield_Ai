/**
 * HireShield AI — Detailed Investigation Dossier Renderer
 * Safely renders the 8-part forensic report using textContent only.
 */

import {
  PAGE_TYPE_LABELS,
  CREDIBILITY_MAP,
  AUTHENTICITY_MAP,
  formatModelLabel,
  formatConfidenceDisplay,
  buildModelNote,
  getRiskPresentation,
  hasCredibilityConcerns,
  mapAuthenticitySignalBadge,
  formatAuthenticityCategoryChips
} from '../utils/presentation.js';

const SEVERITY_ORDER = { critical: 4, high: 3, moderate: 2, low: 1, info: 0, positive: 0 };

function safeHttpUrl(raw) {
  if (!raw || typeof raw !== 'string') return null;
  try {
    const u = new URL(raw);
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.href : null;
  } catch {
    return null;
  }
}

function addOverviewField(grid, label, value, { isUrl = false, mono = false } = {}) {
  const wrap = document.createElement('div');
  wrap.className = mono || isUrl ? 'meta-kv meta-kv--mono' : 'meta-kv';

  const dt = document.createElement('dt');
  dt.textContent = label;

  const dd = document.createElement('dd');
  const safeHref = isUrl ? safeHttpUrl(value) : null;
  if (safeHref) {
    const a = document.createElement('a');
    a.href = safeHref;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.textContent = safeHref;
    dd.appendChild(a);
  } else {
    dd.textContent = value || 'Not detected';
  }

  wrap.appendChild(dt);
  wrap.appendChild(dd);
  grid.appendChild(wrap);
}

function mapSeverityBadge(severity) {
  const s = String(severity || '').toLowerCase();
  if (s === 'positive') return { cls: 'badge-success', text: 'POSITIVE', border: 'info' };
  if (s === 'critical') return { cls: 'badge-critical', text: 'CRITICAL', border: 'critical' };
  if (s === 'high') return { cls: 'badge-danger', text: 'HIGH', border: 'high' };
  if (s === 'moderate') return { cls: 'badge-warning', text: 'MODERATE', border: 'moderate' };
  if (s === 'low') return { cls: 'badge-neutral', text: 'LOW', border: 'low' };
  return { cls: 'badge-neutral', text: s.toUpperCase() || 'INFO', border: 'low' };
}

function createSignalCard({ title, category, severity, badgeOverride = null, evidence, explanation }) {
  const sevInfo = badgeOverride || mapSeverityBadge(severity);
  const borderSev = sevInfo.border || (String(severity || 'low').toLowerCase());

  const card = document.createElement('article');
  card.className = `signal-item sev-${borderSev}`;

  const head = document.createElement('div');
  head.className = 'signal-item-head';

  const titleEl = document.createElement('h3');
  titleEl.className = 'signal-item-title';
  titleEl.textContent = title;

  const right = document.createElement('div');
  right.className = 'signal-item-meta';

  if (category) {
    const catBadge = document.createElement('span');
    catBadge.className = 'badge badge-neutral';
    catBadge.textContent = String(category).replace(/_/g, ' ');
    right.appendChild(catBadge);
  }

  const sevBadge = document.createElement('span');
  sevBadge.className = `badge ${sevInfo.cls}`;
  sevBadge.textContent = sevInfo.text;
  right.appendChild(sevBadge);

  head.appendChild(titleEl);
  head.appendChild(right);
  card.appendChild(head);

  if (explanation) {
    const exp = document.createElement('p');
    exp.className = 'signal-item-desc';
    exp.textContent = explanation;
    card.appendChild(exp);
  }

  if (evidence) {
    const ev = document.createElement('div');
    ev.className = 'signal-evidence';
    ev.textContent = evidence;
    card.appendChild(ev);
  }

  return card;
}

function showEmptyState() {
  document.getElementById('emptyReportState').classList.remove('hidden');
  document.getElementById('reportContent').classList.add('hidden');
  const actions = document.getElementById('headerActions');
  if (actions) actions.classList.add('hidden');
  document.getElementById('reportMeta').textContent = 'No active scan result';
}

function renderReport(report) {
  document.getElementById('emptyReportState').classList.add('hidden');
  document.getElementById('reportContent').classList.remove('hidden');
  const actions = document.getElementById('headerActions');
  if (actions) actions.classList.remove('hidden');

  const overview = report.extracted_overview || {};
  const timestamp = report.analyzed_at ? new Date(report.analyzed_at).toLocaleString() : 'Just now';

  document.getElementById('reportMeta').textContent = `${overview.page_url || 'Unknown URL'} • Analyzed ${timestamp}`;
  const modeBadge = document.getElementById('reportModeBadge');
  modeBadge.textContent = report.source_mode === 'api' ? 'FastAPI Backend' : 'Offline Heuristic';
  modeBadge.className = report.source_mode === 'api' ? 'badge badge-primary' : 'badge badge-neutral';

  // 1. Investigation Identity & Target Overview
  const pageType = overview.page_type || 'job_posting';
  const pageTypeBadge = document.getElementById('pageTypeBadge');
  if (pageTypeBadge) {
    pageTypeBadge.textContent = PAGE_TYPE_LABELS[pageType] || 'Web Page';
  }
  document.getElementById('adapterBadge').textContent = `Extractor: ${overview.adapter || 'generic'}`;

  const grid = document.getElementById('overviewMetaGrid');
  grid.replaceChildren();

  const contact = overview.recruiter_contact || {};
  const contactSummary = [
    ...(contact.emails || []),
    ...(contact.phones || []),
    ...(contact.messaging_channels || [])
  ].join(' | ');

  addOverviewField(grid, pageType === 'job_posting' ? 'Job Title' : 'Page Title', overview.job_title);
  addOverviewField(grid, 'Company / Organization', overview.company);
  if (pageType === 'job_posting' || overview.salary) {
    addOverviewField(grid, 'Salary / Stipend', overview.salary);
  }
  if (pageType === 'job_posting' || overview.employment_type) {
    addOverviewField(grid, 'Employment Type', overview.employment_type);
  }
  if (pageType === 'job_posting' || overview.experience) {
    addOverviewField(grid, 'Experience', overview.experience);
  }
  addOverviewField(grid, 'Recruiter Contact', contactSummary, { mono: Boolean(contactSummary) });
  addOverviewField(grid, 'Application URL', overview.application_url, { isUrl: true });
  addOverviewField(grid, 'Company Website', overview.company_website, { isUrl: true });

  document.getElementById('extractedDescription').textContent = overview.description || 'No description extracted.';
  document.getElementById('extractedRequirements').textContent = overview.requirements || 'No dedicated requirements section extracted.';
  document.getElementById('extractedResponsibilities').textContent = overview.responsibilities || 'No dedicated responsibilities section extracted.';

  // 2. Overall Recruitment-Risk Assessment
  const presentation = getRiskPresentation(report);
  const score = Math.max(0, Math.min(100, Math.round(Number(report.risk_score) || 0)));

  const assessmentBadge = document.getElementById('assessmentBadge');
  assessmentBadge.textContent = presentation.badgeLabel;
  assessmentBadge.className = presentation.badgeClass;

  document.getElementById('detailRiskScore').textContent = String(score);
  const bar = document.getElementById('detailRiskBar');
  bar.className = `score-bar-fill ${presentation.dialLevel}`;
  bar.dataset.level = presentation.dialLevel;
  bar.style.width = `${score}%`;
  const track = bar.parentElement;
  if (track) track.setAttribute('aria-valuenow', String(score));

  const pred = report.model_prediction || {};
  document.getElementById('detailModelLabel').textContent = formatModelLabel(pred.label);
  const confDisplay = formatConfidenceDisplay(pred.confidence, report.source_mode);
  document.getElementById('detailModelConf').textContent = confDisplay.detailText;
  document.getElementById('detailModelNote').textContent = buildModelNote(pred.note, report.source_mode);

  // 3. Immediate Protective Recommendations
  const recList = document.getElementById('recommendationsList');
  recList.replaceChildren();
  const recs = Array.isArray(report.recommendations) && report.recommendations.length > 0
    ? report.recommendations
    : ['Verify the employer independently through their official domain and known professional networks.'];
  for (const r of recs) {
    const li = document.createElement('li');
    li.textContent = r;
    recList.appendChild(li);
  }

  // 4. Recruitment Red Flags with Evidence
  const findings = Array.isArray(report.findings) ? [...report.findings] : [];
  findings.sort((a, b) => (SEVERITY_ORDER[b.severity] || 0) - (SEVERITY_ORDER[a.severity] || 0));

  const cred = report.company_credibility || { status: 'unverified', signals: [] };
  document.getElementById('redFlagsBadge').textContent = `${findings.length} indicator${findings.length === 1 ? '' : 's'}`;
  const redFlagsContainer = document.getElementById('redFlagsContainer');
  redFlagsContainer.replaceChildren();

  if (findings.length === 0) {
    const note = document.createElement('div');
    if (hasCredibilityConcerns(cred)) {
      note.className = 'empty-signal-note caution-note';
      note.textContent = 'No direct recruitment-text red flags were matched, but Company Credibility below surfaced unverified employer or application-channel signals that require review.';
    } else {
      note.className = 'empty-signal-note';
      note.textContent = 'No recruitment fraud red flags were matched by the current ruleset.';
    }
    redFlagsContainer.appendChild(note);
  } else {
    for (const f of findings) {
      redFlagsContainer.appendChild(createSignalCard({
        title: String(f.category || 'Indicator').replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()),
        category: null,
        severity: f.severity,
        evidence: f.evidence,
        explanation: f.explanation
      }));
    }
  }

  // 5. Company Credibility
  const credMeta = CREDIBILITY_MAP[cred.status] || CREDIBILITY_MAP.unverified;
  const credBadge = document.getElementById('credibilityBadge');
  credBadge.textContent = credMeta.label;
  credBadge.className = `badge ${credMeta.badge}`;

  const credDomainList = document.getElementById('credibilityDomainInfo');
  credDomainList.replaceChildren();
  addOverviewField(credDomainList, 'Inspected Domain', cred.inspected_domain || 'No standalone company domain inspected', { mono: true });
  if (cred.application_domain) {
    addOverviewField(credDomainList, 'Application Host', cred.application_domain, { mono: true });
  }

  const credContainer = document.getElementById('credibilitySignalsContainer');
  credContainer.replaceChildren();
  const credSignals = Array.isArray(cred.signals) ? cred.signals : [];
  if (credSignals.length === 0) {
    const neutral = document.createElement('p');
    neutral.className = 'signal-item-desc';
    neutral.textContent = 'No specific credibility anomalies or confirmations surfaced from visible page metadata.';
    credContainer.appendChild(neutral);
  } else {
    for (const sig of credSignals) {
      credContainer.appendChild(createSignalCard({
        title: sig.label || sig.id || 'Credibility signal',
        category: sig.category,
        severity: sig.severity,
        evidence: sig.evidence,
        explanation: sig.explanation
      }));
    }
  }

  document.getElementById('credibilityDisclaimer').textContent = cred.disclaimer ||
    'Credibility checks reflect publicly visible webpage information only and do not verify legal company registration.';

  // 6. Website Authenticity Clues (Separated Stone Glass Surface)
  const auth = report.website_authenticity || { status: 'inconclusive', signals: [], confidence: null };
  const authMeta = AUTHENTICITY_MAP[auth.status] || AUTHENTICITY_MAP.inconclusive;
  const authBadge = document.getElementById('authenticityBadge');
  authBadge.textContent = authMeta.label;
  authBadge.className = `badge ${auth.status === 'likely_authentic' ? 'badge-neutral' : authMeta.badge}`;

  document.getElementById('authenticityDisclaimer').textContent = auth.limitations_note ||
    'Website authenticity signals are inherently uncertain and never classify a recruitment opportunity as fraudulent on their own.';

  document.getElementById('authenticitySummary').textContent = auth.summary ||
    'Website authenticity clues reflect structural and content patterns observed on the inspected page.';

  const authSignals = Array.isArray(auth.signals) ? auth.signals : [];
  const authMetaRow = document.getElementById('authenticityMeta');
  authMetaRow.replaceChildren();

  if (typeof auth.confidence === 'number' && authSignals.length > 0) {
    const confChip = document.createElement('span');
    confChip.className = 'meta-chip';
    confChip.textContent = `Clue confidence: ${Math.round(auth.confidence * 100)}%`;
    authMetaRow.appendChild(confChip);
  }
  for (const chipData of formatAuthenticityCategoryChips(auth)) {
    const chip = document.createElement('span');
    chip.className = chipData.tone === 'warning' ? 'meta-chip active' : 'meta-chip';
    chip.textContent = chipData.label;
    authMetaRow.appendChild(chip);
  }

  const authContainer = document.getElementById('authenticitySignalsContainer');
  authContainer.replaceChildren();
  if (authSignals.length === 0) {
    const info = document.createElement('p');
    info.className = 'signal-item-desc';
    info.textContent = 'No individual AI website builder or template signals were triggered.';
    authContainer.appendChild(info);
  } else {
    for (const sig of authSignals) {
      authContainer.appendChild(createSignalCard({
        title: sig.indicator || 'Authenticity indicator',
        category: sig.category,
        severity: sig.severity,
        badgeOverride: mapAuthenticitySignalBadge(sig.severity),
        evidence: sig.evidence,
        explanation: sig.explanation
      }));
    }
  }

  latestReport = report;
}

let latestReport = null;

function bindHeaderActions() {
  const printBtn = document.getElementById('printReportBtn');
  if (printBtn) {
    printBtn.addEventListener('click', () => window.print());
  }

  const exportBtn = document.getElementById('exportJsonBtn');
  if (exportBtn) {
    exportBtn.addEventListener('click', () => {
      if (!latestReport) return;
      const blob = new Blob([JSON.stringify(latestReport, null, 2)], { type: 'application/json' });
      const blobUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = blobUrl;
      a.download = `hireshield-report-${Date.now()}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);
    });
  }
}

async function loadScanForTab(tabId) {
  try {
    const response = await chrome.runtime.sendMessage({
      type: 'HIRESHIELD_GET_SCAN_RESULT',
      tabId: Number.isFinite(tabId) ? tabId : null
    });

    if (response?.ok && response.result) {
      renderReport(response.result);
      return;
    }
  } catch {
    // Show empty state below
  }

  showEmptyState();
}

async function init() {
  bindHeaderActions();

  const params = new URLSearchParams(window.location.search);
  const tabIdParam = params.get('tabId');
  const tabId = tabIdParam ? Number(tabIdParam) : null;

  await loadScanForTab(tabId);

  // Sync automatically if the underlying tab scan updates or clears
  if (chrome?.storage?.onChanged) {
    chrome.storage.onChanged.addListener((changes, areaName) => {
      if (areaName !== 'session') return;
      const targetKey = Number.isFinite(tabId) ? `hireshield_scan_tab_${tabId}` : 'hireshield_latest_scan';
      if (Object.prototype.hasOwnProperty.call(changes, targetKey)) {
        const nextVal = changes[targetKey].newValue;
        if (nextVal) {
          renderReport(nextVal);
        } else {
          showEmptyState();
        }
      }
    });
  }
}

init();
