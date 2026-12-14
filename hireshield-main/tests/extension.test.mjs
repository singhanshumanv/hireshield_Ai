import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const EXT_DIR = path.resolve(__dirname, '../hireshield-extension');

// Load extension modules
const sanitize = require(path.join(EXT_DIR, 'utils/sanitize.js'));
const generic = require(path.join(EXT_DIR, 'extractors/generic.js'));
const linkedin = require(path.join(EXT_DIR, 'extractors/linkedin.js'));
const internshala = require(path.join(EXT_DIR, 'extractors/internshala.js'));
const companyInspector = require(path.join(EXT_DIR, 'extractors/company.js'));
const authenticityDetector = require(path.join(EXT_DIR, 'detectors/website-authenticity.js'));

const { generateMockAnalysis } = await import(path.join(EXT_DIR, 'services/mock-data.js'));
const {
  analyzeRecruitmentPage,
  buildAnalyzeRequestBody,
  normalizeBaseUrl,
  normalizeConfidence,
  normalizeApiResponse
} = await import(path.join(EXT_DIR, 'services/api.js'));
const {
  formatModelLabel,
  formatConfidenceDisplay,
  buildModelNote,
  getRiskPresentation,
  mapAuthenticitySignalBadge,
  formatAuthenticityCategoryChips
} = await import(path.join(EXT_DIR, 'utils/presentation.js'));
const { isUnsupportedUrl } = await import(path.join(EXT_DIR, 'scripts/background.js'));

/**
 * Lightweight deterministic DOM shim for testing CSS selector queries,
 * attributes, childNodes (including HTML comments), and text extraction.
 */
function createNode({
  tag = 'div',
  attrs = {},
  text = '',
  children = [],
  nodeType = 1,
  nodeValue = null
} = {}) {
  const node = {
    nodeType,
    tagName: tag.toUpperCase(),
    nodeValue,
    attrs: { ...attrs },
    className: attrs.class || '',
    id: attrs.id || '',
    childNodes: [],
    nextElementSibling: null,
    parentElement: null,
    get textContent() {
      if (this.nodeType === 8) return '';
      if (this.childNodes.length === 0) return text;
      const childText = this.childNodes.map((c) => c.textContent).join('\n');
      return text ? `${text}\n${childText}` : childText;
    },
    get innerText() {
      return this.textContent;
    },
    getAttribute(name) {
      return Object.prototype.hasOwnProperty.call(this.attrs, name) ? this.attrs[name] : null;
    }
  };

  let prevEl = null;
  for (const child of children) {
    child.parentElement = node;
    node.childNodes.push(child);
    if (child.nodeType === 1) {
      if (prevEl) prevEl.nextElementSibling = child;
      prevEl = child;
    }
  }
  return node;
}

