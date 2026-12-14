# HireShield AI — Chrome Extension (Manifest V3)

HireShield AI is a lightweight Chrome extension built with vanilla ES6+ JavaScript, HTML5, CSS3, and a Material Design 3-inspired neutral olive design system. It inspects recruitment webpages, job listings, and company websites to surface recruitment fraud indicators, company credibility signals, and website authenticity clues.

## Project Structure

```text
hireshield-extension/
├── manifest.json                 # Manifest V3 configuration (least-privilege permissions)
├── assets/icons/                 # Extension icons (16, 32, 48, 128 px)
├── styles/tokens.css             # Material Design 3 neutral olive design tokens & shared styles
├── utils/sanitize.js             # Input sanitization, URL safety, and contact parsing
├── extractors/
│   ├── generic.js                # JSON-LD + semantic fallback job & page extractor
│   ├── linkedin.js               # LinkedIn job detail adapter
│   ├── internshala.js            # Internshala internship/job adapter
│   └── company.js                # Public company credibility signal inspector
├── detectors/
│   └── website-authenticity.js   # Technical, layout, and content heuristics for site authenticity
├── services/
│   ├── api.js                    # Configurable FastAPI client + Mock Mode router
│   └── mock-data.js              # Negation-aware offline mock risk engine
├── scripts/
│   ├── content.js                # On-demand webpage inspection script
│   └── background.js             # MV3 service worker (injection, session cache, badge state)
├── popup/
│   ├── popup.html / .css / .js   # Compact extension popup UI & settings drawer
└── results/
    ├── results.html / .css / .js # 6-section detailed analysis report + JSON export
```

## Loading the Extension in Chrome (Load Unpacked)

1. Open Google Chrome and navigate to `chrome://extensions`.
2. Enable **Developer mode** using the toggle in the top-right corner.
3. Click **Load unpacked**.
4. Select the `hireshield-extension/` directory.
5. Pin **HireShield AI** from the Chrome toolbar puzzle menu for quick access.

## Testing & Usage

### Offline Mock Mode (Default)

By default, HireShield AI runs in **Offline Mock** mode using `services/mock-data.js`:

1. Visit a job posting (e.g., LinkedIn, Internshala, or any career page) or a company website.
2. Click the **HireShield AI** toolbar icon.
3. Click **Scan Current Page**.
4. Review the risk score (0–100), classification, top findings, and status chips in the popup.
5. Click **View Detailed Analysis** to open the 6-section full report (`results/results.html`) or export the JSON payload.

### Connecting the FastAPI Backend

1. Start your FastAPI server (default expected URL: `http://localhost:8000`) implementing `POST /api/v1/analyze` (and optionally `GET /health`).
2. Click the gear icon in the HireShield AI popup.
3. Switch **Inspection Backend** to **FastAPI Backend**.
4. Enter your backend base URL and click **Test Connection**, then **Save**.
   - Note: Non-localhost URLs will prompt Chrome for optional host permission for that origin only.

## Debugging

- **Popup UI**: Right-click inside the open popup and select **Inspect**.
- **Background Service Worker**: Go to `chrome://extensions`, locate HireShield AI, and click **Service worker** (under "Inspect views").
- **Content Script / Extraction**: Open DevTools on the target webpage after running a scan; check the **Console** or inspect returned payloads in the **Detailed Analysis** report (`Export JSON`).
- **Local HTML Test Fixtures**: To test against local `.html` files via `file://`, enable **Allow access to file URLs** on the HireShield AI card in `chrome://extensions`.

## Privacy & Security Practices

- Requests only `activeTab`, `scripting`, and `storage` permissions (`<all_urls>` is not requested).
- Scripts are injected into the active tab only after the user opens the popup and initiates a scan.
- Scan results are stored ephemerally in `chrome.storage.session` and cleared when the browser session ends.
- All webpage content is treated as untrusted input, sanitized, and rendered strictly with `textContent` (never `innerHTML` or `eval`).

## Current Scope vs. Future Backend Integration

- **Implemented now**: Manifest V3 architecture, modular site-specific & generic extractors, company credibility heuristics, 3-category website authenticity heuristics, offline negation-aware mock engine, popup & 6-section detailed report UI, and configurable FastAPI client.
- **Requires FastAPI backend**: Trained NLP/ML fraud classification scoring, external WHOIS/domain age lookups, corporate registry checks, and cross-listing reputation intelligence.
