/**
 * HireShield AI — Context-Aware Offline Mock Analysis Engine
 * Evaluates extracted recruitment payloads locally when operating in Mock Mode
 * so the extension can be tested end-to-end without a running FastAPI backend.
 */

const NEGATION_CUE_RE = /\b(?:no|zero|without|never|don't|do\s+not|does\s+not|not|free\s+of|waived)\b/i;
const CLAUSE_CONTRAST_RE = /\b(?:but|however|except|unless|whereas)\b/i;

function isNegatedInClause(text, matchIndex) {
  const windowStart = Math.max(0, matchIndex - 100);
  const rawPrefix = text.slice(windowStart, matchIndex);
  // Restrict to current sentence/clause after last sentence terminator
  const lastBoundary = Math.max(
    rawPrefix.lastIndexOf('.'),
    rawPrefix.lastIndexOf('!'),
    rawPrefix.lastIndexOf('?'),
    rawPrefix.lastIndexOf(';'),
    rawPrefix.lastIndexOf('\n')
  );
  const clausePrefix = lastBoundary >= 0 ? rawPrefix.slice(lastBoundary + 1) : rawPrefix;
  const negMatch = NEGATION_CUE_RE.exec(clausePrefix);
  if (!negMatch) return false;
  const afterNeg = clausePrefix.slice(negMatch.index + negMatch[0].length);
  return !CLAUSE_CONTRAST_RE.test(afterNeg);
}

function findNonNegatedMatch(text, regex) {
  if (!text) return null;
  const globalRe = new RegExp(regex.source, regex.flags.includes('g') ? regex.flags : `${regex.flags}g`);
  let match;
  while ((match = globalRe.exec(text)) !== null) {
    if (isNegatedInClause(text, match.index)) {
      continue;
    }
    const snippetStart = Math.max(0, match.index - 25);
    const snippetEnd = Math.min(text.length, match.index + match[0].length + 45);
    return text.slice(snippetStart, snippetEnd).replace(/\s+/g, ' ').trim();
  }
  return null;
}

function classifyRiskLevel(score) {
  if (score >= 75) return 'critical';
  if (score >= 50) return 'high';
  if (score >= 25) return 'moderate';
  return 'low';
}

function buildPositiveNoteIfNegated(text) {
  if (!text) return null;
  if (/\b(?:no|zero|never\s+charge|do\s+not\s+charge)\s+(?:\w+\s+){0,2}(?:registration|training|application)?\s*(?:fee|fees|deposit|charges?)\b/i.test(text)) {
    return 'Listing explicitly states that no fees or deposits are charged.';
  }
  return null;
}

export function generateMockAnalysis(payload) {
  const title = String(payload?.job_title || '').trim();
  const company = String(payload?.company || '').trim();
  const description = String(payload?.description || '').trim();
  const requirements = String(payload?.requirements || '').trim();
  const responsibilities = String(payload?.responsibilities || '').trim();
  const salary = String(payload?.salary || '').trim();
  const experience = String(payload?.experience || '').trim();
  const contact = payload?.recruiter_contact || {};
  const emails = Array.isArray(contact.emails) ? contact.emails : [];
  const messaging = Array.isArray(contact.messaging_channels) ? contact.messaging_channels : [];
  const clientSignals = payload?.client_signals || {};
  const credibility = clientSignals.company_credibility || { status: 'unverified', signals: [] };
  const authenticity = clientSignals.website_authenticity || { status: 'inconclusive', signals: [], confidence: null };

  const fullText = [title, description, requirements, responsibilities, salary].filter(Boolean).join('\n');
  const findings = [];
  let riskScore = 6; // baseline uncertainty for unverified web postings

  // 1. Registration fees
  const regFeeEvidence = findNonNegatedMatch(fullText, /\b(?:registration|enrollment|onboarding|joining|form)\s+(?:fee|fees|charges?|amount)\b/i);
  if (regFeeEvidence) {
    findings.push({
      category: 'financial',
      severity: 'high',
      evidence: `"${regFeeEvidence}"`,
      explanation: 'Legitimate employers rarely ask candidates to pay a registration or onboarding fee to be considered for a role.'
    });
    riskScore += 28;
  }

  // 2. Training fees
  const trainFeeEvidence = findNonNegatedMatch(fullText, /\b(?:training|course|certification|internship|bootcamp)\s+(?:fee|fees|charges?|cost)\b/i);
  if (trainFeeEvidence && !/\bpaid\s+(?:internship|training)\b/i.test(trainFeeEvidence)) {
    findings.push({
      category: 'financial',
      severity: 'high',
      evidence: `"${trainFeeEvidence}"`,
      explanation: 'Requiring candidates to pay for mandatory training or certification prior to hiring is a common recruitment red flag.'
    });
    riskScore += 24;
  }

  // 3. Security deposits
  const depositEvidence = findNonNegatedMatch(fullText, /\b(?:security|refundable|caution|laptop|equipment|id\s*card)\s+deposit\b/i);
  if (depositEvidence) {
    findings.push({
      category: 'financial',
      severity: 'critical',
      evidence: `"${depositEvidence}"`,
      explanation: 'Requests for refundable security or equipment deposits from applicants strongly correlate with advance-fee recruitment scams.'
    });
    riskScore += 32;
  }

  // 4. Pay-to-apply requirements
  const payApplyEvidence = findNonNegatedMatch(fullText, /\b(?:pay\s+to\s+apply|application\s+fee|processing\s+fee|verification\s+fee|upfront\s+payment|pay\s+via\s+(?:upi|paytm|gpay|phonepe))\b/i);
  if (payApplyEvidence) {
    findings.push({
      category: 'financial',
      severity: 'critical',
      evidence: `"${payApplyEvidence}"`,
      explanation: 'Standard hiring processes should not require direct payment transfers to apply or verify candidacy.'
    });
    riskScore += 30;
  }

  // 5. Unrealistic salary promises
  const unrealisticSalaryEvidence = findNonNegatedMatch(
    fullText,
    /\b(?:earn\s+(?:up\s+to\s+)?(?:₹|rs\.?|inr|\$)\s*(?:[2-9],?\d{3,}|[1-9]\d{4,})\s*(?:\/|\s*per\s*)?(?:day|week|wk)|(?:₹|rs\.?)\s*[5-9]\d,?\d{3}\s*\/\s*month\s+for\s+(?:data\s+entry|part[\s-]?time|fresher)|1-2\s*hours?\s+(?:daily|per\s+day)\s+(?:earn|salary|income))\b/i
  );
  if (unrealisticSalaryEvidence) {
    findings.push({
      category: 'compensation',
      severity: 'high',
      evidence: `"${unrealisticSalaryEvidence}"`,
      explanation: 'Compensation figures appear unusually high relative to typical entry-level, part-time, or minimal-hour task work.'
    });
    riskScore += 20;
  }

  // 6. Guaranteed job offers
  const guaranteeEvidence = findNonNegatedMatch(
    fullText,
    /\b(?:100%\s*(?:job|placement)\s*guarantee|guaranteed\s+(?:job|offer|selection|placement)|instant\s+offer\s+letter|no\s+interview\s+(?:required|needed)|direct\s+joining\s+without\s+interview)\b/i
  );
  if (guaranteeEvidence) {
    findings.push({
      category: 'process',
      severity: 'high',
      evidence: `"${guaranteeEvidence}"`,
      explanation: 'Credible employers evaluate candidates through interviews or assessments and cannot guarantee offers unconditionally.'
    });
    riskScore += 20;
  }

  // 7. Suspicious WhatsApp or Telegram-only communication
  const hasMessagingOnly = messaging.length > 0 && emails.length === 0;
  const messagingApplyText = findNonNegatedMatch(
    fullText,
    /\b(?:apply\s+(?:only\s+)?(?:via|on|through)\s+(?:whatsapp|telegram)|(?:dm|message|ping|send\s+resume)\s+(?:on|to)\s+(?:whatsapp|telegram)|join\s+(?:our\s+)?telegram\s+(?:channel|group)\s+(?:for|to)\s+(?:apply|job))\b/i
  );
  if (hasMessagingOnly || messagingApplyText) {
    findings.push({
      category: 'communication',
      severity: hasMessagingOnly && messagingApplyText ? 'high' : 'moderate',
      evidence: messagingApplyText ? `"${messagingApplyText}"` : messaging.slice(0, 2).join(', '),
      explanation: 'Directing applicants exclusively to WhatsApp or Telegram bypasses verifiable corporate email and formal applicant tracking systems.'
    });
    riskScore += hasMessagingOnly && messagingApplyText ? 18 : 12;
  }

  // 8. Requests for banking credentials or sensitive personal information
  const sensitiveInfoEvidence = findNonNegatedMatch(
    fullText,
    /\b(?:bank\s+account\s+(?:details|number)|ifsc\s+code|atm\s+pin|cvv|otp|credit\s+card\s+(?:details|number)|aadhaar\s+(?:card|number)|pan\s+card|ssn|social\s+security\s+number)\b/i
  );
  if (sensitiveInfoEvidence) {
    findings.push({
      category: 'privacy',
      severity: 'critical',
      evidence: `"${sensitiveInfoEvidence}"`,
      explanation: 'Sensitive banking credentials or government ID numbers should never be collected during initial job application screening.'
    });
    riskScore += 28;
  }

  // 9. Unclear job responsibilities
  if (
    payload?.page_type === 'job_posting' &&
    description.length > 0 &&
    description.length < 160 &&
    !responsibilities
  ) {
    findings.push({
      category: 'role_clarity',
      severity: 'moderate',
      evidence: `Extracted job description is very brief (${description.length} characters) with no clear duties listed.`,
      explanation: 'Vague job postings lacking concrete responsibilities, tools, or reporting structure make it harder to verify the role is genuine.'
    });
    riskScore += 10;
  }

  // 10. Misleading experience requirements
  const seniorTitleWithNoExp = /\b(?:senior|lead|principal|director|head\s+of|manager)\b/i.test(title) &&
    /\b(?:no\s+(?:prior\s+)?experience|0\s*(?:-|to)?\s*0\s*years|freshers?\s+only)\b/i.test(`${experience} ${fullText}`);
  if (seniorTitleWithNoExp) {
    findings.push({
      category: 'role_clarity',
      severity: 'moderate',
      evidence: `Title "${title}" paired with no-experience requirement`,
      explanation: 'Senior or managerial job titles paired with zero experience requirements may indicate misleading role descriptions.'
    });
    riskScore += 10;
  }

  // 11 & 12. Incorporate Company Credibility signals (free email / inconsistent identity)
  for (const sig of credibility.signals || []) {
    if (sig.id === 'free_email_provider') {
      findings.push({
        category: 'communication',
        severity: sig.severity === 'high' ? 'high' : 'moderate',
        evidence: sig.evidence,
        explanation: sig.explanation
      });
      riskScore += sig.severity === 'high' ? 16 : 10;
    } else if (
      sig.id === 'name_domain_mismatch' ||
      sig.id === 'footer_brand_mismatch' ||
      sig.id === 'placeholder_content' ||
      sig.id === 'shortened_apply_url'
    ) {
      findings.push({
        category: 'identity',
        severity: sig.severity === 'high' ? 'high' : 'moderate',
        evidence: sig.evidence,
        explanation: sig.explanation
      });
      riskScore += sig.severity === 'high' ? 16 : 9;
    }
  }

  // Positive signal dampening if explicitly fee-free and business email present
  const negatedFeeNote = buildPositiveNoteIfNegated(fullText);
  const hasBusinessEmail = (credibility.signals || []).some((s) => s.id === 'business_email_present');
  if (negatedFeeNote && findings.length === 0) {
    riskScore = Math.max(4, riskScore - 2);
  }
  if (hasBusinessEmail && findings.length === 0) {
    riskScore = Math.max(3, riskScore - 2);
  }

  const clampedScore = Math.min(98, Math.max(2, Math.round(riskScore)));
  const riskLevel = classifyRiskLevel(clampedScore);

  let modelLabel = 'low_risk_signals';
  const modelConfidence = null; // Offline regex heuristics never emit synthetic ML confidence percentages
  if (riskLevel === 'critical' || riskLevel === 'high') {
    modelLabel = 'suspicious';
  } else if (riskLevel === 'moderate' || credibility.status === 'suspicious_signals') {
    modelLabel = 'review_recommended';
  } else {
    modelLabel = 'low_risk_signals';
  }

  // Recommended verification actions tailored to findings
  const recommendations = [];
  if (findings.some((f) => f.category === 'financial')) {
    recommendations.push('Do not pay any registration, training, verification, or equipment deposit fees prior to employment.');
  }
  if (findings.some((f) => f.category === 'privacy')) {
    recommendations.push('Do not share bank account numbers, OTPs, credit card details, or government ID scans during initial screening.');
  }
  if (findings.some((f) => f.category === 'communication')) {
    recommendations.push('Confirm the recruiter’s identity through the company’s official website careers page or corporate domain email.');
  }
  if ((credibility.signals || []).some((s) => s.id === 'generic_form_apply')) {
    recommendations.push('Avoid entering banking details, government IDs, or payments into generic third-party application forms.');
  }
  if (authenticity.status === 'template_or_ai_assisted' || authenticity.status === 'mixed_signals') {
    recommendations.push('The company website exhibits rapid-builder or template signals; independently verify the employer via business registries or LinkedIn.');
  }
  if (!company) {
    recommendations.push('Confirm the exact legal name of the hiring company before submitting your resume.');
  }
  recommendations.push('Cross-check this opening on the company’s official careers portal and search for independent employee reviews.');

  const heuristicDisclaimer = 'Heuristic mock assessment (offline mode) based on visible page patterns, not an ML prediction or definitive proof of fraud.';
  const modelNote = negatedFeeNote
    ? `${negatedFeeNote} ${heuristicDisclaimer}`
    : heuristicDisclaimer;

  return {
    risk_score: clampedScore,
    risk_level: riskLevel,
    model_prediction: {
      label: modelLabel,
      confidence: modelConfidence,
      note: modelNote
    },
    findings,
    company_credibility: credibility,
    website_authenticity: authenticity,
    recommendations: Array.from(new Set(recommendations)).slice(0, 6)
  };
}