function matchesSimpleSelector(node, selector) {
  if (!node || node.nodeType !== 1) return false;
  const parts = selector.trim().split(/\s+/);

  const matchSingle = (el, sel) => {
    // Handle direct child >
    if (sel === '>') return false;

    let rem = sel;
    // Tag prefix
    const tagMatch = rem.match(/^([a-zA-Z0-9]+)/);
    if (tagMatch && !sel.startsWith('.') && !sel.startsWith('#') && !sel.startsWith('[')) {
      if (el.tagName.toLowerCase() !== tagMatch[1].toLowerCase()) return false;
      rem = rem.slice(tagMatch[1].length);
    }

    // ID
    const idMatches = [...rem.matchAll(/#([a-zA-Z0-9_-]+)/g)];
    for (const m of idMatches) {
      if (el.id !== m[1]) return false;
    }

    // Classes
    const clsMatches = [...rem.matchAll(/\.([a-zA-Z0-9_-]+)/g)];
    const elClasses = String(el.className || '').split(/\s+/).filter(Boolean);
    for (const m of clsMatches) {
      if (!elClasses.includes(m[1])) return false;
    }

    // Attribute selectors
    const attrMatches = [...rem.matchAll(/\[([^\]=^$*]+)(?:([*^$]?=)"([^"]*)")?\]/g)];
    for (const m of attrMatches) {
      const attrName = m[1];
      const op = m[2];
      const expected = m[3];
      const actual = el.getAttribute(attrName);
      if (actual === null || actual === undefined) return false;
      if (op === '=' && actual !== expected) return false;
      if (op === '*=' && !actual.includes(expected)) return false;
      if (op === '^=' && !actual.startsWith(expected)) return false;
      if (op === '$=' && !actual.endsWith(expected)) return false;
    }

    // :not([type="submit"]) minimal support
    if (rem.includes(':not([type="submit"])')) {
      if (el.getAttribute('type') === 'submit') return false;
    }

    return true;
  };

  if (parts.length === 1) {
    return matchSingle(node, parts[0]);
  }

  // Handle simple `A + B`, `A > B`, or `A B`
  if (parts.length === 3 && parts[1] === '>') {
    return matchSingle(node, parts[2]) && node.parentElement && matchSingle(node.parentElement, parts[0]);
  }
  if (parts.length === 3 && parts[1] === '+') {
    if (!matchSingle(node, parts[2]) || !node.parentElement) return false;
    const siblings = node.parentElement.childNodes.filter((c) => c.nodeType === 1);
    const idx = siblings.indexOf(node);
    return idx > 0 && matchSingle(siblings[idx - 1], parts[0]);
  }
  if (parts.length === 2) {
    if (!matchSingle(node, parts[1])) return false;
    let p = node.parentElement;
    while (p) {
      if (matchSingle(p, parts[0])) return true;
      p = p.parentElement;
    }
    return false;
  }
  return false;
}

function createDocument({ url = 'https://example.com', title = '', headChildren = [], bodyChildren = [] }) {
  const head = createNode({ tag: 'head', children: headChildren });
  const body = createNode({ tag: 'body', children: bodyChildren });
  const documentElement = createNode({ tag: 'html', children: [head, body] });

  const collectAll = (rootNode) => {
    const out = [];
    for (const child of rootNode.childNodes) {
      if (child.nodeType === 1) {
        out.push(child);
        out.push(...collectAll(child));
      }
    }
    return out;
  };

  const doc = {
    location: { href: url },
    title,
    head,
    body,
    documentElement,
    querySelectorAll(selectorList) {
      const selectors = selectorList.split(',').map((s) => s.trim()).filter(Boolean);
      const all = collectAll(documentElement);
      const matched = [];
      for (const el of all) {
        if (selectors.some((sel) => matchesSimpleSelector(el, sel))) {
          matched.push(el);
        }
      }
      return matched;
    },
    querySelector(selectorList) {
      return this.querySelectorAll(selectorList)[0] || null;
    }
  };

  // Patch querySelector / querySelectorAll onto every element node too
  for (const el of collectAll(documentElement)) {
    el.querySelectorAll = (selectorList) => {
      const selectors = selectorList.split(',').map((s) => s.trim()).filter(Boolean);
      return collectAll(el).filter((child) => selectors.some((sel) => matchesSimpleSelector(child, sel)));
    };
    el.querySelector = (selectorList) => el.querySelectorAll(selectorList)[0] || null;
  }

  return doc;
}

test('Manifest V3 structure and referenced files are valid', () => {
  const manifestPath = path.join(EXT_DIR, 'manifest.json');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));

  assert.equal(manifest.manifest_version, 3);
  assert.equal(manifest.name, 'HireShield AI');
  assert.ok(manifest.permissions.includes('activeTab'));
  assert.ok(manifest.permissions.includes('scripting'));
  assert.ok(manifest.permissions.includes('storage'));
  assert.ok(!manifest.permissions.includes('history'));
  assert.ok(!manifest.permissions.includes('<all_urls>'));

  // Verify referenced files exist
  assert.ok(fs.existsSync(path.join(EXT_DIR, manifest.action.default_popup)));
  assert.ok(fs.existsSync(path.join(EXT_DIR, manifest.background.service_worker)));
  for (const iconPath of Object.values(manifest.icons)) {
    assert.ok(fs.existsSync(path.join(EXT_DIR, iconPath)), `Missing icon: ${iconPath}`);
  }
});

test('Sanitize utilities block dangerous URLs and clean untrusted text', () => {
  assert.equal(sanitize.sanitizeUrl('javascript:alert(1)', 'https://example.com'), null);
  assert.equal(sanitize.sanitizeUrl('data:text/html,<script>alert(1)</script>', 'https://example.com'), null);
  assert.equal(sanitize.sanitizeUrl('#', 'https://example.com'), null);
  assert.equal(sanitize.sanitizeUrl('/apply', 'https://example.com/jobs/1'), 'https://example.com/apply');

  const dirty = 'Hello\u0000   World\nHello World\nApply Now\nRole Details';
  assert.equal(sanitize.sanitizeMultilineText(dirty), 'Hello World\nRole Details');
  assert.equal(sanitize.isFreeEmailProvider('hr@gmail.com'), true);
  assert.equal(sanitize.isFreeEmailProvider('careers@acme-systems.com'), false);
});

test('Generic extractor parses JSON-LD JobPosting and removes duplicates', () => {
  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'JobPosting',
    title: 'Backend Software Engineer',
    hiringOrganization: {
      '@type': 'Organization',
      name: 'Northstar Analytics',
      sameAs: 'https://northstaranalytics.com'
    },
    description: '<p>Build reliable APIs.</p><p>Responsibilities</p><p>Design Python services</p><p>Requirements</p><p>2+ years Python experience</p>',
    baseSalary: {
      currency: 'INR',
      value: { minValue: 800000, maxValue: 1200000, unitText: 'YEAR' }
    },
    employmentType: 'FULL_TIME',
    url: 'https://northstaranalytics.com/careers/apply'
  };

  const doc = createDocument({
    url: 'https://jobs.exampleboard.com/posting/123',
    title: 'Backend Software Engineer - ExampleBoard',
    headChildren: [
      createNode({
        tag: 'script',
        attrs: { type: 'application/ld+json' },
        text: JSON.stringify(jsonLd)
      })
    ],
    bodyChildren: [
      createNode({ tag: 'h1', text: 'Backend Software Engineer' }),
      createNode({
        tag: 'main',
        children: [
          createNode({ tag: 'p', text: 'Contact: talent@northstaranalytics.com' })
        ]
      })
    ]
  });

  const extracted = generic.extract(doc, doc.location.href);
  assert.equal(extracted.job_title, 'Backend Software Engineer');
  assert.equal(extracted.company, 'Northstar Analytics');
  assert.equal(extracted.company_website, 'https://northstaranalytics.com/');
  assert.equal(extracted.application_url, 'https://northstaranalytics.com/careers/apply');
  assert.match(extracted.salary, /INR 800000 - 1200000\/year/);
  assert.match(extracted.requirements, /2\+ years Python experience/);
  assert.match(extracted.responsibilities, /Design Python services/);
  assert.deepEqual(extracted.recruiter_contact.emails, ['talent@northstaranalytics.com']);
});

