# 🛡️ HiReShield — Real-Time AI Recruitment Fraud Verification

**HiReShield** is an end-to-end AI verification system built for **AI BuildFest 2026** that detects fraudulent job postings in real time before candidates waste time, expose sensitive personal information, or fall victim to recruitment scams.

---

## 🔗 Quick Links & Live Surfaces

* **🚀 Interactive Web Scanner (Hugging Face Space):** [singhanshumanv/hireshield-demo](https://huggingface.co/spaces/singhanshumanv/hireshield-demo)
* **🤖 Fine-Tuned Model Weights (Hugging Face Hub):** [singhanshumanv/hireshield-gemma3-4b](https://huggingface.co/singhanshumanv/hireshield-gemma3-4b)
* **▶️ 3-Minute Video Walkthrough:** [Watch Demo Video](https://drive.google.com/file/d/14I_EEdFeRmyOBWpoSthUDhOqdQ5cAMh7/view?usp=sharing)

---

## 🧩 System Architecture

HiReShield is designed as a modular four-layer pipeline combining a domain-adapted Small Language Model (SLM), memory-optimized GPU inference, deterministic fallback protection, and multi-surface clients:

```text
┌──────────────────────────────────────────────────────────────────────┐
│                         Client Surfaces                              │
│  1. Hugging Face Web Scanner      2. Manifest V3 Browser Extension   │
└───────────────────────────────┬──────────────────────────────────────┘
                                │ POST /predict (JSON Job Metadata)
                                ▼
┌──────────────────────────────────────────────────────────────────────┐
│                  FastAPI + Uvicorn Inference Gateway                 │
│     • Async h11 event loop & Pydantic schema validation              │
│     • Automatic deterministic heuristic fallback on timeout/offline  │
└───────────────────────────────┬──────────────────────────────────────┘
                                │
                                ▼
┌──────────────────────────────────────────────────────────────────────┐
│             Fine-Tuned Gemma 3 4B (4-Bit NF4 Quantized)              │
│     • Adapted via Adaption Labs AutoScientist + Adaptive Data        │
│     • Direct token-level logit extraction ('0' vs '1') in < 1s       │
└──────────────────────────────────────────────────────────────────────┘
```

---

## ✨ Key Engineering Highlights

### 1. Sub-Second Logit Classification (`singhanshumanv/hireshield-gemma3-4b`)
* Adapted **Gemma 3 4B** on structured employment metadata from **EMSCAD (Employment Scam Aegean Dataset)** using **Adaption Labs' AutoScientist** (closed-loop LoRA optimization) and **Adaptive Data** synthetic dataset expansion.
* Instead of autoregressive text generation, HiReShield extracts direct token-level logit probabilities (`0` vs. `1`) mapped against a calibrated fraud threshold (`0.78`), producing a deterministic **1–100 Composite Risk Score** in under one second.

### 2. 76% VRAM Reduction via 4-Bit NF4 Quantization
* Native `float16` triggered `NaN` activation overflows on T4 GPUs, while `float32` consumed ~13.8 GB VRAM and triggered Out-of-Memory (`OOM`) errors on long scraped job descriptions.
* Loading the model with **4-bit NF4 quantization (`BitsAndBytesConfig`)** and `float32` compute reduced the VRAM footprint to **~3.2 GB**, leaving 11+ GB of headroom for full-page web scrapes.

### 3. Zero-Cost GPU Serving & Graceful Fallbacks
* Served via **FastAPI** (`h11` + `asyncio`) over **Cloudflare Quick Tunnels** on Kaggle T4 GPUs.
* Includes a built-in deterministic heuristic rule engine fallback so both the web scanner and browser extension continue operating seamlessly even when the remote GPU session is offline.

### 4. Manifest V3 Browser Extension
* Injects real-time verification directly into the candidate's job-browsing workflow across live job boards, highlighting risk scores and red-flag indicators without leaving the tab.

---

## 📁 Repository Structure

```text
hireshield-main/
├── hireshield-extension/        # Manifest V3 browser extension (Opera / Chrome)
│   ├── manifest.json            # Extension permissions & service worker config
│   ├── scripts/
│   │   └── content.js           # Live job-page DOM extraction & overlay injection
│   ├── services/
│   │   ├── api.js               # Inference endpoint client & fallback handler
│   │   └── mock-data.js         # Sample legitimate & scam templates for testing
│   ├── styles/
│   │   └── tokens.css           # UI theme tokens
│   └── utils/
│       ├── presentation.js      # Risk score & verdict formatting helpers
│       └── sanitize.js          # Input sanitization utilities
├── tests/
│   └── extension.test.mjs       # Unit & integration tests for extension logic
└── README.md
```

---

## 🚀 Getting Started

### 1. Run the Inference Backend (Kaggle / Local GPU)

Install dependencies:
```bash
pip install -U torch transformers bitsandbytes accelerate fastapi uvicorn pydantic
```

Start the FastAPI inference server (`port 8008`):
```python
import torch
import torch.nn.functional as F
from transformers import AutoTokenizer, AutoModelForCausalLM, BitsAndBytesConfig

MODEL_ID = "singhanshumanv/hireshield-gemma3-4b"

bnb_config = BitsAndBytesConfig(
    load_in_4bit=True,
    bnb_4bit_quant_type="nf4",
    bnb_4bit_compute_dtype=torch.float32,
    bnb_4bit_use_double_quant=True,
)

tokenizer = AutoTokenizer.from_pretrained(MODEL_ID)
model = AutoModelForCausalLM.from_pretrained(
    MODEL_ID,
    quantization_config=bnb_config,
    device_map="auto",
)
model.eval()
```

#### Sample API Request (`POST /predict`)
```json
{
  "title": "Remote Data Entry Clerk - Earn $4500/Week",
  "location": "Remote",
  "salary_range": "4500-5000",
  "company_profile": "",
  "description": "No experience required! Immediate start. Send $99 registration fee via crypto to receive your starter kit.",
  "requirements": "Must have WhatsApp or Telegram",
  "telecommuting": 1,
  "has_company_logo": 0
}
```

#### Sample API Response
```json
{
  "is_fraudulent": true,
  "risk_score": 89,
  "raw_prob_fraud": 0.9412,
  "raw_prob_legit": 0.0588,
  "model": "singhanshumanv/hireshield-gemma3-4b"
}
```

---

### 2. Load the Browser Extension (Opera / Chrome / Edge)

1. Open **`opera://extensions`** (or **`chrome://extensions`**) in your browser.
2. Enable **Developer mode** in the top-right corner.
3. Click **Load unpacked** and select the `hireshield-extension/` directory.
4. *(Optional)* Update the active `/predict` endpoint URL inside `hireshield-extension/services/api.js` or the extension settings popup.
5. Navigate to any job posting and click the **HiReShield** extension icon to run a live scan.

---

### 3. Run Extension Tests

```bash
node --test tests/extension.test.mjs
```

---

## 👥 Contributors

Built from scratch for **AI BuildFest 2026** by:
* **Anshuman Singh**
* **Anirban Goswami**
* **Shumaque Raza**

---

## 📄 License

This project is released under the **MIT License**.