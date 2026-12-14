/**
 * HireShield AI — Backend API Integration Service
 * Supports seamless switching between Offline Mock Mode and a configurable FastAPI backend.
 */

import { generateMockAnalysis } from './mock-data.js';

export const DEFAULT_CONFIG = Object.freeze({
  analysisMode: 'mock', // 'mock' | 'api'
  apiBaseUrl: 'http://localhost:8000'
});

const ANALYZE_ENDPOINT = '/api/v1/analyze';
const REQUEST_TIMEOUT_MS = 15000;

export function normalizeBaseUrl(rawUrl) {
  const value = String(rawUrl || '').trim().replace(/\/+$/, '');
  if (!value) return null;
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    return parsed.origin + (parsed.pathname === '/' ? '' : parsed.pathname);
  } catch {
    return null;
  }
}

export function buildAnalyzeRequestBody(extracted) {
  const contact = extracted?.recruiter_contact || {};
  const contactParts = [
    ...(contact.emails || []),
    ...(contact.phones || []),
    ...(contact.messaging_channels || [])
  ];

  return {
    job_title: extracted?.job_title || '',
    company: extracted?.company || '',
    description: extracted?.description || '',
    requirements: extracted?.requirements || '',
    responsibilities: extracted?.responsibilities || '',
    salary: extracted?.salary || '',
    employment_type: extracted?.employment_type || '',
    experience: extracted?.experience || '',
    recruiter_contact: contactParts.join(' | '),
    application_url: extracted?.application_url || '',
    company_website: extracted?.company_website || '',
    client_signals: extracted?.client_signals || {}
  };
}

export function normalizeConfidence(rawValue) {
  if (typeof rawValue !== 'number' || !Number.isFinite(rawValue)) {
    return null;
  }
  if (rawValue < 0 || rawValue > 100) {
    return null;
  }
  if (rawValue > 1) {
    return Number((rawValue / 100).toFixed(4));
  }
  return rawValue;
}

export function normalizeApiResponse(raw, extracted, mode) {
  const scoreNum = Number(raw?.risk_score);
  const clampedScore = Number.isFinite(scoreNum)
    ? Math.min(100, Math.max(0, Math.round(scoreNum)))
    : 0;

  const validLevels = new Set(['low', 'moderate', 'high', 'critical']);
  const rawLevel = String(raw?.risk_level || '').toLowerCase();
  const riskLevel = validLevels.has(rawLevel)
    ? rawLevel
    : clampedScore >= 75
      ? 'critical'
      : clampedScore >= 50
        ? 'high'
        : clampedScore >= 25
          ? 'moderate'
          : 'low';

  const findings = Array.isArray(raw?.findings)
    ? raw.findings.map((f) => ({
        category: String(f?.category || 'general'),
        severity: String(f?.severity || 'moderate').toLowerCase(),
        evidence: String(f?.evidence || ''),
        explanation: String(f?.explanation || '')
      }))
    : [];

  const clientCredibility = extracted?.client_signals?.company_credibility || {
    status: 'unverified',
    signals: []
  };

  const clientAuthenticity = extracted?.client_signals?.website_authenticity || {
    status: 'inconclusive',
    signals: [],
    confidence: null
  };

  const companyCredibility = raw?.company_credibility
    ? {
        ...clientCredibility,
        ...raw.company_credibility,
        signals: Array.isArray(raw.company_credibility.signals) && raw.company_credibility.signals.length > 0
          ? raw.company_credibility.signals
          : clientCredibility.signals
      }
    : clientCredibility;

  const websiteAuthenticity = raw?.website_authenticity
    ? {
        ...clientAuthenticity,
        ...raw.website_authenticity,
        signals: Array.isArray(raw.website_authenticity.signals) && raw.website_authenticity.signals.length > 0
          ? raw.website_authenticity.signals
          : clientAuthenticity.signals
      }
    : clientAuthenticity;

  return {
    risk_score: clampedScore,
    risk_level: riskLevel,
    model_prediction: {
      label: String(raw?.model_prediction?.label || 'unknown'),
      confidence: mode === 'mock' ? null : normalizeConfidence(raw?.model_prediction?.confidence),
      note: raw?.model_prediction?.note ? String(raw.model_prediction.note) : null
    },
    findings,
    company_credibility: companyCredibility,
    website_authenticity: websiteAuthenticity,
    recommendations: Array.isArray(raw?.recommendations)
      ? raw.recommendations.map((r) => String(r)).filter(Boolean)
      : [],
    source_mode: mode,
    analyzed_at: new Date().toISOString(),
    extracted_overview: {
      page_url: extracted?.page_url || '',
      page_type: extracted?.page_type || 'general_webpage',
      adapter: extracted?.adapter || 'generic',
      job_title: extracted?.job_title || null,
      company: extracted?.company || null,
      description: extracted?.description || null,
      requirements: extracted?.requirements || null,
      responsibilities: extracted?.responsibilities || null,
      salary: extracted?.salary || null,
      employment_type: extracted?.employment_type || null,
      experience: extracted?.experience || null,
      recruiter_contact: extracted?.recruiter_contact || { emails: [], phones: [], messaging_channels: [] },
      application_url: extracted?.application_url || null,
      company_website: extracted?.company_website || null
    }
  };
}

export async function analyzeRecruitmentPage(extracted, config = DEFAULT_CONFIG) {
  const mode = config?.analysisMode === 'api' ? 'api' : 'mock';

  if (mode === 'mock') {
    await new Promise((resolve) => setTimeout(resolve, 350));
    const mockResult = generateMockAnalysis(extracted);
    return normalizeApiResponse(mockResult, extracted, 'mock');
  }

  const baseUrl = normalizeBaseUrl(config?.apiBaseUrl);
  if (!baseUrl) {
    throw new Error('Invalid backend API URL. Configure a valid http:// or https:// URL in Settings.');
  }

  const endpoint = `${baseUrl}${ANALYZE_ENDPOINT}`;
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'application/json'
      },
      body: JSON.stringify(buildAnalyzeRequestBody(extracted)),
      signal: controller.signal
    });

    if (!response.ok) {
      throw new Error(`Backend responded with HTTP ${response.status} (${response.statusText || 'Error'}).`);
    }

    const data = await response.json();
    return normalizeApiResponse(data, extracted, 'api');
  } catch (err) {
    if (err?.name === 'AbortError') {
      throw new Error(`Request to ${baseUrl} timed out after ${REQUEST_TIMEOUT_MS / 1000}s.`);
    }
    if (err instanceof TypeError) {
      throw new Error(`Unable to reach backend at ${baseUrl}. Ensure FastAPI is running or switch to Mock Mode in Settings.`);
    }
    throw err;
  } finally {
    clearTimeout(timeoutId);
  }
}

export async function checkBackendHealth(rawBaseUrl) {
  const baseUrl = normalizeBaseUrl(rawBaseUrl);
  if (!baseUrl) {
    return { ok: false, message: 'Invalid URL format. Use http:// or https://.' };
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 5000);

  try {
    const res = await fetch(`${baseUrl}/health`, { method: 'GET', signal: controller.signal });
    if (res.ok) {
      return { ok: true, message: `Connected (${res.status}) at ${baseUrl}/health` };
    }
    return { ok: false, message: `Server reachable but /health returned HTTP ${res.status}.` };
  } catch {
    return { ok: false, message: `Cannot reach ${baseUrl}. Check server status or host permissions.` };
  } finally {
    clearTimeout(timeoutId);
  }
}