test('LinkedIn and Internshala adapters extract platform-specific selectors', () => {
  const liDoc = createDocument({
    url: 'https://www.linkedin.com/jobs/view/998877',
    bodyChildren: [
      createNode({ tag: 'h1', attrs: { class: 'top-card-layout__title' }, text: 'Security Analyst Intern' }),
      createNode({ tag: 'a', attrs: { class: 'topcard__org-name-link', href: '/company/veritas' }, text: 'Veritas Cloud' }),
      createNode({
        tag: 'div',
        attrs: { class: 'show-more-less-html__markup' },
        text: 'Analyze alerts.\nRequirements\nNetworking fundamentals.\nSalary ₹25,000/month'
      })
    ]
  });
  assert.equal(linkedin.matches(liDoc.location.href), true);
  const liData = linkedin.extract(liDoc, liDoc.location.href);
  assert.equal(liData.adapter, 'linkedin');
  assert.equal(liData.job_title, 'Security Analyst Intern');
  assert.equal(liData.company, 'Veritas Cloud');
  assert.match(liData.salary, /₹25,000\/month/);

  const inDoc = createDocument({
    url: 'https://internshala.com/internship/detail/web-dev-internship',
    bodyChildren: [
      createNode({ tag: 'div', attrs: { class: 'profile_on_detail_page' }, text: 'Frontend Intern' }),
      createNode({ tag: 'div', attrs: { class: 'company_name' }, text: 'Olive Systems' }),
      createNode({ tag: 'span', attrs: { class: 'stipend' }, text: '₹15,000 /month' }),
      createNode({
        tag: 'div',
        attrs: { class: 'website_link' },
        children: [createNode({ tag: 'a', attrs: { href: 'https://olivesystems.in' }, text: 'Website' })]
      }),
      createNode({
        tag: 'div',
        attrs: { class: 'internship_details' },
        children: [
          createNode({ tag: 'div', attrs: { class: 'section_heading' }, text: 'About the work' }),
          createNode({ tag: 'div', attrs: { class: 'text-container' }, text: 'Build accessible HTML/CSS views.' })
        ]
      })
    ]
  });
  assert.equal(internshala.matches(inDoc.location.href), true);
  const inData = internshala.extract(inDoc, inDoc.location.href);
  assert.equal(inData.adapter, 'internshala');
  assert.equal(inData.job_title, 'Frontend Intern');
  assert.equal(inData.company, 'Olive Systems');
  assert.equal(inData.company_website, 'https://olivesystems.in/');
  assert.equal(inData.salary, '₹15,000 /month');
});

test('Company credibility inspector flags free emails, shorteners, and placeholders without overclaiming', () => {
  const doc = createDocument({
    url: 'https://rapidhire-portal.example/careers',
    title: 'RapidHire Solutions',
    bodyChildren: [
      createNode({
        tag: 'main',
        text: 'Welcome to Your Company Name. Lorem ipsum dolor sit amet. Coming soon.'
      }),
      createNode({
        tag: 'nav',
        children: [
          createNode({ tag: 'a', attrs: { href: '#' }, text: 'About' }),
          createNode({ tag: 'a', attrs: { href: '#' }, text: 'Team' }),
          createNode({ tag: 'a', attrs: { href: '#' }, text: 'Careers' })
        ]
      })
    ]
  });

  const extracted = {
    page_url: 'https://rapidhire-portal.example/careers',
    page_type: 'company_career_page',
    company: 'RapidHire Solutions',
    company_website: 'https://rapidhire-portal.example',
    application_url: 'https://bit.ly/apply-rapid',
    recruiter_contact: {
      emails: ['rapidhire.jobs@gmail.com'],
      phones: [],
      messaging_channels: []
    }
  };

  const cred = companyInspector.inspect(doc, extracted);
  assert.equal(cred.status, 'suspicious_signals');
  const ids = cred.signals.map((s) => s.id);
  assert.ok(ids.includes('free_email_provider'));
  assert.ok(ids.includes('placeholder_content'));
  assert.ok(ids.includes('shortened_apply_url'));
  assert.ok(ids.includes('dead_navigation_links'));
  assert.match(cred.disclaimer, /do not verify legal/i);
});

