/**
 * HireShield AI — LinkedIn Job Posting Adapter
 * Extracts structured recruitment details from LinkedIn job views and falls back to generic extractor.
 */
(function initLinkedInExtractor(root) {
  'use strict';

  const ns = (root.HireShield = root.HireShield || {});
  const utils = ns.utils || (typeof require === 'function' ? require('../utils/sanitize.js') : null);
  const generic = ns.extractors?.generic || (typeof require === 'function' ? require('./generic.js') : null);

  function matches(url) {
    const host = utils.getRegistrableDomain(url);
    return host === 'linkedin.com';
  }

  function extract(doc, url) {
    const base = generic.extract(doc, url);

    const jobTitle = utils.safeQueryText(doc, [
      '.job-details-jobs-unified-top-card__job-title h1',
      '.job-details-jobs-unified-top-card__job-title',
      '.top-card-layout__title',
      'h1.topcard__title',
      'h1.t-24'
    ], 160) || base.job_title;

    const company = utils.safeQueryText(doc, [
      '.job-details-jobs-unified-top-card__company-name a',
      '.job-details-jobs-unified-top-card__company-name',
      '.topcard__org-name-link',
      '.top-card-layout__second-subline a'
    ], 140) || base.company;

    const descriptionRaw = utils.safeQueryMultiline(doc, [
      '.jobs-description__content .jobs-box__html-content',
      '.jobs-description-content__text',
      '.show-more-less-html__markup',
      '#job-details'
    ], 6000);

    const split = descriptionRaw
      ? generic.splitDescriptionSections(descriptionRaw)
      : {
          description: base.description,
          requirements: base.requirements,
          responsibilities: base.responsibilities
        };

    const insightText = utils.safeQueryText(doc, [
      '.job-details-jobs-unified-top-card__job-insight',
      '.job-details-jobs-unified-top-card__primary-description-container',
      '.description__job-criteria-list'
    ], 600);

    const criteriaItems = doc && typeof doc.querySelectorAll === 'function'
      ? Array.from(doc.querySelectorAll('.description__job-criteria-item, .job-details-jobs-unified-top-card__job-insight'))
          .map((el) => utils.sanitizeText(el.innerText ?? el.textContent ?? '', 180))
          .filter(Boolean)
      : [];

    const criteriaCombined = `${insightText}\n${criteriaItems.join('\n')}`;

    const salary = generic.extractSalaryFromText(criteriaCombined) ||
      generic.extractSalaryFromText(descriptionRaw) ||
      base.salary;

    const employmentType = generic.extractEmploymentType(criteriaCombined) || base.employment_type;
    const experience = generic.extractExperienceFromText(criteriaCombined) || base.experience;

    // External apply link if LinkedIn routes off-site
    const applyHref = utils.safeQueryAttr(doc, [
      '.jobs-apply-button--top-card a[href]',
      'a.apply-button[href]',
      'a[data-tracking-control-name*="apply"][href]'
    ], 'href', 500);
    const applicationUrl = utils.sanitizeUrl(applyHref, url) || base.application_url || utils.sanitizeUrl(url);

    // Recruiter / hirer card on LinkedIn
    const hirerName = utils.safeQueryText(doc, [
      '.hirer-card__hirer-information .jobs-poster__name',
      '.hirer-card__hirer-information strong'
    ], 100);

    const descEmails = utils.extractEmails(descriptionRaw || '');
    const descPhones = utils.extractPhones(descriptionRaw || '');
    const messaging = utils.extractMessagingContacts(doc, descriptionRaw || '');

    const emails = Array.from(new Set([...(base.recruiter_contact?.emails || []), ...descEmails])).slice(0, 8);
    const phones = Array.from(new Set([...(base.recruiter_contact?.phones || []), ...descPhones])).slice(0, 6);
    const channels = Array.from(new Set([
      ...(base.recruiter_contact?.messaging_channels || []),
      ...messaging,
      ...(hirerName ? [`LinkedIn Poster: ${hirerName}`] : [])
    ]));

    return {
      ...base,
      adapter: 'linkedin',
      page_type: 'job_posting',
      job_title: jobTitle,
      company,
      description: split.description || base.description,
      requirements: split.requirements || base.requirements,
      responsibilities: split.responsibilities || base.responsibilities,
      salary,
      employment_type: employmentType,
      experience,
      recruiter_contact: {
        emails,
        phones,
        messaging_channels: channels
      },
      application_url: applicationUrl
    };
  }

  const api = { matches, extract };
  ns.extractors = ns.extractors || {};
  ns.extractors.linkedin = api;

  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : self);
