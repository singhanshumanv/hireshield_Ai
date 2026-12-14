/**
 * HireShield AI — Generic Recruitment Extractor
 * Extracts structured JSON-LD JobPosting metadata and targeted DOM recruitment fields.
 * Avoids indiscriminate full-page scraping.
 */
(function initGenericExtractor(root) {
  'use strict';

  const ns = (root.HireShield = root.HireShield || {});
  const utils = ns.utils || (typeof require === 'function' ? require('../utils/sanitize.js') : null);

  const JOB_PORTAL_HOSTS = new Set([
    'linkedin.com', 'internshala.com', 'indeed.com', 'naukri.com',
    'glassdoor.com', 'glassdoor.co.in', 'wellfound.com', 'angel.co',
    'foundit.in', 'shine.com', 'ziprecruiter.com', 'monster.com',
    'greenhouse.io', 'boards.greenhouse.io', 'jobs.lever.co', 'lever.co',
    'workday.com', 'myworkdayjobs.com', 'ashbyhq.com', 'jobs.ashbyhq.com'
  ]);

  function findJobPostingJsonLd(doc) {
    if (!doc || typeof doc.querySelectorAll !== 'function') return null;
    const scripts = Array.from(doc.querySelectorAll('script[type="application/ld+json"]'));

    const flattenItems = (node) => {
      if (!node || typeof node !== 'object') return [];
      if (Array.isArray(node)) return node.flatMap(flattenItems);
      if (Array.isArray(node['@graph'])) return node['@graph'].flatMap(flattenItems);
      return [node];
    };

    for (const script of scripts) {
      const parsed = utils.safeJsonParse(script.textContent || '');
      if (!parsed) continue;
      for (const item of flattenItems(parsed)) {
        const type = item?.['@type'];
        const types = Array.isArray(type) ? type : [type];
        if (types.some((t) => String(t).toLowerCase() === 'jobposting')) {
          return item;
        }
      }
    }
    return null;
  }

  function stripHtmlTags(html) {
    if (typeof html !== 'string') return '';
    return html
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(?:p|li|div|h[1-6]|tr)>/gi, '\n')
      .replace(/<[^>]+>/g, ' ')
      .replace(/&nbsp;/gi, ' ')
      .replace(/&amp;/gi, '&')
      .replace(/&lt;/gi, '<')
      .replace(/&gt;/gi, '>')
      .replace(/&#39;/gi, "'")
      .replace(/&quot;/gi, '"');
  }

  function formatJsonLdSalary(baseSalary) {
    if (!baseSalary) return '';
    if (typeof baseSalary === 'string' || typeof baseSalary === 'number') {
      return utils.sanitizeText(String(baseSalary), 120);
    }
    const currency = baseSalary.currency ? `${baseSalary.currency} ` : '';
    const val = baseSalary.value;
    if (!val) return '';
    if (typeof val === 'string' || typeof val === 'number') {
      return utils.sanitizeText(`${currency}${val}`, 120);
    }
    const min = val.minValue ?? '';
    const max = val.maxValue ?? '';
    const single = val.value ?? '';
    const unit = val.unitText ? `/${String(val.unitText).toLowerCase()}` : '';
    if (min && max) return utils.sanitizeText(`${currency}${min} - ${max}${unit}`, 120);
    if (single) return utils.sanitizeText(`${currency}${single}${unit}`, 120);
    return '';
  }

  function splitDescriptionSections(text) {
    if (!text) return { description: '', requirements: '', responsibilities: '' };
    const lines = text.split(/\r?\n/);
    const descLines = [];
    const reqLines = [];
    const respLines = [];

    let mode = 'desc';
    const reqHeaderRe = /^(?:requirements?|qualifications?|eligibility|skills?\s*required|who\s+can\s+apply|what\s+we(?:'re| are)\s+looking\s+for|must\s+have|preferred\s+qualifications?)\b[:\s-]*$/i;
    const respHeaderRe = /^(?:responsibilities|key\s+responsibilities|what\s+you(?:'ll|\s+will)\s+do|role\s*(?:&|and)\s*responsibilities|about\s+the\s+(?:role|work|internship)|day-to-day)\b[:\s-]*$/i;
    const otherHeaderRe = /^(?:about\s+(?:us|the\s+company)|benefits|perks|compensation|salary|how\s+to\s+apply)\b[:\s-]*$/i;

    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      if (reqHeaderRe.test(trimmed)) {
        mode = 'req';
        continue;
      }
      if (respHeaderRe.test(trimmed)) {
        mode = 'resp';
        continue;
      }
      if (otherHeaderRe.test(trimmed)) {
        mode = 'desc';
      }

      if (mode === 'req') reqLines.push(trimmed);
      else if (mode === 'resp') respLines.push(trimmed);
      else descLines.push(trimmed);
    }

    return {
      description: utils.sanitizeMultilineText(lines.join('\n'), 5000),
      requirements: utils.sanitizeMultilineText(reqLines.join('\n'), 2500),
      responsibilities: utils.sanitizeMultilineText(respLines.join('\n'), 2500)
    };
  }

  function extractSalaryFromText(text) {
    if (!text) return '';
    const patterns = [
      /(?:₹|Rs\.?|INR|\$|USD|€|EUR|£|GBP)\s*\d[\d,]*(?:\.\d+)?(?:\s*(?:k|K|L|LPA|lakhs?|crore))?(?:\s*[-–to]+\s*(?:₹|Rs\.?|INR|\$|USD|€|EUR|£|GBP)?\s*\d[\d,]*(?:\.\d+)?(?:\s*(?:k|K|L|LPA|lakhs?|crore))?)?(?:\s*(?:\/|\s*per\s*)(?:month|mo|year|yr|annum|week|wk|day|hr|hour))?/i,
      /\b\d+(?:\.\d+)?\s*(?:-|to)\s*\d+(?:\.\d+)?\s*(?:LPA|CTC|k\/month)\b/i
    ];
    for (const re of patterns) {
      const match = text.match(re);
      if (match) return utils.sanitizeText(match[0], 100);
    }
    return '';
  }

  function extractEmploymentType(text) {
    if (!text) return '';
    const types = [];
    const checks = [
      [/\binternship\b/i, 'Internship'],
      [/\bfull[\s-]?time\b/i, 'Full-time'],
      [/\bpart[\s-]?time\b/i, 'Part-time'],
      [/\bcontract\b/i, 'Contract'],
      [/\bfreelance\b/i, 'Freelance'],
      [/\bremote\b/i, 'Remote'],
      [/\bhybrid\b/i, 'Hybrid']
    ];
    for (const [re, label] of checks) {
      if (re.test(text)) types.push(label);
    }
    return types.slice(0, 3).join(', ');
  }

  function extractExperienceFromText(text) {
    if (!text) return '';
    const patterns = [
      /\b\d+\s*(?:[-–to]+)\s*\d+\s*(?:\+)?\s*(?:years?|yrs?)(?:\s+of\s+experience)?\b/i,
      /\b\d+\+\s*(?:years?|yrs?)(?:\s+of\s+experience)?\b/i,
      /\bfreshers?\s+(?:welcome|can\s+apply|eligible)\b/i,
      /\bentry[\s-]?level\b/i,
      /\bno\s+(?:prior\s+)?experience\s+required\b/i
    ];
    for (const re of patterns) {
      const match = text.match(re);
      if (match) return utils.sanitizeText(match[0], 100);
    }
    return '';
  }

  function findTargetedJobContainer(doc) {
    const selectors = [
      '[itemtype*="JobPosting"]',
      '[data-testid*="job-description"]',
      '[data-testid*="job-details"]',
      '.job-description',
      '#job-description',
      '#job-details',
      '.job-details',
      '[class*="job-description"]',
      '[class*="jobDescription"]',
      'main article',
      'main',
      'article'
    ];
    let fallbackEl = null;
    for (const sel of selectors) {
      try {
        const el = doc.querySelector(sel);
        if (el) {
          const txt = utils.sanitizeMultilineText(el.innerText ?? el.textContent ?? '', 6000);
          if (txt.length >= 60) return el;
          if (!fallbackEl && txt.length >= 10) fallbackEl = el;
        }
      } catch {
        // Ignore invalid selector
      }
    }
    return fallbackEl;
  }

  function findApplicationUrl(doc, baseUrl) {
    if (!doc || typeof doc.querySelectorAll !== 'function') return null;
    const links = Array.from(doc.querySelectorAll('a[href], button[data-apply-url]'));
    for (const el of links) {
      const label = utils.sanitizeText(el.textContent || el.getAttribute('aria-label') || '', 80).toLowerCase();
      const cls = String(el.className || '').toLowerCase();
      if (/\bapply\b/.test(label) || cls.includes('apply')) {
        const raw = el.getAttribute('data-apply-url') || el.getAttribute('href');
        const safe = utils.sanitizeUrl(raw, baseUrl);
        if (safe) return safe;
      }
    }
    // Check form action for apply forms
    const forms = Array.from(doc.querySelectorAll('form[action]'));
    for (const form of forms) {
      const txt = utils.sanitizeText(form.textContent || '', 300).toLowerCase();
      if (txt.includes('apply') || txt.includes('resume') || txt.includes('application')) {
        const safe = utils.sanitizeUrl(form.getAttribute('action'), baseUrl);
        if (safe) return safe;
      }
    }
    return null;
  }

  function findCompanyWebsite(doc, currentUrl, jsonLd) {
    const baseOrigin = utils.sanitizeUrl(currentUrl);
    if (jsonLd?.hiringOrganization?.sameAs) {
      const ldSite = utils.sanitizeUrl(
        Array.isArray(jsonLd.hiringOrganization.sameAs)
          ? jsonLd.hiringOrganization.sameAs[0]
          : jsonLd.hiringOrganization.sameAs,
        baseOrigin
      );
      if (ldSite) return ldSite;
    }
    if (jsonLd?.hiringOrganization?.url) {
      const ldUrl = utils.sanitizeUrl(jsonLd.hiringOrganization.url, baseOrigin);
      if (ldUrl) return ldUrl;
    }

    if (doc && typeof doc.querySelectorAll === 'function') {
      const candidates = Array.from(
        doc.querySelectorAll('a[href][class*="website"], a[href][data-testid*="website"], a[href][rel*="noopener"]')
      );
      for (const a of candidates) {
        const label = utils.sanitizeText(a.textContent || '', 80).toLowerCase();
        const href = utils.sanitizeUrl(a.getAttribute('href'), baseOrigin);
        if (!href) continue;
        const host = utils.getRegistrableDomain(href);
        if (!host || JOB_PORTAL_HOSTS.has(host)) continue;
        if (
          label.includes('website') ||
          label.includes('company site') ||
          label.includes('visit') ||
          a.className?.toLowerCase?.().includes('website')
        ) {
          return href;
        }
      }
    }

    const currentHost = utils.getRegistrableDomain(currentUrl);
    if (currentHost && !JOB_PORTAL_HOSTS.has(currentHost)) {
      try {
        return new URL(currentUrl).origin;
      } catch {
        return null;
      }
    }
    return null;
  }

  function detectPageType({ jobTitle, description, applicationUrl, doc, currentUrl }) {
    const host = utils.getRegistrableDomain(currentUrl);
    const titleText = `${jobTitle || ''} ${doc?.title || ''}`.toLowerCase();
    const hasCareerKeywords = /\b(hiring|career|job|internship|vacancy|apply|opening|position|role|stipend|salary)\b/i.test(
      `${titleText} ${(description || '').slice(0, 600)}`
    );

    if (host && JOB_PORTAL_HOSTS.has(host) && (jobTitle || description.length > 100)) {
      return 'job_posting';
    }
    if (jobTitle && (applicationUrl || hasCareerKeywords) && description.length > 80) {
      return 'job_posting';
    }
    if (host && !JOB_PORTAL_HOSTS.has(host)) {
      return hasCareerKeywords ? 'company_career_page' : 'company_website';
    }
    return hasCareerKeywords ? 'job_posting' : 'general_webpage';
  }

  function extract(doc, url) {
    const currentUrl = utils.sanitizeUrl(url || doc?.location?.href) || '';
    const jsonLd = findJobPostingJsonLd(doc);

    const ldTitle = utils.sanitizeText(jsonLd?.title || '', 160);
    const ldCompany = utils.sanitizeText(
      typeof jsonLd?.hiringOrganization === 'string'
        ? jsonLd.hiringOrganization
        : jsonLd?.hiringOrganization?.name || '',
      140
    );
    const ldDescRaw = jsonLd?.description ? stripHtmlTags(String(jsonLd.description)) : '';
    const ldSalary = formatJsonLdSalary(jsonLd?.baseSalary);
    const ldEmpType = Array.isArray(jsonLd?.employmentType)
      ? jsonLd.employmentType.map((v) => utils.sanitizeText(v, 40)).join(', ')
      : utils.sanitizeText(jsonLd?.employmentType || '', 60);
    const ldExp = utils.sanitizeText(
      typeof jsonLd?.experienceRequirements === 'string'
        ? jsonLd.experienceRequirements
        : jsonLd?.experienceRequirements?.monthsOfExperience
          ? `${Math.round(jsonLd.experienceRequirements.monthsOfExperience / 12)} years`
          : '',
      100
    );

    const jobTitle = ldTitle || utils.safeQueryText(doc, [
      '[data-testid*="job-title"]',
      '[class*="job-title"]',
      '[class*="jobTitle"]',
      'main h1',
      'article h1',
      'h1'
    ], 160) || utils.sanitizeText(doc?.title || '', 140);

    const company = ldCompany || utils.safeQueryText(doc, [
      '[data-testid*="company-name"]',
      '[class*="company-name"]',
      '[class*="companyName"]',
      '[class*="employer"]',
      'a[href*="/company/"]'
    ], 140) || utils.safeQueryAttr(doc, ['meta[property="og:site_name"]'], 'content', 120);

    const container = findTargetedJobContainer(doc);
    const containerText = container
      ? utils.sanitizeMultilineText(container.innerText ?? container.textContent ?? '', 6000)
      : '';

    const combinedRawDesc = ldDescRaw ? utils.sanitizeMultilineText(ldDescRaw, 6000) : containerText;
    const sections = splitDescriptionSections(combinedRawDesc);

    const salary = ldSalary || utils.safeQueryText(doc, [
      '[data-testid*="salary"]',
      '[class*="salary"]',
      '[class*="stipend"]',
      '[class*="compensation"]'
    ], 120) || extractSalaryFromText(combinedRawDesc);

    const employmentType = ldEmpType || extractEmploymentType(`${jobTitle} ${combinedRawDesc.slice(0, 1200)}`);
    const experience = ldExp || extractExperienceFromText(combinedRawDesc);

    // Recruiter contact extraction (emails, phones, WhatsApp/Telegram) from targeted container + mailto/tel links
    const contactScopeText = [
      containerText,
      combinedRawDesc,
      utils.safeQueryText(doc, ['footer', '[class*="contact"]', '#contact'], 1500)
    ].filter(Boolean).join('\n');

    const mailtoEmails = doc && typeof doc.querySelectorAll === 'function'
      ? Array.from(doc.querySelectorAll('a[href^="mailto:"]'))
          .map((a) => String(a.getAttribute('href') || '').replace(/^mailto:/i, '').split('?')[0].trim().toLowerCase())
          .filter(Boolean)
      : [];

    const emails = Array.from(new Set([
      ...mailtoEmails,
      ...utils.extractEmails(contactScopeText)
    ])).slice(0, 8);

    const phones = utils.extractPhones(contactScopeText);
    const messaging = utils.extractMessagingContacts(doc, contactScopeText);

    const applicationUrl = findApplicationUrl(doc, currentUrl) ||
      (jsonLd?.url ? utils.sanitizeUrl(jsonLd.url, currentUrl) : null);

    const companyWebsite = findCompanyWebsite(doc, currentUrl, jsonLd);

    const pageType = detectPageType({
      jobTitle,
      description: sections.description,
      applicationUrl,
      doc,
      currentUrl
    });

    return {
      adapter: 'generic',
      page_url: currentUrl,
      page_type: pageType,
      job_title: jobTitle || null,
      company: company || null,
      description: sections.description || null,
      requirements: sections.requirements || null,
      responsibilities: sections.responsibilities || null,
      salary: salary || null,
      employment_type: employmentType || null,
      experience: experience || null,
      recruiter_contact: {
        emails,
        phones,
        messaging_channels: messaging
      },
      application_url: applicationUrl || null,
      company_website: companyWebsite || null
    };
  }

  const api = {
    extract,
    findJobPostingJsonLd,
    splitDescriptionSections,
    extractSalaryFromText,
    extractEmploymentType,
    extractExperienceFromText
  };

  ns.extractors = ns.extractors || {};
  ns.extractors.generic = api;

  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : self);