test('Website authenticity detector flags AI builder clues and does NOT flag Tailwind/React/gradients alone', () => {
  // 1. Site with AI builder domain + dummy links + placeholder testimonial
  const aiDoc = createDocument({
    url: 'https://apex-talent.lovable.app/',
    title: 'Vite + React',
    headChildren: [
      createNode({ tag: 'meta', attrs: { name: 'generator', content: 'Lovable' } }),
      createNode({ nodeType: 8, nodeValue: 'generated by lovable' })
    ],
    bodyChildren: [
      createNode({ tag: 'a', attrs: { href: '#' }, text: 'Home' }),
      createNode({ tag: 'a', attrs: { href: '#' }, text: 'About' }),
      createNode({ tag: 'a', attrs: { href: '#' }, text: 'Services' }),
      createNode({ tag: 'a', attrs: { href: '#' }, text: 'Contact' }),
      createNode({
        tag: 'main',
        text: 'Empowering businesses with cutting-edge solutions and seamless synergy for a next-generation platform. John Doe, TechCorp.'
      })
    ]
  });

  const aiResult = authenticityDetector.detect(aiDoc, {
    page_url: 'https://apex-talent.lovable.app/',
    company_website: 'https://apex-talent.lovable.app/',
    description: ''
  }, { signals: [] });

  assert.equal(aiResult.status, 'template_or_ai_assisted');
  assert.ok(aiResult.confidence > 0.5);
  assert.ok(aiResult.signals.some((s) => s.category === 'technical'));
  assert.ok(aiResult.signals.some((s) => s.category === 'content'));

  // 2. Modern legitimate React + Tailwind site with purple gradient classes must NOT be flagged as AI-generated
  const modernLegitDoc = createDocument({
    url: 'https://acme-engineering.com/careers',
    title: 'Careers at Acme Engineering',
    headChildren: [
      createNode({ tag: 'meta', attrs: { name: 'description', content: 'Engineering roles at Acme Engineering in Bengaluru.' } })
    ],
    bodyChildren: [
      createNode({
        tag: 'div',
        attrs: { id: '__next', class: 'bg-gradient-to-r from-purple-500 backdrop-blur-md' },
        children: [
          createNode({ tag: 'h1', text: 'Join Acme Engineering' }),
          createNode({ tag: 'p', text: 'Engineering roles at Acme Engineering in Bengaluru building distributed storage.' }),
          createNode({ tag: 'a', attrs: { href: '/about' }, text: 'About' }),
          createNode({ tag: 'a', attrs: { href: '/contact' }, text: 'Contact' }),
          createNode({ tag: 'a', attrs: { href: '/privacy' }, text: 'Privacy' })
        ]
      })
    ]
  });

  const legitAuth = authenticityDetector.detect(modernLegitDoc, {
    page_url: 'https://acme-engineering.com/careers',
    company_website: 'https://acme-engineering.com',
    description: 'Build distributed storage systems with Go and PostgreSQL.'
  }, { signals: [] });

  assert.equal(legitAuth.status, 'likely_authentic');
  assert.equal(legitAuth.signals.length, 0);
});

test('Mock risk engine detects fraud indicators while respecting negation', () => {
  // Fraudulent-looking payload
  const highRisk = generateMockAnalysis({
    page_type: 'job_posting',
    job_title: 'Data Entry Executive',
    company: 'QuickCash Global',
    description: '100% job guarantee with no interview required! Pay a refundable security deposit of ₹2,500 and registration fee via UPI. Send Aadhaar card and bank account details on Telegram.',
    recruiter_contact: {
      emails: [],
      phones: [],
      messaging_channels: ['Telegram link: https://t.me/quickcashjobs']
    },
    client_signals: {
      company_credibility: { status: 'suspicious_signals', signals: [] },
      website_authenticity: { status: 'inconclusive', signals: [], confidence: null }
    }
  });

  assert.ok(highRisk.risk_score >= 75);
  assert.equal(highRisk.risk_level, 'critical');
  assert.equal(highRisk.model_prediction.label, 'suspicious');
  assert.ok(highRisk.findings.some((f) => f.category === 'financial'));
  assert.ok(highRisk.findings.some((f) => f.category === 'privacy'));
  assert.ok(highRisk.findings.some((f) => f.category === 'communication'));

  // Legitimate payload with explicit negation ("no registration fee", "no security deposit")
  const legitSafe = generateMockAnalysis({
    page_type: 'job_posting',
    job_title: 'Software Engineer',
    company: 'Veritas Cloud',
    description: 'Build backend microservices in Python and PostgreSQL. We never charge any registration fee or security deposit during hiring.',
    responsibilities: 'Design and test REST APIs.',
    requirements: '2+ years Python experience.',
    recruiter_contact: {
      emails: ['careers@veritascloud.com'],
      phones: [],
      messaging_channels: []
    },
    client_signals: {
      company_credibility: {
        status: 'consistent_signals',
        signals: [{ id: 'business_email_present', severity: 'positive', evidence: 'careers@veritascloud.com', explanation: 'Business domain email.' }]
      },
      website_authenticity: { status: 'likely_authentic', signals: [], confidence: 0.25 }
    }
  });

  assert.equal(legitSafe.risk_level, 'low');
  assert.equal(legitSafe.findings.length, 0);

  // Contrastive clause after negation ("No interview required, but registration fee is mandatory") must still flag
  const contrastive = generateMockAnalysis({
    page_type: 'job_posting',
    job_title: 'Associate',
    company: 'Test Corp',
    description: 'No interview required, but registration fee is mandatory before joining.',
    recruiter_contact: { emails: [], phones: [], messaging_channels: [] }
  });
  assert.ok(contrastive.findings.some((f) => f.category === 'financial'));
});

