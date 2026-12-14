/**
 * HireShield AI — Webpage Inspection Content Script
 * Runs in an isolated world only when explicitly triggered for the active tab.
 */
(function initContentScript(root) {
  'use strict';

  const ns = (root.HireShield = root.HireShield || {});

  function selectJobExtractor(url) {
    const extractors = ns.extractors || {};
    if (extractors.linkedin?.matches?.(url)) {
      return extractors.linkedin;
    }
    if (extractors.internshala?.matches?.(url)) {
      return extractors.internshala;
    }
    return extractors.generic;
  }

  function inspectCurrentPage() {
    const url = root.location?.href || '';
    const extractor = selectJobExtractor(url);
    if (!extractor || typeof extractor.extract !== 'function') {
      throw new Error('Recruitment extraction modules are not initialized.');
    }

    const extracted = extractor.extract(root.document, url);
    const companyCredibility = ns.extractors?.company?.inspect
      ? ns.extractors.company.inspect(root.document, extracted)
      : { status: 'unverified', signals: [] };

    const websiteAuthenticity = ns.detectors?.websiteAuthenticity?.detect
      ? ns.detectors.websiteAuthenticity.detect(root.document, extracted, companyCredibility)
      : { status: 'inconclusive', signals: [], confidence: null };

    return {
      ...extracted,
      client_signals: {
        company_credibility: companyCredibility,
        website_authenticity: websiteAuthenticity
      }
    };
  }

  ns.inspectCurrentPage = inspectCurrentPage;

  if (typeof chrome !== 'undefined' && chrome.runtime?.onMessage && !root.__hireShieldContentRegistered) {
    root.__hireShieldContentRegistered = true;

    chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
      if (!message || typeof message.type !== 'string') return false;

      if (message.type === 'HIRESHIELD_PING') {
        sendResponse({ ok: true });
        return false;
      }

      if (message.type === 'HIRESHIELD_INSPECT_PAGE') {
        try {
          const data = inspectCurrentPage();
          sendResponse({ ok: true, data });
        } catch (err) {
          sendResponse({
            ok: false,
            error: err?.message || 'Failed to inspect webpage DOM.'
          });
        }
        return false;
      }

      return false;
    });
  }
})(typeof globalThis !== 'undefined' ? globalThis : self);
