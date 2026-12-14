# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Primary users are students and early-career job seekers (including applicants on boards such as Internshala and LinkedIn, as well as direct company career pages) evaluating unfamiliar recruitment listings and employer outreach before sharing personal data, paying fees, or applying.

## Product Purpose

HireShield AI is a lightweight Chrome extension (Manifest V3) that inspects recruitment webpages, job postings, and company websites on demand to help job seekers identify recruitment fraud indicators, evaluate publicly visible company credibility clues, and review website authenticity signals before committing to an application. Success means giving applicants clear, scannable, evidence-backed risk context inside the browser without collecting browsing history or interrupting normal browsing.

## Positioning

- **Privacy-first, click-to-scan inspection:** Requests only least-privilege `activeTab`, `scripting`, and `storage` permissions (no `<all_urls>`), injects inspection scripts only when the user opens the popup and initiates a scan, stores results ephemerally in `chrome.storage.session`, and renders all untrusted page content strictly with `textContent` (never `innerHTML` or `eval`).
- **Evidence-backed, probabilistic assessment:** Presents risk scores (0–100), severity-ranked findings with quoted page evidence, and explicit uncertainty notes rather than opaque or definitive "safe/scam" verdicts.
- **Three-pillar inspection in one scan:** Combines recruitment-text fraud heuristics (e.g., registration/training fees, security deposits, payment-app transfers, off-platform messaging redirects), company credibility checks, and technical/layout/content website authenticity signals in a single pass.

## Operating Context

- **Compact Popup (`popup/popup.html`):** Triggered from the Chrome toolbar on an active tab. Displays the active domain and page type, supports switching between Offline Mock mode and a configurable FastAPI backend (`POST /api/v1/analyze` and `GET /health`), handles ready, scanning, unsupported-page, error, and results-summary states (score dial, 3-signal overview strip, top 3 findings), and links to the full report.
- **Detailed Analysis Report (`results/results.html`):** Opens in a dedicated extension tab with a 6-section dossier: (1) Recruitment Overview with expandable extracted text evidence, (2) Fraud Risk Assessment, (3) Detected Red Flags, (4) Company Credibility, (5) Website Authenticity Signals, and (6) Recommended Actions, plus JSON export.
- **Dual-mode analysis engine:** Runs out of the box in negation-aware Offline Mock mode (`services/mock-data.js`) and optionally connects to a local or user-permitted FastAPI backend (`services/api.js`) for ML classification, WHOIS/domain age lookups, and corporate registry checks.

## Capabilities and Constraints

- **Implemented capabilities:** Manifest V3 service worker (`scripts/background.js`), on-demand DOM inspection (`scripts/content.js`), extractors for LinkedIn, Internshala, generic JSON-LD/semantic pages, and company credibility (`extractors/*`), website authenticity detector (`detectors/website-authenticity.js`), input/URL sanitization (`utils/sanitize.js`), session-cached tab results with toolbar badge updates, and optional origin permission requests for non-localhost FastAPI endpoints.
- **Technical & scope constraints:** Built with vanilla ES6+ JavaScript, HTML5, and CSS3 with strict extension CSP (`script-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'`). Browser internal pages (`chrome://`, `about:`, etc.) and Chrome Web Store pages cannot be inspected. Client-side checks cannot verify legal company registration, WHOIS domain age, or definitive fraud intent without an external backend.
- **Truthfulness boundaries:** Future UI copy and features must never claim definitive legal proof of fraud, verified company registration, or guaranteed authenticity, and must never fabricate customer testimonials, benchmarks, or press claims.

## Brand Commitments

- Preserve the **HireShield AI** product name, shield-with-checkmark mark, and compact popup + 6-section detailed report workflow as binding brand commitments.
- **Visual Foundation (User-Pinned):** Apple-inspired translucent Liquid Glass visual language grounded in the user-provided background artwork (`hireshield-extension/assets/bg-liquid-glass.jpg`), preserving its plum-and-chartreuse composition with frosted translucent cards, pills, and controls while avoiding excessive blur, neon UI colors, and heavy gradients.

## Evidence on Hand

- Extension source, background artwork (`hireshield-extension/assets/bg-liquid-glass.jpg`), and UI implementation in `hireshield-extension/` (`manifest.json`, `styles/tokens.css`, `popup/`, `results/`, `extractors/`, `detectors/`, `services/`, `scripts/`, `utils/`).
- Automated Node unit/DOM-shim test suite in `tests/extension.test.mjs` covering sanitization, extractors, authenticity heuristics, negation-aware mock scoring, API payload/response normalization, and URL restriction checks.
- **Absences:** No external testimonials, customer logos, case studies, press mentions, or production FastAPI backend metrics exist in the repository; future work must not fabricate them.

## Product Principles

1. **Inspect only on user intent:** Never surveil browsing history or inject scripts passively; keep inspection explicit, transparent, and ephemeral.
2. **Show the evidence before the conclusion:** Pair every risk score or status label with the exact extracted text, domain mismatch, or page clue that triggered it.
3. **Calibrate claims honestly:** Communicate uncertainty and heuristic limitations clearly so users verify employers independently rather than over-trusting automated scores.
4. **Stay fast and self-contained:** Work reliably offline in vanilla web standards inside a strict MV3 extension sandbox, with optional backend escalation when configured.