test('Content script orchestrator inspects page end-to-end without eval or innerHTML', () => {
  const prevDoc = globalThis.document;
  const prevLoc = globalThis.location;

  try {
    globalThis.document = createDocument({
      url: 'https://www.linkedin.com/jobs/view/555111',
      title: 'Cloud Security Intern | ExampleSec',
      bodyChildren: [
        createNode({ tag: 'h1', attrs: { class: 'top-card-layout__title' }, text: 'Cloud Security Intern' }),
        createNode({ tag: 'a', attrs: { class: 'topcard__org-name-link', href: '/company/examplesec' }, text: 'ExampleSec' }),
        createNode({
          tag: 'div',
          attrs: { class: 'show-more-less-html__markup' },
          text: 'Assist SOC monitoring. No training fee or deposit is charged. Apply via careers@examplesec.com'
        })
      ]
    });
    globalThis.location = { href: 'https://www.linkedin.com/jobs/view/555111' };

    require(path.join(EXT_DIR, 'scripts/content.js'));
    const inspected = globalThis.HireShield.inspectCurrentPage();

    assert.equal(inspected.adapter, 'linkedin');
    assert.equal(inspected.job_title, 'Cloud Security Intern');
    assert.equal(inspected.company, 'ExampleSec');
    assert.deepEqual(inspected.recruiter_contact.emails, ['careers@examplesec.com']);
    assert.ok(inspected.client_signals.company_credibility);
    assert.ok(inspected.client_signals.website_authenticity);
  } finally {
    globalThis.document = prevDoc;
    globalThis.location = prevLoc;
  }
});

test('API client supports Mock Mode, FastAPI backend contract, and error handling', async () => {
  assert.equal(normalizeBaseUrl('http://localhost:8000/'), 'http://localhost:8000');
  assert.equal(normalizeBaseUrl('ftp://invalid.example'), null);

  const samplePayload = {
    job_title: 'Software Engineer Intern',
    company: 'Example Technologies',
    description: 'Build UI modules.',
    requirements: 'JavaScript ES6+',
    salary: '₹30,000/month',
    application_url: 'https://example.com/apply',
    company_website: 'https://example.com',
    client_signals: {
      company_credibility: { status: 'unverified', signals: [] },
      website_authenticity: { status: 'inconclusive', signals: [], confidence: null }
    }
  };

  const reqBody = buildAnalyzeRequestBody(samplePayload);
  assert.equal(reqBody.job_title, 'Software Engineer Intern');
  assert.equal(reqBody.company_website, 'https://example.com');

  // Mock Mode execution
  const mockOut = await analyzeRecruitmentPage(samplePayload, { analysisMode: 'mock' });
  assert.equal(mockOut.source_mode, 'mock');
  assert.ok(typeof mockOut.risk_score === 'number');

  // FastAPI Mode with stubbed fetch
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, opts) => {
    assert.equal(url, 'http://localhost:8000/api/v1/analyze');
    assert.equal(opts.method, 'POST');
    return {
      ok: true,
      json: async () => ({
        risk_score: 78,
        risk_level: 'high',
        model_prediction: { label: 'suspicious', confidence: 0.91 },
        findings: [{ category: 'financial', severity: 'high', evidence: 'Registration fee required', explanation: 'Avoid upfront payments.' }],
        company_credibility: { status: 'unverified', signals: [] },
        website_authenticity: { status: 'inconclusive', signals: [], confidence: null },
        recommendations: ['Verify recruiter via official website.']
      })
    };
  };

  try {
    const apiOut = await analyzeRecruitmentPage(samplePayload, {
      analysisMode: 'api',
      apiBaseUrl: 'http://localhost:8000'
    });
    assert.equal(apiOut.source_mode, 'api');
    assert.equal(apiOut.risk_score, 78);
    assert.equal(apiOut.risk_level, 'high');
    assert.equal(apiOut.model_prediction.confidence, 0.91);
  } finally {
    globalThis.fetch = originalFetch;
  }

  // Unsupported URL check from background worker
  assert.equal(isUnsupportedUrl('chrome://extensions').unsupported, true);
  assert.equal(isUnsupportedUrl('https://chromewebstore.google.com/webstore/detail/abc').unsupported, true);
  assert.equal(isUnsupportedUrl('https://www.linkedin.com/jobs/view/123').unsupported, false);
});

test('F1: Offline mock mode omits synthetic confidence, preserves uncertainty disclaimer on negated fees, and normalizes API confidence', () => {
  // 1. Negated registration-fee language must keep confidence null and retain heuristic disclaimer
  const negated = generateMockAnalysis({
    page_type: 'job_posting',
    job_title: 'Junior QA Engineer',
    company: 'Veritas Cloud',
    description: 'We do not charge any registration fee or security deposit during hiring.',
    responsibilities: 'Write integration tests.',
    recruiter_contact: { emails: ['jobs@veritascloud.com'], phones: [], messaging_channels: [] },
    client_signals: {
      company_credibility: { status: 'consistent_signals', signals: [] },
      website_authenticity: { status: 'likely_authentic', signals: [], confidence: 0.25 }
    }
  });

  assert.equal(negated.model_prediction.confidence, null);
  assert.match(negated.model_prediction.note, /no fees or deposits/i);
  assert.match(negated.model_prediction.note, /not an ML prediction or definitive proof of fraud/i);

  const mockDisplay = formatConfidenceDisplay(negated.model_prediction.confidence, 'mock');
  assert.equal(mockDisplay.hasPercentage, false);
  assert.equal(mockDisplay.popupText, 'Offline heuristic rules');

  // 2. API confidence normalization for 0, 0.69, 1, 85, and invalid values
  assert.equal(normalizeConfidence(0), 0);
  assert.equal(normalizeConfidence(0.69), 0.69);
  assert.equal(normalizeConfidence(1), 1);
  assert.equal(normalizeConfidence(85), 0.85);
  for (const invalid of [-0.2, -5, 105, Number.NaN, Infinity, -Infinity, '85', null, undefined, true]) {
    assert.equal(normalizeConfidence(invalid), null);
  }

  const zeroApi = normalizeApiResponse({ risk_score: 15, model_prediction: { label: 'low_risk_signals', confidence: 0 } }, {}, 'api');
  assert.equal(zeroApi.model_prediction.confidence, 0);
  assert.equal(formatConfidenceDisplay(zeroApi.model_prediction.confidence, 'api').detailText, '0%');

  const pctApi = normalizeApiResponse({ risk_score: 70, model_prediction: { label: 'suspicious', confidence: 85 } }, {}, 'api');
  assert.equal(pctApi.model_prediction.confidence, 0.85);
  assert.equal(formatConfidenceDisplay(pctApi.model_prediction.confidence, 'api').popupText, '85% model confidence');

  const invalidApi = normalizeApiResponse({ risk_score: 70, model_prediction: { label: 'suspicious', confidence: 150 } }, {}, 'api');
  assert.equal(invalidApi.model_prediction.confidence, null);
  assert.equal(formatConfidenceDisplay(invalidApi.model_prediction.confidence, 'api').detailText, 'Not provided');

  // 3. Human-readable prediction label mapping & uncertainty fallback
  assert.equal(formatModelLabel('suspicious'), 'Suspicious recruitment patterns detected');
  assert.equal(formatModelLabel('review_recommended'), 'Mixed or unverified signals — review recommended');
  assert.match(buildModelNote('No fee charged.', 'api'), /not definitive proof of fraud/i);
});

