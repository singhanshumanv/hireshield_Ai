# HireShield AI

**Evidence-led recruitment fraud detection combining a fine-tuned DeBERTa-v3-base sequence classifier, deterministic FastAPI inference, and a privacy-first Chrome Manifest V3 extension.**

![Chrome Extension](https://img.shields.io/badge/Chrome-Manifest%20V3-454D35?style=flat-square)
![Model](https://img.shields.io/badge/Model-DeBERTa--v3--base%20(184.4M)-68734F?style=flat-square)
![Hugging Face](https://img.shields.io/badge/Hugging%20Face-TheyCallMeAnirban%2Fhireshield--deberta--v1-2D5632?style=flat-square)
![Backend](https://img.shields.io/badge/Backend-FastAPI%20%2B%20PyTorch%20CPU-383D30?style=flat-square)
![License / Architecture](https://img.shields.io/badge/Inference-Local%20Only%20(No%20Telemetry)-292C25?style=flat-square)

---

## Table of Contents

1. [Project Overview](#1-project-overview)
2. [Problem Statement & Motivation](#2-problem-statement--motivation)
3. [System Architecture](#3-system-architecture)
4. [End-to-End Data Flow](#4-end-to-end-data-flow)
5. [Technology Stack](#5-technology-stack)
6. [Machine-Learning Methodology](#6-machine-learning-methodology)
7. [Model Evaluation](#7-model-evaluation)
8. [Local CPU Inference & Operational Constraints](#8-local-cpu-inference--operational-constraints)
9. [Backend Architecture & API Reference](#9-backend-architecture--api-reference)
10. [Chrome Extension Architecture](#10-chrome-extension-architecture)
11. [Installation & Local Setup](#11-installation--local-setup)
12. [Model Setup & Hugging Face Integration](#12-model-setup--hugging-face-integration)
13. [Running the Backend & Extension](#13-running-the-backend--extension)
14. [Testing & Benchmarking](#14-testing--benchmarking)
15. [Known Limitations & Engineering Trade-Offs](#15-known-limitations--engineering-trade-offs)
16. [Security & Privacy Considerations](#16-security--privacy-considerations)
17. [Future Development Roadmap](#17-future-development-roadmap)
18. [Contributors](#18-contributors)

---

## 1. Project Overview

HireShield AI is an on-demand recruitment-risk inspection system built for students and early-career job seekers evaluating unfamiliar job postings and company career pages directly in Google Chrome. Rather than surfacing opaque binary `"Safe"` / `"Scam"` verdicts or scraping browsing history in the background, HireShield AI isolates three distinct evidentiary pillars whenever a user explicitly triggers a scan:

1. **ML Classification (`FastAPI` Mode) / Negation-Aware Heuristic Triage (`Offline` Mode):** In FastAPI mode, job advertisement text is sent to a local PyTorch/Transformers backend hosting a fine-tuned `microsoft/deberta-v3-base` sequence classification checkpoint (`hireshield-deberta-v1`, threshold `0.05`). In Offline mode, the extension evaluates structured fields client-side using negation-aware pattern checks without emitting synthetic confidence scores.
2. **Company Credibility Inspection (`company.js`):** Evaluates publicly visible identity signals in the browser DOM—corporate vs. free webmail recruiter addresses, application destination redirects (URL shorteners, Google Forms/Typeform), brand-to-domain mismatches, and unfinished placeholder copy—without claiming legal corporate verification.
3. **Website Authenticity Clues (`website-authenticity.js`):** Separately inspects technical, layout, and content clues for no-code/AI builder markers (e.g., builder subdomains, generator tags, stock media density) strictly isolated from recruitment fraud scoring so static site templates are never misreported as job-scam proof.

> **Repository Artifact Scope:** The GitHub `main` branch stores the complete Chrome Manifest V3 extension (`hireshield-extension/`), extension test suite (`tests/extension.test.mjs`), design system documentation (`PRODUCT.md`, `DESIGN.md`), and this documentation. Large model weights (`~704 MiB` `.safetensors`) are distributed via Hugging Face at [`TheyCallMeAnirban/hireshield-deberta-v1`](https://huggingface.co/TheyCallMeAnirban/hireshield-deberta-v1). In the local development workspace, the FastAPI backend (`backend/`), backend test suite (`tests/test_backend.py`), local inference script (`test_inference.py`), and benchmark runner (`benchmark.py`) operate alongside `hireshield-deberta-v1/`. Components not yet implemented (such as live WHOIS lookups and external corporate registry queries) are explicitly labeled as **Planned**.

---

## 2. Problem Statement & Motivation

Students and recent graduates browsing high-volume internship boards, LinkedIn postings, and third-party application pages frequently encounter deceptive listings requesting upfront registration or equipment fees, off-platform Telegram/WhatsApp interviews, banking credentials, or identity scans. Automated detectors face three practical challenges in this domain:

- **Severe class imbalance:** Genuine postings vastly outnumber fraudulent advertisements (`~95.2%` vs. `~4.8%` in standard benchmark corpora), causing naive accuracy-optimizing classifiers to miss subtle fraud indicators.
- **Asymmetric risk and epistemic calibration:** Showing confident green reassurance when identity metadata is absent misleads applicants, whereas conflating modern static website templates with recruitment fraud produces disruptive false alarms.
- **Privacy sensitivity:** Job seekers should not have to stream their full browsing history or credentials to remote third-party SaaS endpoints simply to inspect a job description.

HireShield AI addresses these constraints through least-privilege, click-triggered DOM inspection, strict visual separation between website builder clues and recruitment risk, calibrated thresholding (`0.05`) at inference time, and local-only FastAPI CPU inference.

---

## 3. System Architecture

```mermaid
flowchart TD
    User(["Job Seeker (Chrome Active Tab)"]) -->|Clicks Extension Icon & Scan| Popup["Popup Controller (popup.js / 420px Olive Liquid Glass UI)"]
    Popup -->|HIRESHIELD_RUN_SCAN| BG["MV3 Service Worker (background.js)"]

    BG -->|activeTab + scripting| Content["On-Demand Content Script (content.js)"]
    subgraph DOMPipeline ["In-Browser Extraction & Signal Pipeline"]
        Content --> Extr["Adapters: linkedin.js / internshala.js / generic.js (JSON-LD + DOM)"]
        Extr --> Sanitize["Sanitizer (sanitize.js: strip control chars, block unsafe URLs)"]
        Extr --> Cred["company.js (Credibility: free email, shorteners, domain match)"]
        Extr --> Auth["website-authenticity.js (Builder/Template Clues - Separated Pillar)"]
    end

    Sanitize -->|Structured Payload + client_signals| BG
    BG -->|analysisMode == mock| Mock["Offline Negation-Aware Heuristics (mock-data.js)"]
    BG -->|analysisMode == api| API["API Client (services/api.js -> http://localhost:8000)"]

    subgraph LocalBackend ["Local FastAPI Inference Service (backend/)"]
        API -->|POST /api/v1/analyze| Schemas["Pydantic v2 Request Validation (schemas.py)"]
        Schemas --> Prep["16-Column Serializer (preprocessing.py: BS4 + clean_text + SEP join)"]
        Prep --> DeBERTa["DeBERTa-v3-base CPU Engine (model.py: threshold=0.05)"]
        DeBERTa --> Analysis["Response Assembler (analysis.py: grounded findings & advice)"]
    end

    Mock --> Norm["Response Normalizer (normalizeApiResponse)"]
    Analysis --> Norm
    Norm -->|Persist per tab| Session["chrome.storage.session + Action Badge"]
    Session --> Popup
    Session -->|Open Full Dossier| Dossier["Detailed Report (results.html / results.js + JSON/Print Export)"]
```

---

## 4. End-to-End Data Flow

```mermaid
sequenceDiagram
    autonumber
    participant Tab as Active Webpage DOM
    participant CS as content.js + Extractors
    participant SW as background.js + api.js
    participant API as FastAPI (/api/v1/analyze)
    participant ML as DeBERTa-v3-base (CPU)
    participant UI as Popup & results.js

    UI->>SW: HIRESHIELD_RUN_SCAN (tabId, tabUrl)
    SW->>CS: Inject scripts on demand & HIRESHIELD_INSPECT_PAGE
    CS->>Tab: Parse JSON-LD JobPosting & targeted selectors
    CS->>CS: Compute client_signals (company_credibility & website_authenticity)
    CS-->>SW: Structured payload (no raw full-page scrape)

    alt FastAPI Backend Mode
        SW->>API: POST /api/v1/analyze (12-field extension JSON)
        API->>API: Map 6 semantic fields -> 16-column schema (no invented features)
        API->>API: html.unescape + BeautifulSoup + whitespace norm + " [SEP] " join
        API->>ML: Tokenize (use_fast=False, max_length=512) + torch.inference_mode()
        ML-->>API: logits -> softmax -> [P(LEGITIMATE), P(FRAUDULENT)]
        API->>API: Classify FRAUDULENT if P(fraud) >= 0.05; risk_score = P(fraud) * 100
        API-->>SW: AnalyzeResponse JSON (passthrough credibility/authenticity + findings)
    else Offline Heuristic Mode (Default)
        SW->>SW: generateMockAnalysis() with clause negation checks (confidence=null)
    end

    SW->>SW: normalizeApiResponse() + save to chrome.storage.session + update badge
    SW-->>UI: Render score dial, calibrated risk tier, and separated clues via textContent
```

### Stage-by-Stage Breakdown

1. **Job Advertisement Extraction:** Triggered only on explicit click, `content.js` selects `linkedin.js`, `internshala.js`, or `generic.js` (JSON-LD `JobPosting` plus semantic DOM fallbacks). Extracted fields are cleaned through `sanitize.js` (`javascript:`, `data:`, and `vbscript:` URLs rejected; text clamped). Simultaneously, `company.js` and `website-authenticity.js` compute independent client-side credibility and template-clue structures inside `client_signals`.
2. **Feature Mapping & Preprocessing:** On the backend, `map_extension_request_to_features()` maps strictly justified fields from the 12-field extension payload (`job_title`, `salary`, `description`, `requirements`, `employment_type`, `experience`, plus non-duplicate `responsibilities`) onto the 16 training columns, leaving unextracted metadata empty (`""`) and refusing to fabricate `company_profile` from `company`. `build_job_text()` applies HTML unescaping, BeautifulSoup tag stripping, regex whitespace normalization, `Title Case: value` formatting, and `" [SEP] "` concatenation.
3. **API Communication:** `services/api.js` enforces a 15-second `AbortController` timeout when calling `POST /api/v1/analyze` over local HTTP (`http://localhost:8000` by default) and verifies server readiness via `GET /health`. Non-localhost origins require explicit MV3 `chrome.permissions.request()` approval.
4. **Transformer Inference:** `HireShieldModelService` runs tokenization (`AutoTokenizer(..., use_fast=False, local_files_only=True)`, `truncation=True`, `max_length=512`) and executes a forward pass under `model.eval()` and `torch.inference_mode()` on CPU, applying `torch.softmax(outputs.logits, dim=1)` to obtain `[legitimate_probability, fraud_probability]`.
5. **Risk Score Generation & Thresholding:** `classify_fraud_probability()` assigns `"FRAUDULENT"` when `fraud_probability >= 0.05` and `"LEGITIMATE"` otherwise. Separately, `map_probability_to_risk_level()` computes `risk_score = fraud_probability * 100` mapped across frontend bands (`< 25` `low`, `25–49.99` `moderate`, `50–74.99` `high`, `75–100` `critical`). Findings are populated exclusively from observed client-side credibility anomalies, keeping Python free of heuristic ML fallbacks and keeping builder clues confined to `website_authenticity`.
6. **Results Presentation:** `normalizeApiResponse()` writes normalized per-tab results to `chrome.storage.session` and updates the Chrome toolbar badge. Both `popup.js` and `results.js` render untrusted content exclusively with `textContent` (`presentation.js` suppresses false green `Low Risk` badges whenever `company_credibility` indicates unverified or suspicious channels).

---

## 5. Technology Stack

| Layer | Technology | Role in HireShield AI |
| :--- | :--- | :--- |
| **Browser Extension** | Chrome Manifest V3, Vanilla ES6+ JS, HTML5, CSS3 | Zero-framework MV3 extension (`420px` Liquid Glass popup, 8-section investigative dossier, `textContent`-only DOM rendering, `chrome.storage.session`) |
| **Client Extraction & Signals** | Custom DOM Adapters (`linkedin.js`, `internshala.js`, `generic.js`), `company.js`, `website-authenticity.js` | Structured JSON-LD / DOM extraction, company-channel anomalies, and non-fraud template clue isolation |
| **API Framework & Validation** | FastAPI `0.167.0`, Pydantic `2.14.4`, Uvicorn `0.56.0` | Asynchronous HTTP inference API, startup lifespan model loading, strict request/response schema validation, local Chrome extension CORS |
| **ML Runtime & Serialization** | PyTorch `2.15.0+cpu`, Hugging Face `transformers` `5.27.0`, `sentencepiece` `0.2.3`, `safetensors` `0.8.0` | Local CPU sequence classification inference on `microsoft/deberta-v3-base` without network downloads |
| **HTML Preprocessing** | Python `html`, `beautifulsoup4` `4.15.0`, `re` | Training-identical unescaping, HTML tag stripping, and whitespace normalization |
| **Verification & Benchmarking** | Node.js Test Runner (`node --test`), Python `unittest`, `scikit-learn` `1.10.0`, `pandas` `3.1.2` | Automated contract/regression tests (`tests/extension.test.mjs`, `tests/test_backend.py`) and batch evaluation (`benchmark.py`) |

---

## 6. Machine-Learning Methodology

### Model Architecture & Configuration
- **Base Architecture:** `microsoft/deberta-v3-base` (`DebertaV2ForSequenceClassification`), a discriminative encoder transformer (not an autoregressive LLM) configured with 12 hidden layers, 12 attention heads, hidden size `768`, intermediate FFN size `3072`, SentencePiece vocabulary size `128,100`, relative positional embeddings (`p2c`, `c2p`), and a 2-class classification head (`0 = LEGITIMATE`, `1 = FRAUDULENT`).
- **Parameter Count:** `184,423,682` parameters (~184.4M), stored as `float32` safetensors (`~704 MiB` on disk).

### Dataset & Class Distribution
- **Corpus:** EMSCAD-style historical recruitment fraud dataset comprising **17,880** job advertisements:
  - **Legitimate (`0`):** `17,014` records (`95.16%`)
  - **Fraudulent (`1`):** `866` records (`4.84%`)
- **Split Strategy:** Stratified `80 / 10 / 10` train / validation / test split using random seed `42` (`1,788` held-out test records: `1,702` legitimate, `86` fraudulent).

### Training Feature Engineering & Serialization
The classifier was trained on **16 structured columns** serialized strictly in the following canonical order:

```text
1.  title                 9.  telecommuting
2.  location              10. has_company_logo
3.  department            11. has_questions
4.  salary_range          12. employment_type
5.  company_profile       13. required_experience
6.  description           14. required_education
7.  requirements          15. industry
8.  benefits              16. function
```

Each field is preprocessed identically at training and inference time:

1. Convert `None` / missing values to `""`.
2. Decode HTML entities via `html.unescape(str(value))`.
3. Strip HTML markup via `BeautifulSoup(value, "html.parser").get_text(" ", strip=True)`.
4. Normalize whitespace via `re.sub(r"\s+", " ", value).strip()`.
5. Drop empty columns; format nonempty columns as `f"{column.replace('_', ' ').title()}: {value}"`.
6. Join all formatted column blocks using `" [SEP] "`.
7. Tokenize using the SentencePiece DeBERTa tokenizer (`use_fast=False`) with `truncation=True` and `max_length=512`.

### Extension-to-Model Field Mapping

Because live Chrome extension pages only expose a subset of metadata cleanly from the DOM, `backend/preprocessing.py` maps only semantically justified request fields and leaves unextracted columns empty rather than guessing or misassigning values:

| Extension Request Field | Training Column Target | Mapping Policy & Rationale |
| :--- | :--- | :--- |
| `job_title` | `title` | Direct mapping after HTML/whitespace cleaning |
| `salary` | `salary_range` | Direct mapping when salary/stipend string is extracted |
| `description` | `description` | Direct mapping |
| `responsibilities` | `description` *(conditional)* | Appended via `" \| Responsibilities: ..."` only if non-empty and not already present in `description` |
| `requirements` | `requirements` | Direct mapping |
| `employment_type` | `employment_type` | Direct mapping |
| `experience` | `required_experience` | Direct mapping |
| `company` | *Unmapped* | Explicitly excluded from `company_profile` (company name != company description prose) |
| `recruiter_contact`, `application_url`, `company_website` | *Unmapped* | Not present as raw training columns; evaluated client-side via `company.js` |

### Training Objective, Checkpoint Selection & Threshold Calibration
- **Class-Weighted Loss:** Weighted cross-entropy loss was used during fine-tuning to counter the `19.65:1` legitimate-to-fraud class imbalance across **4 training epochs**. *(Training scripts themselves are external to this runtime repository; `hireshield-deberta-v1/` contains the exported model artifacts and evaluation metadata.)*
- **Checkpoint Selection:** Best weights were selected using **validation PR-AUC** (Precision-Recall Area Under Curve) rather than validation accuracy, as PR-AUC remains sensitive to minority fraud-class ranking performance under heavy class skew.
- **Decision Threshold (`0.05`):** Outputs classify as `"FRAUDULENT"` when `fraud_probability >= 0.05` and `"LEGITIMATE"` otherwise. Note that this binary decision threshold (`0.05`) is intentionally decoupled from the 0–100 display risk-level tiers (`low < 25`, `moderate 25–49.99`, `high 50–74.99`, `critical >= 75`).

---

## 7. Model Evaluation

> **Experimental Separation Note:** The held-out test set metrics and the 200-advertisement CPU benchmark come from two distinct datasets with different class balances (`~4.8%` natural skew vs. `50/50` balanced benchmark) and must not be merged or treated as live-web production guarantees.

### 7.1 Held-Out Test Set Metrics (`hireshield-deberta-v1/metadata.json`)
Evaluated on the stratified 10% held-out split (`1,788` advertisements: `1,702` legitimate, `86` fraudulent) at threshold `0.05`:

| Metric | Score | Role in Imbalanced Fraud Detection |
| :--- | :--- | :--- |
| **Accuracy** | **98.27%** | Overall correctness (`1,757 / 1,788`), though less informative alone when 95.2% of samples are legitimate |
| **ROC-AUC** | **99.31%** | Ranking separation between true scams and legitimate listings across all probability thresholds |
| **PR-AUC** | **93.92%** | Minority-class precision/recall area; the key indicator that high fraud precision holds across high-confidence fraud rankings without drowning in false alarms |
| **Fraud Precision** | **96.61%** | Among ads flagged `FRAUDULENT`, `57 / 59` were true scams (`2` false positives), keeping warning fatigue extremely low |
| **Fraud Recall** | **66.28%** | Detected `57 / 86` fraudulent ads (`29` missed), illustrating why client-side credibility signals remain valuable defense-in-depth |
| **Fraud F1-Score** | **78.62%** | Harmonic mean balancing precision (`96.61%`) and recall (`66.28%`) on the minority class |

**Held-Out Test Confusion Matrix** (`[[TN, FP], [FN, TP]]`):

| Actual \ Predicted | Predicted Legitimate (`0`) | Predicted Fraudulent (`1`) | Support |
| :--- | :---: | :---: | :---: |
| **Legitimate (`0`)** | **1,700** *(TN)* | **2** *(FP)* | 1,702 |
| **Fraudulent (`1`)** | **29** *(FN)* | **57** *(TP)* | 86 |

---

### 7.2 Separate 200-Advertisement CPU Benchmark (`benchmark.py`)
Executed independently on CPU against a balanced 200-advertisement evaluation set (`100` legitimate, `100` fraudulent) at decision threshold `0.05`, batch size `8`, `max_length=512`, `format=sep`, HTML cleaning enabled:

| Benchmark Metric | Result | Benchmark Context |
| :--- | :--- | :--- |
| **Accuracy** | **92.00%** | `184 / 200` correct on a 50/50 class-balanced subset |
| **Fraud Precision** | **100.00%** | `84 / 84` positive flags were fraudulent (`0` false positives) |
| **Fraud Recall** | **84.00%** | `84 / 100` fraudulent ads detected (`16` false negatives) |
| **Fraud F1-Score** | **91.30%** | Harmonic mean on the balanced 200-ad sample |
| **ROC-AUC** | **99.72%** | Probability ranking separation across both balanced classes |
| **Average Precision** | **99.78%** | Ranking quality across the balanced sample's Precision-Recall curve |
| **Inference Runtime** | **176.86 seconds** | Total CPU batch inference duration (subsequent local runs may vary slightly by CPU contention) |
| **Throughput** | **1.13 ads / second** | Batch size `8`, CPU execution (`torch.inference_mode()`) |

**200-Advertisement Balanced Benchmark Confusion Matrix**:

| Actual \ Predicted | Predicted Legitimate (`0`) | Predicted Fraudulent (`1`) | Support |
| :--- | :---: | :---: | :---: |
| **Legitimate (`0`)** | **100** *(TN)* | **0** *(FP)* | 100 |
| **Fraudulent (`1`)** | **16** *(FN)* | **84** *(TP)* | 100 |

### 7.3 Domain Shift & Missing-Metadata Sensitivity
Because the training dataset reflects historical EMSCAD recruitment postings (largely structured English postings with 16 populated metadata attributes), model behavior degrades under two real-world conditions observed during local verification:

1. **Historical vs. modern regional scam phrasing:** Contemporary scams built around regional payment apps (e.g., UPI/Paytm fee requests), regional ID numbers, or chat handles (`Telegram`/`WhatsApp`) can score close to `0.0` fraud probability in DeBERTa alone when historical EMSCAD vocabulary cues are absent.
2. **Reduced 6-column extension subset vs. 16-column dataset rows:** When evaluating positive rows from `benchmark.csv` using only the 6 DOM-extracted extension fields, **8 of 10** sampled fraud postings retained `1.00000` fraud probability while **2 of 10** dropped below `0.05` (`1.00000 -> 0.00000` and `0.99820 -> 0.02621`) due to omitted metadata (`company_profile`, `has_company_logo`, `industry`, etc.). Client-side rules in `company.js` help catch external forms, shorteners, and free webmail channels independently.

---

## 8. Local CPU Inference & Operational Constraints

The FastAPI service executes entirely locally on CPU:
- **Single Startup Load:** Tokenizer and `DebertaV2ForSequenceClassification` weights are loaded once inside FastAPI's `lifespan` manager (`backend/app.py`), placed in `.eval()` mode, and reused across requests via `app.state.model_service`. If weights fail to load, `/health` reports HTTP `503` (`model_loaded: false`) and `/api/v1/analyze` refuses inference (`503`) rather than silently falling back to keyword heuristics.
- **Latency:** Single-listing CPU forward passes typically complete well inside the Chrome extension's 15-second request timeout, though batch CPU throughput (`~1.13 ads/s` at batch size 8) and cold-start weight loading (`~704 MiB` checkpoint) constrain high-concurrency multi-user serving.

---

## 9. Backend Architecture & API Reference

```text
backend/
├── __init__.py          # Package initializer
├── app.py               # FastAPI app, lifespan loader, CORS middleware, /health & /api/v1/analyze routes
├── schemas.py           # Strict Pydantic v2 contracts (AnalyzeRequest, AnalyzeResponse, HealthResponse)
├── preprocessing.py     # Training-exact HTML unescaping, BeautifulSoup stripping, 16-col [SEP] formatter
├── model.py             # Path resolution relative to __file__, local_files_only loading, threshold & risk tiers
├── analysis.py          # Response composer merging DeBERTa output with client_signals & grounded advice
└── requirements.txt     # Minimal dependency pins satisfied by existing CPU venv
```

### `GET /health`
Reports model initialization state without claiming readiness on load failures.

**Response (`200 OK` when loaded; `503 Service Unavailable` with `status: "unavailable"` and `model_loaded: false` if loading failed):**
```json
{
  "status": "ok",
  "model_loaded": true,
  "model_name": "microsoft/deberta-v3-base (hireshield-deberta-v1)",
  "device": "cpu",
  "decision_threshold": 0.05,
  "error": null
}
```

### `POST /api/v1/analyze`
Accepts the 12-field schema generated by `buildAnalyzeRequestBody()` in `hireshield-extension/services/api.js`. Requests lacking any analyzable text after HTML stripping or carrying invalid JSON/field types return HTTP `422`.

**Request Example:**
```json
{
  "job_title": "Work From Home Data Entry - No Experience Required",
  "company": "FastTrack Global Solutions",
  "description": "Earn huge money from home. No interview required. Pay a refundable registration fee to secure your position.",
  "requirements": "No skills or qualifications required. Anyone can apply.",
  "responsibilities": "",
  "salary": "$5000-$8000 per month",
  "employment_type": "Part-time",
  "experience": "Not required",
  "recruiter_contact": "fasthire.hr2026@gmail.com",
  "application_url": "https://forms.gle/xyzFakeApply",
  "company_website": "",
  "client_signals": {
    "company_credibility": {
      "status": "suspicious_signals",
      "inspected_domain": "fasttrack-career.weebly.com",
      "signals": [
        {
          "id": "free_email_provider",
          "category": "contact",
          "severity": "high",
          "label": "Free webmail address used for recruitment contact",
          "evidence": "fasthire.hr2026@gmail.com",
          "explanation": "Using a free consumer email provider instead of a corporate domain."
        }
      ]
    },
    "website_authenticity": {
      "status": "inconclusive",
      "confidence": null,
      "signals": []
    }
  }
}
```

**Response Example (`200 OK` — compatible with `normalizeApiResponse()`):**
```json
{
  "risk_score": 100.0,
  "risk_level": "critical",
  "fraud_probability": 1.0,
  "legitimate_probability": 0.0,
  "decision_threshold": 0.05,
  "model_prediction": {
    "label": "FRAUDULENT",
    "confidence": 1.0,
    "note": "DeBERTa-v3-base classification (71 tokens): fraud probability 100.00%, legitimate probability 0.00% (decision threshold 0.05; class certainty 100.00%). Probabilistic model output only — not definitive proof of legitimacy or fraud.",
    "fraud_probability": 1.0,
    "legitimate_probability": 0.0,
    "decision_threshold": 0.05
  },
  "findings": [
    {
      "category": "communication",
      "severity": "high",
      "evidence": "fasthire.hr2026@gmail.com",
      "explanation": "Client-side credibility check: Using a free consumer email provider instead of a corporate domain."
    }
  ],
  "company_credibility": {
    "status": "suspicious_signals",
    "inspected_domain": "fasttrack-career.weebly.com",
    "application_domain": "forms.gle",
    "signals": [
      {
        "id": "free_email_provider",
        "category": "contact",
        "severity": "high",
        "label": "Free webmail address used for recruitment contact",
        "evidence": "fasthire.hr2026@gmail.com",
        "explanation": "Using a free consumer email provider instead of a corporate domain."
      }
    ],
    "disclaimer": "Credibility checks inspect publicly visible webpage details only and do not verify legal business registration or corporate standing."
  },
  "website_authenticity": {
    "status": "inconclusive",
    "signals": [],
    "confidence": null,
    "summary": "No client-side DOM authenticity signals were provided with this API request.",
    "limitations_note": "Website authenticity clues evaluate structural markup separately and never classify a recruitment opportunity as fraudulent on their own."
  },
  "recommendations": [
    "DeBERTa-v3-base estimated elevated text-risk probability (100.0% vs. 0.05 decision threshold). Do not pay any fees or share sensitive IDs, OTPs, or banking details unless verified independently.",
    "Verify the recruiter's address through the company's official domain before replying with personal documents.",
    "Cross-check this opening on the organization's official careers portal before sharing personal data."
  ]
}
```

---

## 10. Chrome Extension Architecture

Built strictly with vanilla ES6+ JavaScript, HTML5, CSS3, and CSP `script-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'`:

- **Manifest V3 (`hireshield-extension/manifest.json`):** Declares least-privilege permissions (`activeTab`, `scripting`, `storage`), `host_permissions` limited to `http://localhost/*` and `http://127.0.0.1/*`, and `optional_host_permissions` (`http://*/*`, `https://*/*`) prompted only when a user configures and tests a remote backend URL.
- **Content Script (`scripts/content.js`):** Injected strictly on demand (`HIRESHIELD_PING` + `chrome.scripting.executeScript`), never permanently resident across arbitrary tabs.
- **Modular Extractors (`extractors/`):**
  - `linkedin.js`: Extracts LinkedIn job title cards, company headers, job criteria, off-site apply targets, and poster attribution.
  - `internshala.js`: Parses Internshala internship detail headings (`About the work`, `Skills required`, `Who can apply`), stipends, and website links.
  - `generic.js`: Parses schema.org `JobPosting` JSON-LD blocks or targeted job containers and detects page type (`job_posting`, `company_career_page`, `company_website`, `general_webpage`).
- **Separated Pillar Analyzers:**
  - `extractors/company.js`: Inspects company name vs. domain alignment, footer copyright consistency, webmail providers, URL shorteners (`bit.ly`, `tinyurl.com`, etc.), generic form endpoints (`forms.gle`, `typeform.com`), and placeholder strings (`Lorem ipsum`, etc.).
  - `detectors/website-authenticity.js`: Scores technical, layout, and content clues across builder domains (`lovable.app`, `bolt.new`, `framer.ai`, `replit.app`, etc.), `meta[name="generator"]`, stock CDN ratio, and generic copy—explicitly excluding modern stacks like Tailwind CSS, React, and gradients on their own. On known job boards (LinkedIn/Internshala), avoids scanning the board's own DOM as if it were the employer's site.
- **Service Worker & API Client (`scripts/background.js`, `services/api.js`, `services/mock-data.js`):** Routes scans to either Offline Heuristic mode (with clause-level negation detection for `"no registration fee"` phrasing and `confidence: null`) or the configured FastAPI endpoint, stores results ephemerally per tab in `chrome.storage.session`, and updates toolbar badges.
- **Interfaces (`popup/`, `results/`, `utils/presentation.js`, `styles/tokens.css`):** Implements **"The Civic Examiner — Olive Liquid Glass"** surface system across a compact `420px` popup (ready, scanning, low-risk, high-risk, error, and accessible `role="radiogroup"` settings drawer) and an 8-part dossier report (`results.html`) supporting live session updates, collapsible raw extracted DOM text, print/PDF output, and JSON export.

---

## 11. Installation & Local Setup

### Prerequisites
- **Google Chrome** (or Chromium with Manifest V3 extension support)
- **Python `>= 3.12`** (developed and verified with `/home/anirban-goswami/.venv`, Python `3.14`)
- **Node.js `>= 22`** (for running `tests/extension.test.mjs` via native ESM + `node:test`)

### 1. Clone the Repository
```bash
git clone https://github.com/TheyCallMeAnirban/hireshield.git
cd hireshield
```

### 2. Python Virtual Environment Setup
If using the project's preconfigured CPU environment (`/home/anirban-goswami/.venv`), no package reinstall is necessary. When provisioning a fresh CPU-only environment:

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install --upgrade pip
pip install -r backend/requirements.txt
```
*(Ensure CPU-only PyTorch wheels are installed unless you explicitly intend to configure CUDA.)*

---

## 12. Model Setup & Hugging Face Integration

The fine-tuned DeBERTa-v3-base checkpoint is published separately on Hugging Face Hub because of its `~704 MiB` safetensors artifact size:

- **Hugging Face Model Repository:** [`TheyCallMeAnirban/hireshield-deberta-v1`](https://huggingface.co/TheyCallMeAnirban/hireshield-deberta-v1)

`backend/model.py` loads strictly from the local directory `hireshield-deberta-v1/` (with `local_files_only=True` and relative path resolution from `backend/model.py`, independent of your terminal working directory). Populate `hireshield-deberta-v1/` using Hugging Face Hub CLI or Python before starting the backend:

```bash
/home/anirban-goswami/.venv/bin/python -c "
from huggingface_hub import snapshot_download
snapshot_download(
    repo_id='TheyCallMeAnirban/hireshield-deberta-v1',
    local_dir='./hireshield-deberta-v1'
)
"
```

Verify that `config.json`, `metadata.json`, `model.safetensors`, `spm.model`, `tokenizer.json`, `tokenizer_config.json`, and `special_tokens_map.json` reside directly inside `./hireshield-deberta-v1/` (or set `HIRESHIELD_MODEL_DIR` if stored elsewhere, matching your actual downloaded directory layout).

---

## 13. Running the Backend & Extension

### Start the Local FastAPI Backend
From the project root:

```bash
/home/anirban-goswami/.venv/bin/uvicorn backend.app:app --host 127.0.0.1 --port 8000
```

Verify model initialization:

```bash
curl -s http://127.0.0.1:8000/health
```

### Load & Connect the Chrome Extension
1. Open Chrome and navigate to `chrome://extensions`.
2. Toggle **Developer mode** (top right) ON.
3. Click **Load unpacked** and select `hireshield-extension/`.
4. Open a job posting or company career page, click the **HireShield AI** toolbar icon, open **Settings** (gear icon), switch **Inspection Backend** to **FastAPI Backend**, verify `http://localhost:8000`, click **Test Connection**, and click **Save**.
5. Click **Scan Current Page** and inspect either the `420px` popup summary or **View Detailed Analysis** (`results/results.html`).

---

## 14. Testing & Benchmarking

### Run Chrome Extension Unit & Regression Tests (`node:test`)
```bash
node --test tests/extension.test.mjs
```
Covers Manifest V3 structure, URL/text sanitization, JSON-LD & platform extractors, company credibility heuristics, website authenticity exclusions (verifying Tailwind/React/gradients alone are never flagged), negation-aware mock scoring, WCAG contrast bounds, ARIA/keyboard contracts, and F1–F3 trust regressions (`13` tests).

### Run Backend Unit, Endpoint & Extension Contract Tests (`unittest`)
```bash
/home/anirban-goswami/.venv/bin/python -m unittest -v tests/test_backend.py
```
Covers exact 16-column preprocessing equivalence with `test_inference.py`, 6-field extension mapping without synthetic columns, `0.05` vs. risk-tier boundaries, live CPU inference on legitimate/suspicious postings, missing optional fields, HTTP `422` validation errors, single-load model reuse, Chrome extension CORS preflight, HTTP `503` on failed model load, and passing live backend JSON through `normalizeApiResponse()` in Node (`14` tests).

### Standalone CLI Inference Check
```bash
/home/anirban-goswami/.venv/bin/python test_inference.py
```

### Batch Benchmark Runner
```bash
/home/anirban-goswami/.venv/bin/python benchmark.py \
  --model ./hireshield-deberta-v1 \
  --csv ./benchmark.csv \
  --threshold 0.05 \
  --format sep \
  --batch-size 8 \
  --clean-html \
  --output benchmark_predictions.csv
```

---

## 15. Known Limitations & Engineering Trade-Offs

- **Historical Dataset & Out-of-Distribution Shift:** EMSCAD-derived training examples reflect historical job board patterns. Fraud patterns using contemporary regional fintech channels (e.g., UPI fees) or encrypted messaging redirections may go unflagged by DeBERTa alone if structural fraud language diverges from the training distribution.
- **Unpopulated Metadata Columns in Browser Extraction:** The model was trained on 16 job-posting columns, whereas browser DOM extraction reliably populates 6–7 (`title`, `salary_range`, `description` + non-duplicate `responsibilities`, `requirements`, `employment_type`, `required_experience`). Missing binary indicators (`has_company_logo`, `telecommuting`, `has_questions`) and `company_profile` lower sensitivity on postings that relied heavily on those metadata cues (`2/10` tested positive rows in local verification dropped below `0.05` when restricted to the 6-column subset).
- **No Transformer Token Attribution:** DeBERTa outputs sequence-level class probabilities only (`model.py`); it does not highlight specific phrases inside `findings`. When client-side credibility signals are empty (`findings: []`), users rely on `risk_score`, `model_prediction`, and grounded recommendations rather than span highlights.
- **CPU Inference Throughput:** Running 184.4M float32 parameters on CPU (`~1.13 ads/s` batched) is tailored to single-user local usage and does not include GPU, ONNX quantization, or request queueing infrastructure.
- **Local `file://` Testing Permission:** Chrome restricts DOM script injection on local `file://` pages unless **Allow access to file URLs** is explicitly toggled in `chrome://extensions`.

---

## 16. Security & Privacy Considerations

- **No Surveillance or Background Scraping:** No `<all_urls>` host permission is declared in `manifest.json`; scripts execute inside a tab solely on explicit user action.
- **Strict XSS Prevention:** Every extracted webpage string (job titles, emails, domains, quoted excerpts, builder markers) is treated as untrusted input and inserted solely through `.textContent` (never `innerHTML`, `eval`, or inline `<script>`). Unsafe protocols (`javascript:`, `data:`, `vbscript:`) are dropped in `sanitize.js` and re-checked in `results.js`.
- **Zero External Telemetry:** Neither the extension nor the FastAPI server writes browsing history to disk, uses external analytics, or forwards scraped postings to hosted LLM/inference APIs (`local_files_only=True`). Session results reside ephemerally in `chrome.storage.session`.
- **Tightened Local CORS:** `backend/app.py` restricts cross-origin requests exclusively to `chrome-extension://` origins and `localhost` / `127.0.0.1` loopback origins with `allow_credentials=False`.

---

## 17. Future Development Roadmap

Items below are **planned / not yet implemented** in the current codebase:

- **[Planned] Domain Age & WHOIS Intelligence:** Enrich `company_credibility` inside the FastAPI backend using RDAP/WHOIS lookups to flag newly registered lookalike recruiting domains cleanly.
- **[Planned] Official Corporate Registry Verification Hints:** Optional integration with verifiable business entity registries to provide factual registration lookup links alongside client heuristics.
- **[Planned] Inference Optimization:** ONNX Runtime export and INT8 dynamic quantization to cut cold-start memory footprint and accelerate CPU single-listing latency.
- **[Planned] Expanded Contemporary Dataset Fine-Tuning:** Supplement EMSCAD data with verified modern task-scam, payment-app, and messaging-redirect listings while calibrating temperature scaling alongside PR-AUC checkpointing.
- **[Planned] Sequence Attribution & Extension API Copy Sync:** Surface gradient/integrated-gradient token highlights inside the detailed dossier when `FRAUDULENT` is triggered, and tailor `presentation.js` empty-findings messaging cleanly for `api` mode.

---

*HireShield AI provides probabilistic classification scores and publicly visible webpage clues to assist independent human review—never treat automated scores as definitive legal proof of fraud or employer legitimacy.*
