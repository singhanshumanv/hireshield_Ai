/**
 * HireShield AI — Website Authenticity Heuristics Detector
 * Inspects technical, layout, and content clues for template-based or AI-assisted website generation.
 *
 * Limitations:
 * - Visual aesthetics alone (Tailwind CSS, React, gradients, glassmorphism) are NOT treated as AI indicators.
 * - Detection is inherently probabilistic; outputs observed indicators and confidence, never definitive claims.
 * - Website builder usage does NOT automatically indicate recruitment fraud.
 */
(function initWebsiteAuthenticity(root) {
  'use strict';

  const ns = (root.HireShield = root.HireShield || {});
  const utils = ns.utils || (typeof require === 'function' ? require('../utils/sanitize.js') : null);

  const AI_BUILDER_DOMAINS = [
    { pattern: /(?:^|\.)lovable\.(?:app|dev)$/i, name: 'Lovable' },
    { pattern: /(?:^|\.)gptengineer\.app$/i, name: 'Lovable / GPT Engineer' },
    { pattern: /(?:^|\.)bolt\.(?:new|host)$/i, name: 'Bolt' },
    { pattern: /(?:^|\.)(?:replit\.app|repl\.co|replit\.dev)$/i, name: 'Replit' },
    { pattern: /(?:^|\.)base44\.(?:app|com)$/i, name: 'Base44' },
    { pattern: /(?:^|\.)manus\.(?:space|im)$/i, name: 'Manus' },
    { pattern: /(?:^|\.)framer\.(?:website|ai|app)$/i, name: 'Framer' },
    { pattern: /(?:^|\.)durable(?:sites)?\.co(?:m)?$/i, name: 'Durable' }
  ];

  const BUILDER_ASSET_SIGNATURES = [
    { re: /framerusercontent\.com|framer\.com\/m\//i, label: 'Framer asset CDN / runtime' },
    { re: /gptengineer\.js|lovable\.dev|lovable-tagger/i, label: 'Lovable / GPT Engineer script reference' },
    { re: /base44\.app|base44-sdk/i, label: 'Base44 platform reference' },
    { re: /durable\.co|durablesites/i, label: 'Durable website builder reference' },
    { re: /bolt\.new|webcontainer\.io/i, label: 'Bolt / WebContainer reference' },
    { re: /replit\.com|replit-badge/i, label: 'Replit hosting/badge reference' }
  ];

  const DEFAULT_TITLES = [
    'vite + react',
    'vite + react + ts',
    'create next app',
    'react app',
    'lovable app',
    'bolt app',
    'my website',
    'home - company',
    'document',
    'untitled'
  ];

  const STOCK_IMAGE_HOSTS = [
    'images.unsplash.com',
    'unsplash.com',
    'images.pexels.com',
    'pexels.com',
    'shutterstock.com',
    'pixabay.com',
    'istockphoto.com',
    'freepik.com'
  ];

  const GENERIC_CORPORATE_PHRASES = [
    'cutting-edge solutions',
    'revolutionizing the industry',
    'empowering businesses',
    'seamless synergy',
    'next-generation platform',
    'transforming the future',
    'unlock your potential',
    'innovative solutions tailored',
    'elevate your business',
    'world-class excellence',
    'driven by innovation',
    'seamless experience'
  ];

  const PLACEHOLDER_PERSONAS = [
    /\bjohn\s+doe\b/i,
    /\bjane\s+doe\b/i,
    /\bjane\s+smith\b/i,
    /\bsarah\s+j\.?,?\s*ceo\b/i,
    /\bacme\s+(?:inc|corp|co)\b/i,
    /\btechcorp\b/i,
    /\btestimonial\s+\d\b/i,
    /\bcustomer\s+name\b/i
  ];

  const KNOWN_JOB_BOARDS = new Set([
    'linkedin.com', 'internshala.com', 'indeed.com', 'naukri.com',
    'glassdoor.com', 'wellfound.com', 'greenhouse.io', 'lever.co', 'workday.com'
  ]);

  function collectHtmlComments(doc, maxNodes = 40) {
    const comments = [];
    if (!doc) return comments;
    const targets = [doc.documentElement, doc.head, doc.body].filter(Boolean);
    for (const parent of targets) {
      const children = parent.childNodes ? Array.from(parent.childNodes) : [];
      for (const node of children) {
        if (node.nodeType === 8 && node.nodeValue) {
          comments.push(utils.sanitizeText(node.nodeValue, 160));
          if (comments.length >= maxNodes) return comments;
        }
      }
    }
    return comments;
  }

  function inspectTechnicalClues(doc, url, companyWebsite) {
    const signals = [];
    let score = 0;

    const urlsToCheck = [url, companyWebsite].filter(Boolean);
    for (const candidateUrl of urlsToCheck) {
      const host = utils.extractDomain(candidateUrl);
      if (!host) continue;
      for (const builder of AI_BUILDER_DOMAINS) {
        if (builder.pattern.test(host)) {
          signals.push({
            category: 'technical',
            severity: 'high',
            indicator: `Hosted on ${builder.name} builder domain`,
            evidence: host,
            explanation: `The domain matches a known AI/no-code website builder (${builder.name}). Legitimate startups sometimes prototype on these platforms, so treat this as context rather than proof of fraud.`
          });
          score += 35;
          break;
        }
      }
    }

    if (!doc || typeof doc.querySelectorAll !== 'function') {
      return { signals, score: Math.min(100, score) };
    }

    // Meta generator tag
    const generator = utils.safeQueryAttr(doc, ['meta[name="generator"]'], 'content', 120);
    if (generator && /(?:lovable|bolt|framer|durable|base44|manus|replit|wix|webflow)/i.test(generator)) {
      signals.push({
        category: 'technical',
        severity: 'moderate',
        indicator: 'Builder metadata tag present',
        evidence: `meta[name="generator"] = "${generator}"`,
        explanation: 'Page metadata identifies a rapid site builder or template generator.'
      });
      score += 20;
    }

    // Script/link asset signatures
    const resourceEls = Array.from(doc.querySelectorAll('script[src], link[href], img[src]')).slice(0, 80);
    const matchedAssets = new Set();
    for (const el of resourceEls) {
      const ref = String(el.getAttribute('src') || el.getAttribute('href') || '');
      for (const sig of BUILDER_ASSET_SIGNATURES) {
        if (sig.re.test(ref) && !matchedAssets.has(sig.label)) {
          matchedAssets.add(sig.label);
          signals.push({
            category: 'technical',
            severity: 'moderate',
            indicator: sig.label,
            evidence: utils.sanitizeText(ref, 140),
            explanation: 'Asset or script references point to an AI/no-code site builder runtime.'
          });
          score += 18;
        }
      }
    }

    // Builder HTML comments or data-* attributes
    const comments = collectHtmlComments(doc);
    const builderComment = comments.find((c) => /(?:generated\s+by|lovable|bolt|framer|durable|base44|gptengineer)/i.test(c));
    if (builderComment) {
      signals.push({
        category: 'technical',
        severity: 'low',
        indicator: 'Generator comment in HTML source',
        evidence: builderComment,
        explanation: 'Top-level HTML comments reference a site generator or starter template.'
      });
      score += 10;
    }

    const hasBuilderDataAttr = Boolean(
      doc.querySelector('[data-framer-name], [data-framer-hydrate-v2], [data-lovable-id], [data-bolt-id], [data-base44-id]')
    );
    if (hasBuilderDataAttr) {
      signals.push({
        category: 'technical',
        severity: 'low',
        indicator: 'Builder-specific DOM data attributes',
        evidence: 'Detected builder-managed data-* attributes in page elements.',
        explanation: 'DOM attributes match a visual or AI-assisted site builder output.'
      });
      score += 12;
    }

    // Unconfigured default title / missing metadata
    const titleLower = utils.sanitizeText(doc.title || '', 120).toLowerCase();
    if (titleLower && DEFAULT_TITLES.includes(titleLower)) {
      signals.push({
        category: 'technical',
        severity: 'moderate',
        indicator: 'Unconfigured default template page title',
        evidence: `Title: "${utils.sanitizeText(doc.title, 80)}"`,
        explanation: 'Default starter titles (e.g., "Vite + React") indicate the site was deployed without basic metadata configuration.'
      });
      score += 20;
    }

    // Dummy href="#" links
    const anchors = Array.from(doc.querySelectorAll('a[href]')).slice(0, 100);
    const dummyAnchors = anchors.filter((a) => {
      const h = String(a.getAttribute('href') || '').trim().toLowerCase();
      return h === '#' || h === '#!' || h === 'javascript:void(0)';
    });
    if (anchors.length >= 4 && dummyAnchors.length >= 3 && dummyAnchors.length / anchors.length >= 0.3) {
      signals.push({
        category: 'technical',
        severity: 'moderate',
        indicator: 'High proportion of dummy anchor links',
        evidence: `${dummyAnchors.length} of ${anchors.length} links point to "#" or no-op targets.`,
        explanation: 'Placeholder links commonly remain when template or generated sites are published incomplete.'
      });
      score += 18;
    }

    // Non-functional forms / static buttons inside forms
    const forms = Array.from(doc.querySelectorAll('form')).slice(0, 15);
    let suspectForms = 0;
    for (const form of forms) {
      const action = String(form.getAttribute('action') || '').trim();
      const hasOnSubmit = Boolean(form.getAttribute('onsubmit'));
      const submitBtn = form.querySelector('button[type="submit"], input[type="submit"]');
      const staticBtn = form.querySelector('button:not([type="submit"])');
      if (!action && !hasOnSubmit && !submitBtn && staticBtn) {
        suspectForms += 1;
      }
    }
    if (suspectForms > 0) {
      signals.push({
        category: 'technical',
        severity: 'low',
        indicator: 'Form elements appear static in DOM inspection',
        evidence: `${suspectForms} form(s) lack an action target and submit button type.`,
        explanation: 'In static DOM inspection, the form has no action URL or submit control; client-side JS frameworks may still bind handlers dynamically.'
      });
      score += 10;
    }

    return { signals, score: Math.min(100, score) };
  }

  function inspectLayoutClues(doc) {
    const signals = [];
    let score = 0;
    if (!doc || typeof doc.querySelectorAll !== 'function') {
      return { signals, score };
    }

    // Repetitive template section structures
    const sections = Array.from(doc.querySelectorAll('main > section, body > section, section')).slice(0, 20);
    if (sections.length >= 4) {
      const signatures = new Map();
      for (const sec of sections) {
        const cardCount = sec.querySelectorAll('article, .card, [class*="card"], [class*="feature"], [class*="grid"] > div').length;
        const headingCount = sec.querySelectorAll('h2, h3').length;
        if (cardCount >= 3) {
          const sig = `cards:${cardCount}-headings:${headingCount}`;
          signatures.set(sig, (signatures.get(sig) || 0) + 1);
        }
      }
      const repeated = Array.from(signatures.entries()).find(([, count]) => count >= 2);
      if (repeated) {
        signals.push({
          category: 'layout',
          severity: 'low',
          indicator: 'Repetitive multi-column section structure',
          evidence: `Detected ${repeated[1]} sections with near-identical card/heading counts (${repeated[0]}).`,
          explanation: 'Repeated uniform section grids are common in generated landing-page templates, though many legitimate SaaS sites also use them.'
        });
        score += 15;
      }
    }

    // Generic SaaS landing-page cadence check
    const sectionHeadings = Array.from(doc.querySelectorAll('section h1, section h2, main h2'))
      .map((h) => utils.sanitizeText(h.textContent || '', 80).toLowerCase())
      .filter(Boolean);
    const cadenceBuckets = [
      sectionHeadings.some((t) => /\b(features?|capabilities|solutions)\b/.test(t)),
      sectionHeadings.some((t) => /\b(testimonials?|what\s+(?:our\s+)?clients\s+say|reviews)\b/.test(t)),
      sectionHeadings.some((t) => /\b(pricing|plans)\b/.test(t)),
      sectionHeadings.some((t) => /\b(faq|frequently\s+asked)\b/.test(t)),
      sectionHeadings.some((t) => /\b(get\s+started|ready\s+to\s+transform|book\s+a\s+demo)\b/.test(t))
    ].filter(Boolean).length;

    if (cadenceBuckets >= 4) {
      signals.push({
        category: 'layout',
        severity: 'low',
        indicator: 'Generic SaaS landing-page section cadence',
        evidence: `${cadenceBuckets} of 5 standard template sections (Features, Testimonials, Pricing, FAQ, CTA) present.`,
        explanation: 'A textbook SaaS template layout on a company claiming to be an established employer warrants checking concrete business details.'
      });
      score += 14;
    }

    // Excessive stock visuals
    const imgs = Array.from(doc.querySelectorAll('img[src]')).slice(0, 60);
    if (imgs.length >= 3) {
      const stockImgs = imgs.filter((img) => {
        const src = String(img.getAttribute('src') || '').toLowerCase();
        return STOCK_IMAGE_HOSTS.some((host) => src.includes(host));
      });
      if (stockImgs.length >= 3 && stockImgs.length / imgs.length >= 0.5) {
        signals.push({
          category: 'layout',
          severity: 'moderate',
          indicator: 'Heavy reliance on external stock photography',
          evidence: `${stockImgs.length} of ${imgs.length} images link directly to public stock-photo CDNs.`,
          explanation: 'AI site generators frequently populate pages with stock photo URLs instead of authentic team or product imagery.'
        });
        score += 20;
      }
    }

    return { signals, score: Math.min(100, score) };
  }

  function inspectContentClues(doc, extracted, companyCredibility) {
    const signals = [];
    let score = 0;

    const textSample = utils.sanitizeText(
      [
        extracted?.description || '',
        utils.safeQueryText(doc, ['main', 'body'], 4500)
      ].join(' '),
      5000
    );
    const lowerSample = textSample.toLowerCase();

    // Generic corporate copy without concrete details
    const matchedBuzzwords = GENERIC_CORPORATE_PHRASES.filter((phrase) => lowerSample.includes(phrase));
    if (matchedBuzzwords.length >= 3) {
      signals.push({
        category: 'content',
        severity: 'moderate',
        indicator: 'High density of generic corporate copy',
        evidence: matchedBuzzwords.slice(0, 4).map((p) => `"${p}"`).join(', '),
        explanation: 'Broad marketing clichés without concrete product, client, or operational specifics are characteristic of generated placeholder copy.'
      });
      score += 22;
    }

    // Placeholder testimonials / customer names
    const matchedPersonas = PLACEHOLDER_PERSONAS
      .map((re) => textSample.match(re)?.[0])
      .filter(Boolean);
    if (matchedPersonas.length > 0) {
      signals.push({
        category: 'content',
        severity: 'high',
        indicator: 'Placeholder testimonial or sample entity names',
        evidence: matchedPersonas.slice(0, 3).map((m) => `"${m}"`).join(', '),
        explanation: 'Sample persona or placeholder company names suggest unverified or template-generated social proof.'
      });
      score += 28;
    }

    // Missing verifiable contact info (leveraging company credibility observation)
    const missingContact = companyCredibility?.signals?.some(
      (s) => s.id === 'missing_contact_info' || s.id === 'missing_company_website'
    );
    if (missingContact) {
      signals.push({
        category: 'content',
        severity: 'low',
        indicator: 'Sparse verifiable business contact details',
        evidence: 'Limited concrete contact channels or entity details observed.',
        explanation: 'Generated template sites often omit physical addresses, named leadership, and verifiable contact channels.'
      });
      score += 12;
    }

    // Inconsistent descriptions between meta description and hero/about copy
    const metaDesc = utils.safeQueryAttr(doc, ['meta[name="description"]', 'meta[property="og:description"]'], 'content', 300);
    const heroText = utils.safeQueryText(doc, ['main h1 + p', 'header p', '.hero p'], 300);
    if (metaDesc && heroText && metaDesc.length > 40 && heroText.length > 40) {
      const metaWords = new Set(metaDesc.toLowerCase().match(/\b[a-z]{5,}\b/g) || []);
      const heroWords = new Set(heroText.toLowerCase().match(/\b[a-z]{5,}\b/g) || []);
      if (metaWords.size >= 5 && heroWords.size >= 5) {
        let overlap = 0;
        for (const w of metaWords) {
          if (heroWords.has(w)) overlap += 1;
        }
        if (overlap === 0) {
          signals.push({
            category: 'content',
            severity: 'low',
            indicator: 'Meta description diverges from visible hero copy',
            evidence: `Meta: "${metaDesc.slice(0, 80)}…" vs Hero: "${heroText.slice(0, 80)}…"`,
            explanation: 'Unupdated starter meta descriptions often remain disconnected from edited hero copy.'
          });
          score += 10;
        }
      }
    }

    return { signals, score: Math.min(100, score) };
  }

  function detect(doc, extracted, companyCredibility) {
    const url = extracted?.page_url || doc?.location?.href || '';
    const pageHost = utils.getRegistrableDomain(url);
    const isKnownJobBoard = Boolean(pageHost && KNOWN_JOB_BOARDS.has(pageHost));

    // When on a major job board (e.g. LinkedIn, Internshala), we shouldn't inspect the job board's own DOM as the employer's site!
    // Only check the extracted company_website domain against known builder domains if present.
    if (isKnownJobBoard) {
      const signals = [];
      let techScore = 0;
      const companyHost = utils.extractDomain(extracted?.company_website);
      if (companyHost) {
        for (const builder of AI_BUILDER_DOMAINS) {
          if (builder.pattern.test(companyHost)) {
            signals.push({
              category: 'technical',
              severity: 'moderate',
              indicator: `Linked company website uses ${builder.name}`,
              evidence: companyHost,
              explanation: `The employer website URL points to a ${builder.name} builder domain. Open the company site directly to inspect full page signals.`
            });
            techScore = 35;
            break;
          }
        }
      }

      return {
        status: signals.length > 0 ? 'mixed_signals' : 'inconclusive',
        confidence: signals.length > 0 ? 0.52 : null,
        category_scores: {
          technical: techScore,
          layout: 0,
          content: 0
        },
        signals,
        summary: signals.length > 0
          ? 'The linked company website uses a rapid AI/no-code builder domain; full DOM inspection requires visiting the company website directly.'
          : 'Listing is hosted on a third-party job platform; company website DOM could not be inspected from this tab.',
        limitations_note: 'AI website detection is uncertain and never proves recruitment fraud on its own. Modern frameworks (React, Tailwind CSS) and gradients are excluded from heuristics.'
      };
    }

    const tech = inspectTechnicalClues(doc, url, extracted?.company_website);
    const layout = inspectLayoutClues(doc);
    const content = inspectContentClues(doc, extracted, companyCredibility);

    const allSignals = [...tech.signals, ...layout.signals, ...content.signals];
    const weightedScore = Math.round(tech.score * 0.45 + layout.score * 0.25 + content.score * 0.30);

    // Require multi-category or strong technical evidence before raising status above likely_authentic
    const categoriesTriggered = new Set(allSignals.map((s) => s.category)).size;
    let status = 'likely_authentic';
    let confidence = null;

    if (allSignals.length === 0) {
      status = 'likely_authentic';
      confidence = 0.25;
    } else if (weightedScore >= 45 || (tech.score >= 35 && categoriesTriggered >= 2)) {
      status = 'template_or_ai_assisted';
      confidence = Math.min(0.88, Number((0.45 + weightedScore / 180).toFixed(2)));
    } else if (weightedScore >= 20 || allSignals.length >= 2) {
      status = 'mixed_signals';
      confidence = Math.min(0.68, Number((0.35 + weightedScore / 200).toFixed(2)));
    } else {
      status = 'inconclusive';
      confidence = 0.3;
    }

    return {
      status,
      confidence,
      category_scores: {
        technical: tech.score,
        layout: layout.score,
        content: content.score
      },
      signals: allSignals,
      summary: allSignals.length === 0
        ? 'No strong AI-builder or template placeholder indicators detected on this page.'
        : `Observed ${allSignals.length} website authenticity indicator(s) across ${categoriesTriggered} category/categories. Review signals in context.`,
      limitations_note: 'AI-generated website heuristics are inherently uncertain and cannot establish fraud on their own. Modern stacks (Tailwind CSS, React, gradients) are never flagged as AI indicators.'
    };
  }

  const api = {
    detect,
    AI_BUILDER_DOMAINS
  };

  ns.detectors = ns.detectors || {};
  ns.detectors.websiteAuthenticity = api;

  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : self);