test('F2: Website builder clues remain independent of recruitment fraud risk and never render HIGH fraud alerts', () => {
  const builderDoc = createDocument({
    url: 'https://talent-demo.lovable.app/',
    title: 'Vite + React',
    headChildren: [
      createNode({ tag: 'meta', attrs: { name: 'generator', content: 'Lovable' } })
    ],
    bodyChildren: [
      createNode({
        tag: 'nav',
        children: [
          createNode({ tag: 'a', attrs: { href: '/contact' }, text: 'Contact' }),
          createNode({ tag: 'a', attrs: { href: '/privacy' }, text: 'Privacy Policy' })
        ]
      }),
      createNode({
        tag: 'main',
        text: 'Empowering businesses with cutting-edge solutions and seamless synergy for a next-generation platform. John Doe, TechCorp.'
      })
    ]
  });

  const extracted = {
    page_url: 'https://talent-demo.lovable.app/',
    page_type: 'job_posting',
    job_title: 'Software Engineer',
    company: 'Lovable Demo',
    company_website: 'https://talent-demo.lovable.app/',
    description: 'Build web APIs, write automated integration tests, review pull requests, and collaborate with product engineering teams on backend services and reliable deployments.',
    responsibilities: 'Develop and maintain REST APIs and automated test suites.',
    recruiter_contact: { emails: ['jobs@talent-demo.lovable.app'], phones: [], messaging_channels: [] }
  };

  const cred = companyInspector.inspect(builderDoc, extracted);
  const auth = authenticityDetector.detect(builderDoc, extracted, cred);
  assert.equal(auth.status, 'template_or_ai_assisted');
  assert.ok(auth.signals.some((s) => s.severity === 'high'));

  // Website builder clues must NOT inflate recruitment fraud findings or risk score
  const analysis = generateMockAnalysis({
    ...extracted,
    client_signals: { company_credibility: cred, website_authenticity: auth }
  });
  assert.equal(analysis.findings.length, 0);
  assert.equal(analysis.risk_level, 'low');

  // UI badge mapping must never emit badge-danger / HIGH for Section 5 clues
  for (const sev of ['high', 'moderate', 'low', 'positive']) {
    const mapped = mapAuthenticitySignalBadge(sev);
    assert.notEqual(mapped.cls, 'badge-danger');
    assert.notEqual(mapped.cls, 'badge-critical');
    assert.equal(/\bHIGH\b/i.test(mapped.text), false);
  }
  assert.equal(mapAuthenticitySignalBadge('high').cls, 'badge-warning');
  assert.equal(mapAuthenticitySignalBadge('high').text, 'STRONG CLUE');

  // Category scores on inconclusive job-board scans must not print misleading "technical: 0/100"
  const jobBoardChips = formatAuthenticityCategoryChips({
    status: 'inconclusive',
    category_scores: { technical: 0, layout: 0, content: 0 }
  });
  assert.equal(jobBoardChips.some((c) => /0\/100/.test(c.label)), false);

  const builderChips = formatAuthenticityCategoryChips(auth);
  assert.ok(builderChips.every((c) => /clue index:/i.test(c.label)));

  // Disclaimer must appear immediately below Website Authenticity heading and summary element must exist in results.html
  const resultsHtml = fs.readFileSync(path.join(EXT_DIR, 'results/results.html'), 'utf8');
  const authHeadingIdx = resultsHtml.indexOf('id="authenticityHeading"');
  const discIdx = resultsHtml.indexOf('id="authenticityDisclaimer"');
  const sumIdx = resultsHtml.indexOf('id="authenticitySummary"');
  const sigIdx = resultsHtml.indexOf('id="authenticitySignalsContainer"');
  assert.ok(authHeadingIdx > 0 && discIdx > authHeadingIdx && sumIdx > discIdx && sigIdx > sumIdx);
});

