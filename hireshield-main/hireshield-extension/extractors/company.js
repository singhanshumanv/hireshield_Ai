/**
 * HireShield AI — Company Website Credibility Inspector
 * Evaluates publicly visible webpage signals without claiming legal/registration verification.
 */
(function initCompanyInspector(root) {
  'use strict';

  const ns = (root.HireShield = root.HireShield || {});
  const utils = ns.utils || (typeof require === 'function' ? require('../utils/sanitize.js') : null);

  const SHORTENER_DOMAINS = new Set([
    'bit.ly', 'tinyurl.com', 't.co', 'goo.gl', 'ow.ly', 'is.gd', 'rb.gy', 'cutt.ly', 'shorturl.at'
  ]);

  const GENERIC_FORM_DOMAINS = new Set([
    'forms.gle', 'docs.google.com', 'typeform.com', 'tally.so', 'jotform.com', 'surveymonkey.com', 'airtable.com'
  ]);

  const TRUSTED_ATS_DOMAINS = new Set([
    'greenhouse.io', 'lever.co', 'workday.com', 'myworkdayjobs.com', 'ashbyhq.com',
    'smartrecruiters.com', 'icims.com', 'jobvite.com', 'bamboohr.com', 'workable.com',
    'recruitee.com', 'rippling.com', 'linkedin.com', 'internshala.com', 'indeed.com', 'naukri.com'
  ]);

  const PLACEHOLDER_PATTERNS = [
    /\blorem\s+ipsum\b/i,
    /\bcoming\s+soon\b/i,
    /\bunder\s+construction\b/i,
    /\byour\s+company\s+name\b/i,
    /\bexample\s+(?:company|corp|inc)\b/i,
    /\bacme\s+(?:corp|inc|technologies)\b/i,
    /\[(?:insert|your|company)\s+[^\]]+\]/i
  ];

  function normalizeBrandToken(name) {
    return String(name || '')
      .toLowerCase()
      .replace(/\b(?:pvt|private|ltd|limited|inc|llc|llp|corp|corporation|technologies|tech|solutions|services|labs|group|india)\b/g, '')
      .replace(/[^a-z0-9]/g, '');
  }

  function inspect(doc, extracted) {
    const signals = [];
    const currentUrl = utils.sanitizeUrl(extracted?.page_url || doc?.location?.href) || '';
    const companySiteUrl = utils.sanitizeUrl(extracted?.company_website) || null;
    const referenceDomain = utils.getRegistrableDomain(companySiteUrl || currentUrl);
    const currentDomain = utils.getRegistrableDomain(currentUrl);
    const isCompanySiteContext = extracted?.page_type === 'company_website' ||
      extracted?.page_type === 'company_career_page' ||
      (companySiteUrl && currentDomain === utils.getRegistrableDomain(companySiteUrl));

    // 1. Company name consistency
    const claimedName = extracted?.company || '';
    if (claimedName) {
      const normalizedClaimed = normalizeBrandToken(claimedName);
      const siteTitle = utils.sanitizeText(doc?.title || '', 200);
      const ogSite = utils.safeQueryAttr(doc, ['meta[property="og:site_name"]'], 'content', 120);
      const footerText = utils.safeQueryText(doc, ['footer'], 500);

      if (referenceDomain && normalizedClaimed.length >= 3) {
        const domainBase = referenceDomain.split('.')[0].replace(/[^a-z0-9]/g, '');
        const domainMatchesBrand = domainBase.includes(normalizedClaimed.slice(0, 4)) ||
          normalizedClaimed.includes(domainBase.slice(0, 4));
        if (companySiteUrl && !domainMatchesBrand && !TRUSTED_ATS_DOMAINS.has(referenceDomain)) {
          signals.push({
            id: 'name_domain_mismatch',
            category: 'identity',
            severity: 'moderate',
            label: 'Company name and website domain differ',
            evidence: `Company "${claimedName}" linked with domain "${referenceDomain}"`,
            explanation: 'The claimed company name does not visibly match the linked website domain. Some firms operate under parent or brand domains, so verify ownership.'
          });
        } else if (companySiteUrl && domainMatchesBrand) {
          signals.push({
            id: 'name_domain_consistent',
            category: 'identity',
            severity: 'positive',
            label: 'Company name aligns with website domain',
            evidence: `"${claimedName}" aligns with "${referenceDomain}"`,
            explanation: 'Publicly visible brand naming is consistent with the linked domain name.'
          });
        }
      }

      if (isCompanySiteContext && footerText) {
        const copyrightMatch = footerText.match(/©\s*(?:\d{4}\s*)?([A-Za-z0-9 &.,'-]{3,60})/);
        if (copyrightMatch) {
          const footerBrand = normalizeBrandToken(copyrightMatch[1]);
          if (footerBrand.length >= 3 && normalizedClaimed.length >= 3 &&
            !footerBrand.includes(normalizedClaimed.slice(0, 4)) &&
            !normalizedClaimed.includes(footerBrand.slice(0, 4))) {
            signals.push({
              id: 'footer_brand_mismatch',
              category: 'identity',
              severity: 'moderate',
              label: 'Footer copyright name differs from page brand',
              evidence: `Header/page "${claimedName}" vs footer "${utils.sanitizeText(copyrightMatch[1], 60)}"`,
              explanation: 'Inconsistent company names between the page and footer copyright notice can indicate cloned or template pages.'
            });
          }
        }
      } else if (isCompanySiteContext && ogSite && normalizeBrandToken(ogSite) &&
        normalizeBrandToken(ogSite) !== normalizedClaimed &&
        !normalizeBrandToken(ogSite).includes(normalizedClaimed) &&
        !normalizedClaimed.includes(normalizeBrandToken(ogSite)) &&
        siteTitle) {
        signals.push({
          id: 'meta_brand_mismatch',
          category: 'identity',
          severity: 'low',
          label: 'Site metadata brand differs slightly from company title',
          evidence: `og:site_name "${ogSite}" vs "${claimedName}"`,
          explanation: 'Check whether this is a subsidiary or an unconfigured site template.'
        });
      }
    } else {
      signals.push({
        id: 'missing_company_name',
        category: 'identity',
        severity: 'moderate',
        label: 'Company identity not clearly stated',
        evidence: 'No explicit hiring organization name extracted from structured metadata or page headers.',
        explanation: 'Legitimate job postings and company sites typically identify the employing organization clearly.'
      });
    }

    // 2. Business email vs free email providers
    const emails = extracted?.recruiter_contact?.emails || [];
    if (emails.length > 0) {
      const freeEmails = emails.filter((e) => utils.isFreeEmailProvider(e));
      const businessEmails = emails.filter((e) => !utils.isFreeEmailProvider(e));

      if (freeEmails.length > 0) {
        signals.push({
          id: 'free_email_provider',
          category: 'contact',
          severity: businessEmails.length === 0 ? 'high' : 'moderate',
          label: 'Free webmail address used for recruitment contact',
          evidence: freeEmails.slice(0, 3).join(', '),
          explanation: 'Using a free consumer email provider (e.g., Gmail/Yahoo) instead of a custom company domain is a common indicator of unverified recruiters, though very small startups occasionally use them.'
        });
      }

      if (businessEmails.length > 0) {
        const companyHost = utils.getRegistrableDomain(companySiteUrl || (isCompanySiteContext ? currentUrl : ''));
        const mismatched = companyHost
          ? businessEmails.filter((e) => utils.getRegistrableDomain(e.split('@')[1]) !== companyHost)
          : [];
        if (mismatched.length > 0 && companyHost && !TRUSTED_ATS_DOMAINS.has(companyHost)) {
          signals.push({
            id: 'email_domain_mismatch',
            category: 'contact',
            severity: 'moderate',
            label: 'Recruiter email domain differs from company website',
            evidence: `${mismatched[0]} vs website ${companyHost}`,
            explanation: 'Confirm whether the email belongs to an authorized recruiting agency or an unrelated third party.'
          });
        } else {
          signals.push({
            id: 'business_email_present',
            category: 'contact',
            severity: 'positive',
            label: 'Custom domain business email detected',
            evidence: businessEmails.slice(0, 2).join(', '),
            explanation: 'Contact uses a non-free domain address.'
          });
        }
      }
    }

    // 3. Company website presence & page-level contact/legal links
    if (!companySiteUrl) {
      signals.push({
        id: 'missing_company_website',
        category: 'presence',
        severity: 'low',
        label: 'No official company website link found',
        evidence: 'Neither structured metadata nor listing details exposed a company domain.',
        explanation: 'Verify the employer independently via search engines or official registries before sharing documents.'
      });
    }

    if (doc && typeof doc.querySelectorAll === 'function' && isCompanySiteContext) {
      const allLinks = Array.from(doc.querySelectorAll('a[href]'));
      const linkLabels = allLinks.map((a) => `${a.textContent || ''} ${a.getAttribute('href') || ''}`.toLowerCase());
      const hasContactLink = linkLabels.some((t) => /\b(contact|support|reach us|get in touch)\b/.test(t));
      const hasPrivacyOrTerms = linkLabels.some((t) => /\b(privacy|terms|legal|imprint)\b/.test(t));
      const hasMailOrPhone = emails.length > 0 || (extracted?.recruiter_contact?.phones?.length || 0) > 0;

      if (!hasContactLink && !hasMailOrPhone) {
        signals.push({
          id: 'missing_contact_info',
          category: 'contact',
          severity: 'moderate',
          label: 'Limited or missing verifiable contact details',
          evidence: 'No dedicated contact page link, email address, or phone number found on page.',
          explanation: 'Established businesses typically publish clear contact channels on their website.'
        });
      }

      if (!hasPrivacyOrTerms) {
        signals.push({
          id: 'missing_legal_pages',
          category: 'completeness',
          severity: 'low',
          label: 'Privacy policy or terms links not found',
          evidence: 'No Privacy Policy or Terms of Service anchor detected in page links.',
          explanation: 'Early-stage landing pages sometimes omit legal links, though established employers normally include them.'
        });
      }

      // 4. Placeholder text & incomplete info
      const sampleText = utils.sanitizeText(
        [
          utils.safeQueryText(doc, ['main', 'header', 'footer', 'section'], 2500),
          extracted?.description || ''
        ].join(' '),
        4000
      );

      const matchedPlaceholders = PLACEHOLDER_PATTERNS
        .map((re) => sampleText.match(re)?.[0])
        .filter(Boolean);

      if (matchedPlaceholders.length > 0) {
        signals.push({
          id: 'placeholder_content',
          category: 'completeness',
          severity: 'high',
          label: 'Placeholder or unfinished template text detected',
          evidence: matchedPlaceholders.slice(0, 3).map((m) => `"${m}"`).join(', '),
          explanation: 'Unreplaced placeholder text suggests the website was published hastily or without authentic business content.'
        });
      }

      // 5. Broken or non-functional links (client-side detectable)
      const navFooterLinks = Array.from(doc.querySelectorAll('nav a[href], footer a[href], header a[href]'));
      const inspectedLinks = navFooterLinks.length > 0 ? navFooterLinks : allLinks.slice(0, 40);
      let deadLinkCount = 0;
      for (const a of inspectedLinks) {
        const href = String(a.getAttribute('href') || '').trim().toLowerCase();
        if (href === '#' || href === '' || href.startsWith('javascript:void')) {
          deadLinkCount += 1;
        }
      }
      if (inspectedLinks.length >= 3 && deadLinkCount >= 2 && deadLinkCount / inspectedLinks.length >= 0.35) {
        signals.push({
          id: 'dead_navigation_links',
          category: 'functionality',
          severity: 'moderate',
          label: 'Multiple non-functional navigation or footer links',
          evidence: `${deadLinkCount} of ${inspectedLinks.length} inspected links point to "#" or empty targets.`,
          explanation: 'High proportions of placeholder anchor links often appear on incomplete or hastily generated company websites.'
        });
      }
    }

    // 6. Suspicious application redirects
    const appUrl = utils.sanitizeUrl(extracted?.application_url);
    if (appUrl) {
      const appDomain = utils.getRegistrableDomain(appUrl);
      if (appDomain && SHORTENER_DOMAINS.has(appDomain)) {
        signals.push({
          id: 'shortened_apply_url',
          category: 'redirect',
          severity: 'high',
          label: 'Application link uses a URL shortener',
          evidence: appUrl,
          explanation: 'Shortened URLs obscure the final destination domain and are frequently used to mask unverified forms or phishing redirects.'
        });
      } else if (appDomain && GENERIC_FORM_DOMAINS.has(appDomain)) {
        signals.push({
          id: 'generic_form_apply',
          category: 'redirect',
          severity: 'moderate',
          label: 'Application routes to a generic third-party form builder',
          evidence: appUrl,
          explanation: 'While small teams occasionally use Google Forms or Typeform, never enter banking details, ID documents, or payment information into generic forms.'
        });
      } else if (
        appDomain &&
        referenceDomain &&
        appDomain !== referenceDomain &&
        appDomain !== currentDomain &&
        !TRUSTED_ATS_DOMAINS.has(appDomain)
      ) {
        signals.push({
          id: 'external_apply_redirect',
          category: 'redirect',
          severity: 'low',
          label: 'Application redirects to an unrelated external domain',
          evidence: `Applies on "${appDomain}" instead of "${referenceDomain}"`,
          explanation: 'Verify that the external domain is an authorized recruiting partner or ATS before submitting personal data.'
        });
      }
    }

    const highCount = signals.filter((s) => s.severity === 'high').length;
    const modCount = signals.filter((s) => s.severity === 'moderate').length;
    const posCount = signals.filter((s) => s.severity === 'positive').length;

    let status = 'unverified';
    if (highCount > 0 || modCount >= 2) {
      status = 'suspicious_signals';
    } else if (posCount >= 2 && modCount === 0 && highCount === 0) {
      status = 'consistent_signals';
    } else if (posCount >= 1 && modCount <= 1) {
      status = 'partially_consistent';
    }

    return {
      status,
      inspected_domain: referenceDomain || currentDomain || null,
      signals,
      disclaimer: 'Credibility checks inspect publicly visible webpage details only and do not verify legal business registration or corporate standing.'
    };
  }

  const api = {
    inspect,
    SHORTENER_DOMAINS,
    GENERIC_FORM_DOMAINS,
    TRUSTED_ATS_DOMAINS
  };

  ns.extractors = ns.extractors || {};
  ns.extractors.company = api;

  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : self);
