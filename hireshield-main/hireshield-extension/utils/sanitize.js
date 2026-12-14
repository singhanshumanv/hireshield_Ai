/**
 * HireShield AI — Input Sanitization & Safe Extraction Utilities
 * Treats all webpage DOM text, attributes, and URLs as untrusted input.
 */
(function initSanitize(root) {
  'use strict';

  const ns = (root.HireShield = root.HireShield || {});

  const FREE_EMAIL_PROVIDERS = new Set([
    'gmail.com',
    'googlemail.com',
    'yahoo.com',
    'yahoo.co.in',
    'yahoo.co.uk',
    'outlook.com',
    'hotmail.com',
    'live.com',
    'msn.com',
    'icloud.com',
    'me.com',
    'proton.me',
    'protonmail.com',
    'aol.com',
    'zoho.com',
    'yandex.com',
    'mail.com',
    'gmx.com',
    'rediffmail.com'
  ]);

  const TWO_PART_PUBLIC_SUFFIXES = new Set([
    'co.uk', 'org.uk', 'ac.uk', 'co.in', 'org.in', 'net.in', 'ac.in',
    'com.au', 'net.au', 'org.au', 'co.nz', 'co.jp', 'com.br', 'com.sg',
    'co.za', 'com.mx', 'com.tr'
  ]);

  const UI_BOILERPLATE_LINES = new Set([
    'apply', 'apply now', 'easy apply', 'quick apply', 'save', 'save job',
    'share', 'show more', 'show less', 'read more', 'read less', 'see more',
    'report this job', 'report job', 'sign in', 'log in', 'register',
    'skip to main content', 'back to top', 'cookie policy', 'privacy policy'
  ]);

  function stripControlChars(str) {
    if (typeof str !== 'string') return '';
    // Remove ASCII control characters except tab, LF, CR
    return str.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/g, '');
  }

  function sanitizeText(value, maxLength = 2000) {
    if (value === null || value === undefined) return '';
    const cleaned = stripControlChars(String(value))
      .replace(/\s+/g, ' ')
      .trim();
    if (!cleaned) return '';
    return cleaned.length > maxLength ? `${cleaned.slice(0, maxLength - 1).trimEnd()}…` : cleaned;
  }

  function deduplicateLines(input, maxLines = 120) {
    const rawLines = Array.isArray(input)
      ? input
      : String(input || '').split(/\r?\n/);

    const seen = new Set();
    const result = [];

    for (const raw of rawLines) {
      const line = sanitizeText(raw, 1000);
      if (!line) continue;
      const normalized = line.toLowerCase();
      if (UI_BOILERPLATE_LINES.has(normalized)) continue;
      if (seen.has(normalized)) continue;
      seen.add(normalized);
      result.push(line);
      if (result.length >= maxLines) break;
    }

    return result.join('\n');
  }

  function sanitizeMultilineText(value, maxLength = 6000) {
    if (value === null || value === undefined) return '';
    const stripped = stripControlChars(String(value))
      .replace(/\t+/g, ' ')
      .replace(/[ ]{2,}/g, ' ');
    const deduped = deduplicateLines(stripped);
    if (!deduped) return '';
    return deduped.length > maxLength ? `${deduped.slice(0, maxLength - 1).trimEnd()}…` : deduped;
  }

  function sanitizeUrl(rawUrl, baseUrl) {
    if (typeof rawUrl !== 'string') return null;
    const trimmed = stripControlChars(rawUrl).trim();
    if (!trimmed || trimmed === '#' || trimmed.startsWith('#')) return null;

    const lower = trimmed.toLowerCase();
    if (
      lower.startsWith('javascript:') ||
      lower.startsWith('data:') ||
      lower.startsWith('vbscript:') ||
      lower.startsWith('file:')
    ) {
      return null;
    }

    try {
      const parsed = baseUrl ? new URL(trimmed, baseUrl) : new URL(trimmed);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        return null;
      }
      return parsed.href;
    } catch {
      return null;
    }
  }

  function extractDomain(url) {
    if (!url || typeof url !== 'string') return null;
    try {
      const parsed = url.includes('://') ? new URL(url) : new URL(`https://${url}`);
      return parsed.hostname.toLowerCase().replace(/^www\./, '');
    } catch {
      return null;
    }
  }

  function getRegistrableDomain(hostnameOrUrl) {
    const host = extractDomain(hostnameOrUrl);
    if (!host) return null;
    const parts = host.split('.').filter(Boolean);
    if (parts.length <= 2) return host;
    const lastTwo = parts.slice(-2).join('.');
    if (TWO_PART_PUBLIC_SUFFIXES.has(lastTwo) && parts.length >= 3) {
      return parts.slice(-3).join('.');
    }
    return lastTwo;
  }

  function isFreeEmailProvider(email) {
    if (typeof email !== 'string' || !email.includes('@')) return false;
    const domain = email.split('@')[1]?.trim().toLowerCase();
    return Boolean(domain && FREE_EMAIL_PROVIDERS.has(domain));
  }

  function extractEmails(text) {
    if (typeof text !== 'string' || !text) return [];
    const matches = text.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,12}/g) || [];
    const seen = new Set();
    const valid = [];
    for (const match of matches) {
      const email = match.toLowerCase();
      if (/\.(png|jpg|jpeg|gif|svg|webp|css|js)$/i.test(email)) continue;
      if (!seen.has(email)) {
        seen.add(email);
        valid.push(email);
      }
      if (valid.length >= 10) break;
    }
    return valid;
  }

  function extractPhones(text) {
    if (typeof text !== 'string' || !text) return [];
    const matches = text.match(/(?:\+?\d{1,3}[\s.-]?)?(?:\(?\d{3,5}\)?[\s.-]?)?\d{3,5}[\s.-]?\d{4}/g) || [];
    const seen = new Set();
    const phones = [];
    for (const m of matches) {
      const digits = m.replace(/\D/g, '');
      if (digits.length < 10 || digits.length > 14) continue;
      // Avoid year ranges or salary numbers like 20242025 or 1000000000
      if (/^(19|20)\d{2}(19|20)\d{2}$/.test(digits)) continue;
      if (/^0+$/.test(digits)) continue;
      const clean = sanitizeText(m, 30);
      if (!seen.has(digits)) {
        seen.add(digits);
        phones.push(clean);
      }
      if (phones.length >= 6) break;
    }
    return phones;
  }

  function extractMessagingContacts(doc, text) {
    const channels = new Set();
    const links = doc && typeof doc.querySelectorAll === 'function'
      ? Array.from(doc.querySelectorAll('a[href]'))
      : [];

    for (const a of links) {
      const href = String(a.getAttribute('href') || '').trim();
      const lower = href.toLowerCase();
      if (lower.includes('wa.me/') || lower.includes('api.whatsapp.com') || lower.includes('chat.whatsapp.com')) {
        channels.add(`WhatsApp link: ${sanitizeUrl(href, doc?.location?.href) || 'whatsapp-link'}`);
      } else if (lower.includes('t.me/') || lower.includes('telegram.me/')) {
        channels.add(`Telegram link: ${sanitizeUrl(href, doc?.location?.href) || 'telegram-link'}`);
      }
    }

    if (typeof text === 'string') {
      const tgMatch = text.match(/(?:telegram|t\.me)\s*(?:id|handle|:|at|@)?\s*(@[a-zA-Z0-9_]{4,32}|t\.me\/[a-zA-Z0-9_]{4,32})/gi);
      if (tgMatch) {
        tgMatch.slice(0, 3).forEach((m) => channels.add(sanitizeText(m, 80)));
      }
      const waMatch = text.match(/wa\.me\/\d{7,15}/gi);
      if (waMatch) {
        waMatch.slice(0, 3).forEach((m) => channels.add(`WhatsApp: ${sanitizeText(m, 60)}`));
      }
    }

    return Array.from(channels);
  }

  function safeQueryText(rootNode, selectors, maxLength = 400) {
    if (!rootNode || typeof rootNode.querySelector !== 'function') return '';
    for (const sel of selectors) {
      try {
        const el = rootNode.querySelector(sel);
        if (el) {
          const text = sanitizeText(el.innerText ?? el.textContent ?? '', maxLength);
          if (text) return text;
        }
      } catch {
        // Ignore invalid selector in non-standard DOM shims
      }
    }
    return '';
  }

  function safeQueryMultiline(rootNode, selectors, maxLength = 6000) {
    if (!rootNode || typeof rootNode.querySelector !== 'function') return '';
    for (const sel of selectors) {
      try {
        const el = rootNode.querySelector(sel);
        if (el) {
          const text = sanitizeMultilineText(el.innerText ?? el.textContent ?? '', maxLength);
          if (text) return text;
        }
      } catch {
        // Ignore invalid selector
      }
    }
    return '';
  }

  function safeQueryAttr(rootNode, selectors, attr, maxLength = 500) {
    if (!rootNode || typeof rootNode.querySelector !== 'function') return '';
    for (const sel of selectors) {
      try {
        const el = rootNode.querySelector(sel);
        if (el && typeof el.getAttribute === 'function') {
          const val = el.getAttribute(attr);
          if (val) return sanitizeText(val, maxLength);
        }
      } catch {
        // Ignore
      }
    }
    return '';
  }

  function safeJsonParse(raw) {
    if (typeof raw !== 'string' || !raw.trim()) return null;
    try {
      return JSON.parse(raw);
    } catch {
      return null;
    }
  }

  const api = {
    FREE_EMAIL_PROVIDERS,
    sanitizeText,
    sanitizeMultilineText,
    deduplicateLines,
    sanitizeUrl,
    extractDomain,
    getRegistrableDomain,
    isFreeEmailProvider,
    extractEmails,
    extractPhones,
    extractMessagingContacts,
    safeQueryText,
    safeQueryMultiline,
    safeQueryAttr,
    safeJsonParse
  };

  ns.utils = api;

  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : self);