test('F3: Anonymous listings and Google Forms application links suppress green LOW RISK reassurance without equating missing data to fraud', () => {
  const anonDoc = createDocument({
    url: 'https://careers-portal.example/apply',
    bodyChildren: [
      createNode({ tag: 'main', text: 'Work from home data associate. Apply via Google Form.' })
    ]
  });

  const extracted = {
    page_url: 'https://careers-portal.example/apply',
    page_type: 'job_posting',
    job_title: 'Data Associate',
    company: '', // anonymous listing
    application_url: 'https://forms.gle/abc123example',
    company_website: null,
    description: 'Assist daily spreadsheet updates, maintain internal inventory records, and coordinate weekly status summaries across operations teams using documented guidelines.',
    responsibilities: 'Maintain operational spreadsheets and weekly status reports.',
    recruiter_contact: { emails: [], phones: [], messaging_channels: [] }
  };

  const cred = companyInspector.inspect(anonDoc, extracted);
  assert.equal(cred.status, 'suspicious_signals');
  assert.ok(cred.signals.some((s) => s.id === 'missing_company_name'));
  assert.ok(cred.signals.some((s) => s.id === 'generic_form_apply'));

  const analysis = generateMockAnalysis({
    ...extracted,
    client_signals: {
      company_credibility: cred,
      website_authenticity: { status: 'inconclusive', signals: [], confidence: null }
    }
  });

  // Missing info alone must not fabricate high fraud score, but model label must recommend review
  assert.equal(analysis.findings.length, 0);
  assert.equal(analysis.risk_level, 'low');
  assert.equal(analysis.model_prediction.label, 'review_recommended');
  assert.ok(analysis.recommendations.some((r) => /third-party application forms/i.test(r)));

  // UI presentation must suppress green LOW RISK reassurance and surface caution framing
  const presentation = getRiskPresentation(analysis);
  assert.equal(presentation.dialLevel, 'caution');
  assert.equal(presentation.badgeClass, 'badge badge-warning');
  assert.equal(presentation.badgeLabel, 'Low Text Risk · Verify');
  assert.equal(presentation.emptyFindingsTone, 'caution');
  assert.match(presentation.emptyFindingsMessage, /employer identity or application-channel credibility/i);

  // Even with 1 low-severity/role-clarity finding under risk_level='low', credibility caution must still suppress green badge
  const oneFindingPresentation = getRiskPresentation({
    ...analysis,
    findings: [{ category: 'role_clarity', severity: 'moderate', evidence: 'Brief description' }]
  });
  assert.equal(oneFindingPresentation.dialLevel, 'caution');
  assert.equal(oneFindingPresentation.badgeClass, 'badge badge-warning');

  const resultsJs = fs.readFileSync(path.join(EXT_DIR, 'results/results.js'), 'utf8');
  assert.match(resultsJs, /getRiskPresentation\(report\)/);
});

