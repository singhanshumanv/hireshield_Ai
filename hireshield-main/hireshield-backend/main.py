import os
import re
import httpx
from dotenv import load_dotenv
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware

load_dotenv()

app = FastAPI(title="HiReShield Verification API")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

MODEL_ENDPOINT_URL = os.getenv("MODEL_ENDPOINT_URL", "").strip()


def extract_red_flags(data: dict) -> list[str]:
    text = " ".join(str(v) for v in data.values() if isinstance(v, (str, int, float))).lower()
    flags = []

    if re.search(r"\b(whatsapp|telegram|wa\.me|t\.me)\b", text):
        flags.append("Requests off-platform messaging (WhatsApp/Telegram)")
    if re.search(r"\b(registration fee|security deposit|training fee|refundable fee|pay rs\.?|upfront payment|processing fee)\b", text):
        flags.append("Mentions upfront registration, training, or security fee")
    if re.search(r"\b(daily payout|earn rs\.?\s*\d{4,}\s*(per day|daily|weekly)|zero experience required|guaranteed income)\b", text):
        flags.append("Unrealistic guaranteed daily/weekly earnings with no experience")
    if not str(data.get("company_profile") or data.get("company") or "").strip():
        flags.append("Missing verified company profile or organization name")
    if re.search(r"@(gmail\.com|yahoo\.com|hotmail\.com|outlook\.com)\b", text):
        flags.append("Uses personal webmail instead of an official corporate domain")

    return flags


@app.get("/health")
@app.get("/api/v1/health")
def health():
    return {"status": "ok", "model_configured": bool(MODEL_ENDPOINT_URL)}


@app.post("/analyze")
@app.post("/api/v1/analyze")
async def analyze_job(request: Request):
    body = await request.json()
    red_flags = extract_red_flags(body)

    if MODEL_ENDPOINT_URL:
        payload = {
            "title": str(body.get("title") or body.get("job_title") or ""),
            "location": str(body.get("location", "")),
            "department": str(body.get("department", "")),
            "salary_range": str(body.get("salary_range") or body.get("salary") or ""),
            "company_profile": str(body.get("company_profile") or body.get("company") or ""),
            "description": str(body.get("description") or body.get("text") or body.get("raw_text") or ""),
            "requirements": str(body.get("requirements", "")),
            "benefits": str(body.get("benefits", "")),
            "telecommuting": int(body.get("telecommuting", 0)),
            "has_company_logo": int(body.get("has_company_logo", 1)),
            "has_questions": int(body.get("has_questions", 0)),
            "employment_type": str(body.get("employment_type", "Full-time")),
            "required_experience": str(body.get("required_experience", "")),
            "required_education": str(body.get("required_education", "")),
            "industry": str(body.get("industry", "")),
            "function": str(body.get("function", "")),
        }
        try:
            async with httpx.AsyncClient(timeout=20.0) as client:
                resp = await client.post(MODEL_ENDPOINT_URL, json=payload)
                resp.raise_for_status()
                data = resp.json()

            risk_score = data["risk_score"]
            if red_flags:
                risk_score = min(99, max(risk_score, 65 + len(red_flags) * 8))

            conf_float = round(max(data.get("raw_prob_fraud", 0.5), data.get("raw_prob_legit", 0.5)), 4)
            verdict = "High Risk" if risk_score >= 70 else ("Suspicious" if risk_score >= 45 else "Legitimate")

            return {
                "source_mode": "api",
                "verdict": verdict,
                "label": verdict,
                "is_fraudulent": risk_score >= 50,
                "risk_score": risk_score,
                "score": risk_score,
                "model_prediction": {
                    "label": "Fine-Tuned Gemma 3 4B (HiReShield)",
                    "confidence": conf_float,
                    "note": "Scored live via singhanshumanv/hireshield-gemma3-4b fine-tuned on EMSCAD recruitment fraud dataset.",
                },
                "red_flags": red_flags,
                "reasons": red_flags,
                "source": "singhanshumanv/hireshield-gemma3-4b",
            }
        except Exception as e:
            print(f"[Fallback] Model endpoint unreachable: {e}")

    heuristic_score = min(95, 15 + len(red_flags) * 24)
    verdict = "High Risk" if heuristic_score >= 70 else ("Suspicious" if heuristic_score >= 45 else "Legitimate")

    return {
        "source_mode": "offline",
        "verdict": verdict,
        "label": verdict,
        "is_fraudulent": heuristic_score >= 50,
        "risk_score": heuristic_score,
        "score": heuristic_score,
        "model_prediction": {
            "label": "Heuristic Rule Engine (Fallback)",
            "confidence": None,
            "note": "Model tunnel offline; scored using deterministic recruitment fraud rules.",
        },
        "red_flags": red_flags,
        "reasons": red_flags,
        "source": "offline-heuristic-fallback",
    }