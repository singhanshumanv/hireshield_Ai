/**
 * HireShield AI — Internshala Job & Internship Adapter
 * Extracts structured fields from Internshala listings and falls back to generic extractor.
 */
(function initInternshalaExtractor(root) {
  'use strict';

  const ns = (root.HireShield = root.HireShield || {});
  const utils = ns.utils || (typeof require === 'function' ? require('../utils/sanitize.js') : null);
  const generic = ns.extractors?.generic || (typeof require === 'function' ? require('./generic.js') : null);

  function matches(url) {
    const host = utils.getRegistrableDomain(url);
    return host === 'internshala.com';
  }

  function extract(doc, url) {
    const base = generic.extract(doc, url);

    const jobTitle = utils.safeQueryText(doc, [
      '.profile_on_detail_page',
      '.individual_internship .heading_4_5.profile',
      '.heading_4_5.profile',
      '#details_container h1'
    ], 160) || base.job_title;

    const company = utils.safeQueryText(doc, [
      '.individual_internship .company_name .link_display_like_text',
      '.company_name .link_display_like_text',
      '.company_name a',
      '.company_name'
    ], 140) || base.company;

    const salary = utils.safeQueryText(doc, [
      '.stipend',
      '.salary .item_body',
      '.individual_internship_details .stipend_container .item_body'
    ], 120) || base.salary;

    const aboutWork = utils.safeQueryMultiline(doc, [
      '.internship_details .text-container',
      '.section_heading + .text-container',
      '#about_internship + .text-container'
    ], 4000);

    // Collect Internshala detail sections (About work, Skills required, Who can apply)
    const sectionBlocks = doc && typeof doc.querySelectorAll === 'function'
      ? Array.from(doc.querySelectorAll('.internship_details .section_heading, .detail_view .section_heading'))
      : [];

    let responsibilities = '';
    let requirements = '';
    const extraBlocks = [];

    for (const heading of sectionBlocks) {
      const label = utils.sanitizeText(heading.textContent || '', 100).toLowerCase();
      const next = heading.nextElementSibling;
      const body = next ? utils.sanitizeMultilineText(next.innerText ?? next.textContent ?? '', 2500) : '';
      if (!body) continue;

      if (label.includes('about the work') || label.includes('responsibilit') || label.includes('job')) {
        responsibilities = responsibilities ? `${responsibilities}\n${body}` : body;
      } else if (label.includes('skill') || label.includes('who can apply') || label.includes('requirement') || label.includes('eligib')) {
        requirements = requirements ? `${requirements}\n${body}` : body;
      } else {
        extraBlocks.push(`${utils.sanitizeText(heading.textContent || '', 80)}\n${body}`);
      }
    }

    const skillsText = utils.safeQueryText(doc, [
      '.round_tabs_container',
      '.skills_container'
    ], 600);
    if (skillsText && !requirements.includes(skillsText)) {
      requirements = requirements ? `${requirements}\nSkills: ${skillsText}` : `Skills: ${skillsText}`;
    }

    const description = utils.sanitizeMultilineText(
      [responsibilities, requirements, aboutWork, ...extraBlocks].filter(Boolean).join('\n\n'),
      5500
    ) || base.description;

    const websiteHref = utils.safeQueryAttr(doc, [
      '.website_link a[href]',
      '#company_website a[href]',
      'a.website_link[href]'
    ], 'href', 400);
    const companyWebsite = utils.sanitizeUrl(websiteHref, url) || base.company_website;

    const applyHref = utils.safeQueryAttr(doc, [
      '#apply_now_button[href]',
      'a#easy_apply_button[href]',
      '.apply_now_btn[href]'
    ], 'href', 400);
    const applicationUrl = utils.sanitizeUrl(applyHref, url) || base.application_url || utils.sanitizeUrl(url);

    const isInternship = /internship/i.test(url || '') || /internship/i.test(jobTitle || '');
    const employmentType = base.employment_type || (isInternship ? 'Internship' : 'Full-time');

    const descEmails = utils.extractEmails(description || '');
    const descPhones = utils.extractPhones(description || '');
    const messaging = utils.extractMessagingContacts(doc, description || '');

    return {
      ...base,
      adapter: 'internshala',
      page_type: 'job_posting',
      job_title: jobTitle,
      company,
      description,
      requirements: requirements || base.requirements,
      responsibilities: responsibilities || base.responsibilities,
      salary,
      employment_type: employmentType,
      experience: base.experience || (isInternship ? 'Entry level / Student' : null),
      recruiter_contact: {
        emails: Array.from(new Set([...(base.recruiter_contact?.emails || []), ...descEmails])).slice(0, 8),
        phones: Array.from(new Set([...(base.recruiter_contact?.phones || []), ...descPhones])).slice(0, 6),
        messaging_channels: Array.from(new Set([...(base.recruiter_contact?.messaging_channels || []), ...messaging]))
      },
      application_url: applicationUrl,
      company_website: companyWebsite
    };
  }

  const api = { matches, extract };
  ns.extractors = ns.extractors || {};
  ns.extractors.internshala = api;

  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : self);