test('F4 & F5: Design tokens satisfy WCAG 2.1 AA contrast, keyboard/ARIA contracts, and reduced-motion rules', () => {
  const tokensCss = fs.readFileSync(path.join(EXT_DIR, 'styles/tokens.css'), 'utf8');
  const popupHtml = fs.readFileSync(path.join(EXT_DIR, 'popup/popup.html'), 'utf8');
  const popupCss = fs.readFileSync(path.join(EXT_DIR, 'popup/popup.css'), 'utf8');
  const popupJs = fs.readFileSync(path.join(EXT_DIR, 'popup/popup.js'), 'utf8');
  const resultsCss = fs.readFileSync(path.join(EXT_DIR, 'results/results.css'), 'utf8');

  const resultsHtml = fs.readFileSync(path.join(EXT_DIR, 'results/results.html'), 'utf8');

  const getToken = (name) => {
    const match = tokensCss.match(new RegExp(`${name}:\\s*([^;]+);`));
    assert.ok(match, `Missing token ${name}`);
    return match[1].trim();
  };

  const parseColor = (raw) => {
    if (raw.startsWith('#')) {
      return {
        r: parseInt(raw.slice(1, 3), 16),
        g: parseInt(raw.slice(3, 5), 16),
        b: parseInt(raw.slice(5, 7), 16),
        a: 1
      };
    }
    const m = raw.match(/rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)/i);
    assert.ok(m, `Unsupported color format: ${raw}`);
    return { r: Number(m[1]), g: Number(m[2]), b: Number(m[3]), a: m[4] === undefined ? 1 : Number(m[4]) };
  };

  const compositeOver = (fgRaw, bgRgb) => {
    const fg = parseColor(fgRaw);
    return {
      r: Math.round(fg.r * fg.a + bgRgb.r * (1 - fg.a)),
      g: Math.round(fg.g * fg.a + bgRgb.g * (1 - fg.a)),
      b: Math.round(fg.b * fg.a + bgRgb.b * (1 - fg.a))
    };
  };

  const luminance = (rgb) => {
    const lin = [rgb.r, rgb.g, rgb.b].map((v) => {
      const c = v / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
  };
  const contrast = (fgRaw, bgRaw, backdrop = { r: 32, g: 26, b: 40 }) => {
    // Account for the 10% warm-charcoal veil (--backdrop-veil) over the raw artwork
    const scrimmedBackdrop = compositeOver('rgba(41, 44, 37, 0.10)', backdrop);
    const bgComp = compositeOver(bgRaw, scrimmedBackdrop);
    const fgComp = compositeOver(fgRaw, bgComp);
    const l1 = luminance(fgComp);
    const l2 = luminance(bgComp);
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  };

  const backdrops = [
    { r: 32, g: 26, b: 40 },   // darkest plum pixel (#201A28) in bg-liquid-glass.jpg
    { r: 213, g: 250, b: 70 }  // brightest chartreuse pixel (#D5FA46) in bg-liquid-glass.jpg
  ];

  const bg = getToken('--color-bg');
  const surface = getToken('--color-surface');
  const secondary = getToken('--color-surface-secondary');
  const textPrimary = getToken('--color-text-primary');
  const textSec = getToken('--color-text-secondary');
  const textMuted = getToken('--color-text-muted');
  const linkInk = getToken('--color-link');
  const criticalInk = getToken('--color-critical');
  const successInk = getToken('--color-success-ink');
  const successBg = getToken('--color-success-bg');
  const warningInk = getToken('--color-warning-ink');
  const warningBg = getToken('--color-warning-bg');
  const dangerInk = getToken('--color-danger-ink');
  const dangerBg = getToken('--color-danger-bg');
  const borderInput = getToken('--color-border-input');
  const surfaceInput = getToken('--color-surface-input');

  for (const bd of backdrops) {
    assert.ok(contrast(textPrimary, surface, bd) >= 6.0, 'Primary text on glass card >= 6.0:1');
    assert.ok(contrast(linkInk, surface, bd) >= 4.5, 'Link/target-type ink directly on glass >= 4.5:1');
    assert.ok(contrast(criticalInk, surface, bd) >= 4.5, 'Critical error heading directly on glass >= 4.5:1');
    assert.ok(contrast(textSec, secondary, bd) >= 4.5, 'Secondary text on secondary glass >= 4.5:1');
    assert.ok(contrast(textSec, bg, bd) >= 4.5, 'Secondary text on bg glass >= 4.5:1');
    assert.ok(contrast(textMuted, surface, bd) >= 4.5, 'Muted text on glass surface >= 4.5:1');
    assert.ok(contrast(textMuted, bg, bd) >= 4.5, 'Muted text on bg glass >= 4.5:1');
    assert.ok(contrast(successInk, successBg, bd) >= 4.5, 'Success ink on success glass >= 4.5:1');
    assert.ok(contrast(warningInk, warningBg, bd) >= 4.5, 'Warning ink on warning glass >= 4.5:1');
    assert.ok(contrast(dangerInk, dangerBg, bd) >= 4.5, 'Danger ink on danger glass >= 4.5:1');
    assert.ok(contrast(borderInput, surfaceInput, bd) >= 3.0, 'Input border non-text contrast >= 3.0:1');
    assert.ok(contrast(getToken('--color-warning'), secondary, bd) >= 3.0, 'Moderate meter fill contrast >= 3.0:1');
  }

  // Chrome popup must explicitly declare >= 400px width on html & body so Chrome does not shrink to ~220px
  assert.match(popupCss, /html\s*\{[^}]*width:\s*420px/);
  assert.match(popupCss, /body\s*\{[^}]*width:\s*420px/);

  // Liquid Glass background asset, shared glass primitives & backdrop-filter fallback checks
  assert.ok(fs.existsSync(path.join(EXT_DIR, 'assets/bg-liquid-glass.jpg')), 'Uploaded Liquid Glass background asset exists');
  assert.match(popupCss, /bg-liquid-glass\.jpg/);
  assert.match(resultsCss, /bg-liquid-glass\.jpg/);
  assert.match(tokensCss, /@supports not/);
  assert.match(tokensCss, /\.glass-sheet[\s\S]*?backdrop-filter:\s*var\(--glass-blur\)/);
  assert.match(popupHtml, /class="glass-sheet/);
  assert.match(resultsHtml, /class="glass-sheet/);

  // Keyboard, ARIA, and reduced-motion contracts
  assert.match(tokensCss, /:focus-visible/);
  assert.match(tokensCss, /@media\s*\(prefers-reduced-motion:\s*reduce\)/);
  assert.match(popupCss, /@media\s*\(prefers-reduced-motion:\s*reduce\)/);
  assert.match(resultsCss, /@media\s*\(prefers-reduced-motion:\s*reduce\)/);
  assert.match(popupHtml, /role="radio"[^>]*aria-checked/);
  assert.match(popupHtml, /aria-controls="settingsPanel"/);
  assert.doesNotMatch(popupHtml, /role="progressbar"[^>]*aria-valuenow=/);
  assert.match(popupJs, /event\.key\s*===\s*'Escape'/);
  assert.match(popupJs, /ArrowRight/);

  // F8 contracts: permission check in testBackendBtn, draft reset on close, badge clear in background.js
  const backgroundJs = fs.readFileSync(path.join(EXT_DIR, 'scripts/background.js'), 'utf8');
  assert.match(popupJs, /closeSettings[\s\S]*?draftMode\s*=\s*currentConfig\.analysisMode/);
  assert.match(popupJs, /testBackendBtn[\s\S]*?requestHostPermissionIfNeeded/);
  assert.match(popupJs, /HIRESHIELD_CLEAR_CACHE[\s\S]*?pageTypeBadge\.classList\.add\('hidden'\)/);
  assert.match(backgroundJs, /HIRESHIELD_CLEAR_CACHE[\s\S]*?clearActionBadges/);
});
