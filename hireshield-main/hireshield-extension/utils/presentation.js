/**
 * HireShield AI — Shared UI Presentation & Calibration Helpers
 * Pure formatting and epistemic framing helpers shared across Popup, Detailed Report, and tests.
 */

export const RISK_LABELS = Object.freeze({
  low: 'Low Risk',
  moderate: 'Moderate Risk',
  high: 'High Risk',
  critical: 'Critical Risk'
});

export const PAGE_TYPE_LABELS = Object.freeze({
  job_posting: 'Job Posting',
  company_career_page: 'Careers Page',
  company_website: 'Company Site',
  general_webpage: 'Webpage'
});

export const MODEL_LABELS = Object.freeze({
  low_risk_signals: 'Low text-risk indicators observed',
  review_recommended: 'Mixed or unverified signals — review recommended',
  suspicious: 'Suspicious recruitment patterns detected'
});

export const CREDIBILITY_MAP = Object.freeze({
  consistent_signals: { short: 'Consistent', label: 'Consistent Signals', badge: 'badge-success' },
  partially_consistent: { short: 'Partial', label: 'Partially Consistent', badge: 'badge-warning' },
  unverified: { short: 'Unverified', label: 'Unverified', badge: 'badge-neutral' },
  suspicious_signals: { short: 'Caution', label: 'Caution Advised', badge: 'badge-warning' }
});

export const AUTHENTICITY_MAP = Object.freeze({
  likely_authentic: { short: 'Standard', label: 'Standard Web Signals', badge: 'badge-success' },
  mixed_signals: { short: 'Mixed Clues', label: 'Mixed Builder Clues', badge: 'badge-warning' },
  template_or_ai_assisted: { short: 'Template/AI', label: 'Template / AI-Builder Clues', badge: 'badge-warning' },
  inconclusive: { short: 'Inconclusive', label: 'Inconclusive', badge: 'badge-neutral' }
});

export function formatModelLabel(labelKey) {
  if (!labelKey) return 'Assessment completed';
  if (MODEL_LABELS[labelKey]) return MODEL_LABELS[labelKey];
  const readable = String(labelKey).replace(/_/g, ' ').trim();
  return readable ? readable.charAt(0).toUpperCase() + readable.slice(1) : 'Assessment completed';
}

export function formatConfidenceDisplay(confidence, sourceMode = 'mock') {
  if (sourceMode === 'mock') {
    return {
      popupText: 'Offline heuristic rules',
      detailText: 'Not applicable (offline heuristic mode)',
      hasPercentage: false
    };
  }
  if (typeof confidence === 'number' && Number.isFinite(confidence) && confidence >= 0 && confidence <= 1) {
    const pct = Math.round(confidence * 100);
    return {
      popupText: `${pct}% model confidence`,
      detailText: `${pct}%`,
      hasPercentage: true
    };
  }
  return {
    popupText: 'Confidence not provided',
    detailText: 'Not provided',
    hasPercentage: false
  };
}

export function buildModelNote(predNote, sourceMode = 'mock') {
  const fallback = sourceMode === 'mock'
    ? 'Heuristic mock assessment (offline mode) based on visible page patterns, not an ML prediction or definitive proof of fraud.'
    : 'Risk scores reflect observed indicators and model heuristics, not definitive proof of fraud.';

  const trimmed = String(predNote || '').trim();
  if (!trimmed) return fallback;

  if (/not definitive proof|heuristic|cannot verify|uncertain/i.test(trimmed)) {
    return trimmed;
  }
  return `${trimmed} ${fallback}`;
}

export function hasCredibilityConcerns(credibility) {
  if (!credibility || typeof credibility !== 'object') return false;
  if (credibility.status === 'suspicious_signals' || credibility.status === 'partially_consistent') {
    return true;
  }
  const signals = Array.isArray(credibility.signals) ? credibility.signals : [];
  return signals.some((sig) => sig?.severity === 'high' || sig?.severity === 'moderate');
}

export function getRiskPresentation(analysis) {
  const level = ['low', 'moderate', 'high', 'critical'].includes(analysis?.risk_level)
    ? analysis.risk_level
    : 'low';
  const findings = Array.isArray(analysis?.findings) ? analysis.findings : [];
  const cred = analysis?.company_credibility || { status: 'unverified', signals: [] };
  const auth = analysis?.website_authenticity || { status: 'inconclusive', signals: [] };
  const credConcerns = hasCredibilityConcerns(cred);
  const hasBuilderClues = auth.status === 'template_or_ai_assisted' || auth.status === 'mixed_signals';

  const isLowWithCredibilityConcerns = level === 'low' && credConcerns;

  if (isLowWithCredibilityConcerns) {
    return {
      level,
      dialLevel: 'caution',
      badgeLabel: 'Low Text Risk · Verify',
      badgeClass: 'badge badge-warning',
      uncertaintyLine: analysis?.source_mode === 'api'
        ? 'Automated assessment — verify employer identity independently.'
        : 'Offline heuristic clues only — not definitive proof of legitimacy or fraud.',
      emptyFindingsTone: 'caution',
      emptyFindingsMessage: 'No direct recruitment-text red flags matched, but employer identity or application-channel credibility has unverified/caution signals. Review credibility clues before applying.'
    };
  }

  return {
    level,
    dialLevel: level,
    badgeLabel: RISK_LABELS[level] || 'Unknown',
    badgeClass: `badge badge-${level}`,
    uncertaintyLine: analysis?.source_mode === 'api'
      ? 'Automated assessment — risk scores reflect indicators, not definitive proof.'
      : 'Offline heuristic clues only — not definitive proof of legitimacy or fraud.',
    emptyFindingsTone: hasBuilderClues ? 'neutral' : 'success',
    emptyFindingsMessage: hasBuilderClues
      ? 'No recruitment-text red flags were matched. Website builder clues alone do not prove fraud; verify employer identity independently.'
      : 'No recruitment-text red flags were matched by the current ruleset. Always verify employer identity before sharing personal data.'
  };
}

export function mapAuthenticitySignalBadge(severity) {
  const s = String(severity || '').toLowerCase();
  if (s === 'high') return { cls: 'badge-warning', text: 'STRONG CLUE' };
  if (s === 'moderate') return { cls: 'badge-warning', text: 'MODERATE CLUE' };
  if (s === 'low') return { cls: 'badge-neutral', text: 'MINOR CLUE' };
  if (s === 'positive') return { cls: 'badge-success', text: 'STANDARD' };
  return { cls: 'badge-neutral', text: 'CLUE' };
}

export function formatAuthenticityCategoryChips(auth) {
  if (!auth || !auth.category_scores || typeof auth.category_scores !== 'object') {
    return [];
  }
  const entries = Object.entries(auth.category_scores);
  const allZero = entries.every(([, val]) => Number(val) === 0);
  if (auth.status === 'inconclusive' && allZero) {
    return [{ label: 'Company site DOM not inspected on third-party board', tone: 'neutral' }];
  }
  return entries.map(([key, val]) => {
    const titleKey = key.charAt(0).toUpperCase() + key.slice(1);
    const num = Number.isFinite(Number(val)) ? Math.round(Number(val)) : 0;
    return {
      label: `${titleKey} clue index: ${num}/100`,
      tone: 'neutral'
    };
  });
}
