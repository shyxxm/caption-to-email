(function(root){
'use strict';
// Caption → event-email field extraction for the Amriteswari Society templates.
//
// Deterministic by design: every value either comes out of the caption verbatim,
// is a normalised form of something in the caption, or is assembled from facts
// found in the caption. Nothing is invented. A field the caption does not
// mention stays empty and is flagged for the volunteer to fill.
//
// Output feeds straight into EmailBuilder.buildEmail(theme, content).

// ===========================================================================
// REFERENCE DATA — edit this block as new venues, terms and occasions appear.
// ===========================================================================

const VENUES = {
  'ma centre': 'MA Centre, 3 Hindoo Road, Singapore',
  'ma center': 'MA Centre, 3 Hindoo Road, Singapore',
  'm.a. centre': 'MA Centre, 3 Hindoo Road, Singapore',
  'm.a. center': 'MA Centre, 3 Hindoo Road, Singapore',
  'hindoo road': 'MA Centre, 3 Hindoo Road, Singapore',
  'hindoo rd': 'MA Centre, 3 Hindoo Road, Singapore'
  // add satellite venues as they appear
};

// The only values that never change, per the handoff note.
const SOCIAL = {
  facebook:  'https://www.facebook.com/amriteswarisociety',
  instagram: 'https://www.instagram.com/ammasingapore/',
  youtube:   'https://www.youtube.com/@AmmaSingapore',
  website:   'https://www.amriteswari.org'
};

// Every event this Society runs is in Singapore, so a bare time is rendered
// with the house timezone. Set to '' to print times exactly as written.
const TIMEZONE = 'SGT';
const PARSER_VERSION = '2026-10-07-sectioned-captions-v9';

// Applied to prose fields after extraction, so a volunteer's misspelling is
// corrected either way. Longest / most specific patterns first.
const GLOSSARY = [
  { re: /\bs(?:ri|rī)\s+lalit(?:a|ā)\s+tri(?:s|ś)h?at(?:i|ī)\b/gi, to: 'Śrī Lalitā Triśatī' },
  { re: /\bguru\s+p(?:u|ū|oo)r(?:n|ṇ)(?:i|ī)m(?:a|ā)\b/gi,         to: 'Guru Pūrṇimā' },
  { re: /\bguru\s+stotram\b/gi,                                     to: 'Guru Stotram' },
  { re: /\bamrita\s+kuteeram\b/gi,                                  to: 'Amrita Kuteeram' },
  { re: /\bk(?:r|ṛ|ri|r̥)(?:s|ṣ|sh)h?(?:n|ṇ)(?:a|ā)\s+jayant(?:i|ī)\b/gi, to: 'Krishna Jayanti' },
  { re: /\bjanm(?:a|ā)(?:s|ṣ)h?t(?:a|ā)m(?:i|ī)\b/gi,               to: 'Janmāṣṭamī' },
  { re: /\ba(?:s|ṣ)h?(?:t|ṭ)(?:o|ō)tt(?:a|ā)ram\b/gi,               to: 'Aṣṭōttaram' },
  { re: /\bnavar(?:a|ā)t(?:h)?r(?:i|ī)\b/gi,                        to: 'Navarātri' },
  { re: /\bk(?:a|ā)r(?:t|th)h?(?:i|ī)k(?:a|ā)\b/gi,                 to: 'Kārtikā' },
  { re: /\btri(?:s|ś)h?at(?:i|ī)\b/gi,                              to: 'Triśatī' },
  { re: /\bp(?:u|ū|oo)r(?:n|ṇ)(?:i|ī)m(?:a|ā)\b/gi,                 to: 'Pūrṇimā' },
  { re: /\ba{1,2}r(?:a|ā)t(?:h)?(?:i|ī)\b/gi,                       to: 'Ārati' },
  { re: /\bp(?:u|ū|oo)j(?:a|ā)\b/gi,                                to: 'Pūjā' },
  { re: /\bpras(?:a|ā)d(?:am)?\b/gi,                                to: 'prasād' },
  { re: /\bdar(?:s|ś)h?an\b/gi,                                     to: 'darśan' },
  { re: /\bsat\s?sangh?\b/gi,                                       to: 'satsang' },
  { re: /\barch(?:a|ā)na\b/gi,                                      to: 'archana' },
  { re: /\bsev(?:a|ā)\b/gi,                                         to: 'seva' },
  { re: /\buri(?:y)?adi\b/gi,                                       to: 'Uriyadi' },
  { re: /\bdev(?:i|ī)\b/gi,                                         to: 'Devī' },
  { re: /\bdurg(?:a|ā)\b/gi,                                        to: 'Durgā' }
];

// Occasion → theme.id. Matched against the title first, then the whole caption,
// so "Śrī Lalitā Triśatī" inside a Kārtikā caption cannot drag the theme away.
const THEME_MAP = [
  { id: 'ruby-leaf',    re: /\bga(?:n|ṇ)(?:e|ē|esha|eśa|ēśa)|catur(?:t|th)(?:i|ī)|chatur(?:t|th)(?:i|ī)/i },
  { id: 'gurupurnima', re: /\bguru\s*p(?:u|ū|oo)r|p(?:u|ū|oo)r(?:n|ṇ)(?:i|ī)m/i },
  { id: 'krishna',     re: /\bkrishna|\bkṛṣṇa|janm(?:a|ā)(?:s|ṣ)|uri(?:y)?adi|gokul/i },
  { id: 'birthday',    re: /\bamma['’]?s\s+(?:\d+(?:st|nd|rd|th)\s+)?birthday|birthday\s+of\s+amma|amritavarsham|amma\s+jayanti/i },
  { id: 'devi',        re: /\bnavar(?:a|ā)t|\bdev(?:i|ī)\b|\bdurg(?:a|ā)\b|saraswat/i },
  { id: 'onam',        re: /\bonam|vishu|thiruvonam|kerala\s+new\s+year/i },
  { id: 'karthika',    re: /\bk(?:a|ā)r(?:t|th)h?(?:i|ī)k/i }
];

const FALLBACK_THEME = 'karthika';

// The five emails that go out around one event. `re` detects the role from the
// caption's own words; `eyebrow`/`ctaLabel` apply when the volunteer picks a
// role by hand in the UI.
const VARIANTS = [
  { id: 'last-call',    name: 'Last call',    re: /\blast\s+call|closing\s+soon|final\s+(?:call|reminder)|registration\s+clos/i,
    eyebrow: 'Last call · Registration closing', ctaLabel: 'Register now' },
  { id: 'today',        name: 'Today / live', re: /\btoday\b|\btonight\b|happening\s+now|starting\s+(?:now|shortly)/i,
    eyebrow: 'Today', ctaLabel: 'Watch live' },
  { id: 'thank-you',    name: 'Thank you',    re: /\bthank\s+you\b|\bwith\s+gratitude\b|\bwe\s+are\s+grateful\b|photos?\s+from\s+/i,
    eyebrow: 'With gratitude', ctaLabel: 'See the photos' },
  { id: 'reminder',     name: 'Reminder',     re: /\breminder\b|\bdon'?t\s+forget\b|\bjust\s+a\s+note\b/i,
    eyebrow: 'A reminder', ctaLabel: 'Register' },
  { id: 'announcement', name: 'Announcement', re: null,
    eyebrow: '', ctaLabel: 'Register' }
];

const NOTICE_RE = /\b(?:annual\s+general\s+meeting|agm|constitution|attached\s+notice|notice)\b/i;

// Naming any of these marks a passage as the programme — para2. Deliberately
// excludes a bare "Pūjā", which is part of almost every occasion name and would
// otherwise make the opening invitation look like the programme.
const RITUALS = /a(?:s|ṣ)h?(?:t|ṭ)(?:o|ō)tt|tri(?:s|ś)h?at|bhajan|a{1,2}r(?:a|ā)t(?:h)?(?:i|ī)|archana|stotram|satsang|dar(?:s|ś)h?an|uri(?:y)?adi|abhishek|homa|havan|h(?:o|ō)mam|pada\s+p|p(?:a|ā)duka|prasād|prasad|meditat|chant|kirtan|\bpotluck\b|\bannad|\bhoman\b/i;

// A closing ask or a contact line becomes the fine print under the button.
const ASK_RE = /\bregist|\brsvp\b|\blet\s+us\s+know\b|\ball\s+are\s+welcome\b|\bopen\s+to\s+all\b|\bdo\s+come\b|\bplease\s+(?:register|let|join|come|bring)\b|\bno\s+charge\b/i;
const PHONE_RE = /\b([689]\d{3})\s?(\d{4})\b/;

// ===========================================================================
// Small helpers
// ===========================================================================

const MONTHS = ['january','february','march','april','may','june','july',
                'august','september','october','november','december'];
const WEEKDAYS = ['sunday','monday','tuesday','wednesday','thursday','friday','saturday'];

const MONTH_RE = '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t)?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
const WEEKDAY_RE = '(sun|mon|tues?|wed(?:nes)?|thur?s?|fri|sat(?:ur)?)(?:day)?';

// Emoji, variation selectors, ZWJ and regional indicators. Deliberately leaves
// ·, — and every Latin letter with diacritics alone.
const EMOJI_RE = /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{FE00}-\u{FE0F}\u{200D}\u{20E3}\u{1F1E6}-\u{1F1FF}\u{2190}-\u{21FF}\u{2900}-\u{297F}]/gu;

const MARKERS = [
  { kind: 'date',   re: /[\u{1F4C5}\u{1F5D3}\u{1F4C6}]/u },
  { kind: 'time',   re: /[\u{1F550}-\u{1F567}\u{23F0}\u{231A}\u{23F1}]/u },
  { kind: 'venue',  re: /[\u{1F4CD}\u{1F3E0}\u{1F3DB}\u{1F3E2}]/u },
  { kind: 'stream', re: /[\u{1F4BB}\u{1F4FA}\u{1F3A5}\u{1F4F9}\u{1F534}\u{1F5A5}\u{25B6}]/u },
  { kind: 'link',   re: /[\u{1F517}\u{1F4DD}\u{270D}\u{1F39F}\u{1F449}\u{2709}]/u }
];

function stripEmoji(s){ return s.replace(EMOJI_RE, ' ').replace(/\s{2,}/g, ' ').trim(); }

// WhatsApp / Instagram inline formatting: *bold*, _italic_, ~strike~.
function stripWaMarkup(s){
  return s.replace(/(^|\s)\*([^*\n]+)\*(?=$|[\s.,;:!?])/g, '$1$2')
          .replace(/(^|\s)_([^_\n]+)_(?=$|[\s.,;:!?])/g, '$1$2')
          .replace(/(^|\s)~([^~\n]+)~(?=$|[\s.,;:!?])/g, '$1$2');
}

function stripMarkdownLinks(s){
  return String(s || '').replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/gi, (all, label, url) => {
    return urlsEquivalent(label, url) ? url : label + ' ' + url;
  });
}

function stripListMarker(s){
  return String(s || '').replace(/^\s*(?:[-•]|\d+[.)])\s+/, '');
}

function urlsEquivalent(label, url){
  const clean = s => String(s || '').replace(/^https?:\/\//i, '').replace(/^www\./i, '').replace(/\/$/, '');
  return clean(label) === clean(url);
}

function markerOf(rawLine){
  for (const m of MARKERS) if (m.re.test(rawLine)) return m.kind;
  return null;
}

const SMALL_WORDS = /^(a|an|and|as|at|by|for|in|of|on|or|the|to|with)$/;

function titleCase(s){
  return s.toLowerCase().split(/(\s+|-)/).map((w, i) => {
    if (/^(\s+|-)$/.test(w)) return w;
    if (i > 0 && SMALL_WORDS.test(w)) return w;
    return w.charAt(0).toUpperCase() + w.slice(1);
  }).join('');
}

// Only reshape when the writer shouted the whole line.
function deShout(s){
  const letters = s.replace(/[^\p{L}]/gu, '');
  if (letters.length >= 3 && letters === letters.toUpperCase()) return titleCase(s);
  return s;
}

function applyGlossary(s){
  if (!s) return s;
  let out = s;
  for (const g of GLOSSARY) out = out.replace(g.re, g.to);
  return out;
}

function tidy(s){
  return String(s == null ? '' : s)
    .replace(/&(?:#x20|nbsp);?/gi, ' ')
    .replace(/\s+/g, ' ')
    .replace(/\s+([.,;:])/g, '$1')
    .trim();
}

// A caption line often ends in a colon because the detail block follows it.
// As body copy it wants a full stop.
function asProse(s){
  return tidy(s).replace(/\s*:$/, PARTICIPATION_RE.test(tidy(s)) ? ':' : '.').replace(/\s*[–—-]$/, '');
}

function asBodyBlock(s){
  return String(s || '').includes('\n')
    ? String(s).split(/\n+/).map(asProse).filter(Boolean).join('\n')
    : asProse(s);
}

function escapeRe(s){ return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
function dropTrailingPunct(url){ return url.replace(/[.,;:!?)\]}>"'’”]+$/, ''); }
function ymd(d){ return d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate(); }

function monthIndex(token){
  const t = token.toLowerCase().slice(0, 3);
  return MONTHS.findIndex(m => m.slice(0, 3) === t);
}

function weekdayIndex(token){
  const t = token.toLowerCase().replace(/[^a-z]/g, '').slice(0, 3);
  return WEEKDAYS.findIndex(w => w.startsWith(t));
}

function formatDate(d){
  return titleCase(WEEKDAYS[d.getDay()]) + ', ' + d.getDate() + ' ' +
         titleCase(MONTHS[d.getMonth()]) + ' ' + d.getFullYear();
}

// Sentence split that keeps the terminator with its sentence.
function sentencesOf(text){
  const AM = '__AM__';
  const PM = '__PM__';
  return String(text || '')
    .replace(/a\.m\./gi, AM)
    .replace(/p\.m\./gi, PM)
    .split(/(?<=[.!?])\s+/)
    .map(s => s.replace(new RegExp(AM, 'g'), 'a.m.').replace(new RegExp(PM, 'g'), 'p.m.').trim())
    .filter(Boolean);
}

// ===========================================================================
// Stage 1a — line classification
// ===========================================================================

const URL_RE_SRC = '\\b(?:https?:\\/\\/|www\\.)[^\\s<>"\'\\]\\)]+|\\b(?:bit\\.ly|tinyurl\\.com|forms\\.gle|form\\.jotform\\.com|jotform\\.com|youtu\\.be|youtube\\.com|linktr\\.ee|t\\.ly)\\/[^\\s<>"\'\\]\\)]*';

function urlsIn(text){
  const out = [];
  const re = new RegExp(URL_RE_SRC, 'gi');
  let m;
  while ((m = re.exec(text)) !== null) out.push(dropTrailingPunct(m[0]));
  return out;
}

// A short line that is nothing but date / time / venue tokens is a detail line,
// even without an emoji in front of it (Example C's "29 July, 7pm, MA Centre").
// A line with neither a number nor a known venue in it cannot be one, which is
// what keeps a short title like "Guru Purnima" out of this bucket.
function looksLikeDetailLine(text){
  if (AGENDA_ENTRY_RE.test(text) || DATE_AGENDA_RE.test(text)) return false;
  if (text.length > 70) return false;
  const lower = text.toLowerCase();
  const hasVenue = Object.keys(VENUES).some(k => lower.includes(k));
  if (!/\d/.test(text) && !hasVenue) return false;
  let t = ' ' + text + ' ';
  t = t.replace(new RegExp('\\b' + WEEKDAY_RE + '\\b', 'gi'), ' ');
  t = t.replace(new RegExp('\\b\\d{1,2}(?:st|nd|rd|th)?\\s+' + MONTH_RE + '\\b', 'gi'), ' ');
  t = t.replace(new RegExp('\\b' + MONTH_RE + '\\s+\\d{1,2}(?:st|nd|rd|th)?\\b', 'gi'), ' ');
  t = t.replace(/\b\d{1,2}[.:h]?\d{0,2}\s*(?:a\.?\s?m\.?|p\.?\s?m\.?)?\b/gi, ' ');
  t = t.replace(/\b\d{2,4}\b/g, ' ');
  for (const key of Object.keys(VENUES)) t = t.replace(new RegExp(escapeRe(key), 'gi'), ' ');
  t = t.replace(/\b(venue|location|where|when|date|time|sgt|singapore|road|rd|street|st|at|on|onwards)\b/gi, ' ');
  return t.replace(/[^\p{L}\p{N}]/gu, '').length < 12;
}

function classify(raw){
  const lines = raw.replace(/\r\n?/g, '\n').normalize('NFC').replace(/[\u200B\u2060\uFEFF]/g, '').split('\n');
  return lines.map(rawLine => {
    const marker = markerOf(rawLine);
    const plain = stripMarkdownLinks(stripWaMarkup(stripEmoji(rawLine)));
    const bullet = /^\s*(?:[-•]|\d+[.)])\s+/.test(plain);
    const text = tidy(stripListMarker(plain));
    let kind = 'para';

    if (!text) kind = 'blank';
    else if (/^#[\p{L}\d_]/u.test(text)) kind = 'hashtags';
    else if (/^@[\p{L}\d_.]+$/u.test(text) || /^link in bio$/i.test(text)) kind = 'noise';
    else if (marker) kind = 'marked-' + marker;
    else if (/^(watch\s+live|live\s?stream(?:ing)?|online)\s*:?\s*$/i.test(text)) kind = 'marked-stream';

    return { raw: rawLine, text, marker, kind, bullet, urls: urlsIn(text) };
  });
}

// ===========================================================================
// Stage 1b — dates
// ===========================================================================

function findDate(caption, lines, today){
  const marked = lines.filter(l => l.kind === 'marked-date').map(l => l.text).join(' ');
  const haystacks = marked ? [marked, caption] : [caption];
  const warnings = [];

  const wdHit = new RegExp('\\b' + WEEKDAY_RE + '\\b', 'i').exec(marked || caption);
  const namedWeekday = wdHit ? weekdayIndex(wdHit[1]) : null;

  // Date ranges describe the event span; a later milestone keeps its own
  // weekday in the body and must not lend it to the start of the event.
  const ranges = [...(marked || caption).matchAll(new RegExp('\\b(\\d{1,2})\\s*[–—-]\\s*(\\d{1,2})\\s+' + MONTH_RE + '\\b(?:\\s+(\\d{4}))?', 'gi'))];
  if (ranges.length){
    const first = ranges[0];
    const last = ranges[ranges.length - 1];
    const start = finish(+first[1], monthIndex(first[3]), first[4] ? +first[4] : null, null, 0.95);
    const endYear = last[4] ? +last[4] : +(start.iso || '').slice(0, 4);
    const end = new Date(endYear, monthIndex(last[3]), +last[2]);
    if (start.iso && +first[1] <= +first[2] && +last[2] <= 31 && !isNaN(end.getTime())){
      start.date = first[3].slice(0, 3).toLowerCase() === last[3].slice(0, 3).toLowerCase()
        ? first[1] + '–' + last[2] + ' ' + start.monthName + ' ' + endYear
        : first[1] + ' ' + start.monthName + ' – ' + last[2] + ' ' + titleCase(MONTHS[end.getMonth()]) + ' ' + endYear;
      start.weekday = '';
      start.range = true;
      return start;
    }
  }

  for (const hay of haystacks){
    // 6 August 2026 · 10th July · Thursday, 6 Aug 2026
    let m = new RegExp('(?:\\b' + WEEKDAY_RE + '\\b[,\\s]+)?\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+' +
                       MONTH_RE + '\\.?,?\\s*(\\d{4})?', 'i').exec(hay);
    if (m) return finish(+m[2], monthIndex(m[3]), m[4] ? +m[4] : null,
                         m[1] ? weekdayIndex(m[1]) : namedWeekday, 0.95);

    // August 6, 2026 · Aug 6
    m = new RegExp('(?:\\b' + WEEKDAY_RE + '\\b[,\\s]+)?\\b' + MONTH_RE +
                   '\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s*(\\d{4})?', 'i').exec(hay);
    if (m) return finish(+m[3], monthIndex(m[2]), m[4] ? +m[4] : null,
                         m[1] ? weekdayIndex(m[1]) : namedWeekday, 0.95);

    // 6/8 or 6/8/2026 — Singapore order, day first.
    m = /\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/.exec(hay);
    if (m){
      let yr = m[3] ? +m[3] : null;
      if (yr && yr < 100) yr += 2000;
      return finish(+m[1], +m[2] - 1, yr, namedWeekday, 0.8);
    }
  }

  // Relative forms.
  if (/\b(today|tonight)\b/i.test(caption)) return resolved(new Date(today), namedWeekday, 0.7, false);
  if (/\btomorrow\b/i.test(caption)){
    const d = new Date(today); d.setDate(d.getDate() + 1);
    return resolved(d, namedWeekday, 0.7, false);
  }

  // A weekday names the date only when the caption points at it — "this Thursday",
  // or a weekday paired with a day number. A weekday sitting in ordinary prose is
  // not a date and must not become one: WEEKDAY_RE makes the "day" suffix optional,
  // so "as we sat together", "the sun of wisdom" and "they wed in the temple" would
  // otherwise each set the date, resolved against whatever today happens to be.
  const relWd = new RegExp('\\b(this|next|coming)\\s+' + WEEKDAY_RE + '\\b', 'i').exec(caption);
  const dom = /\bthe\s+(\d{1,2})(?:st|nd|rd|th)\b/i.exec(caption);
  const bareWd = (!relWd && dom) ? new RegExp('\\b' + WEEKDAY_RE + '\\b', 'i').exec(caption) : null;
  const hit = relWd || bareWd;
  if (hit){
    const idx = weekdayIndex(relWd ? hit[2] : hit[1]);
    if (idx >= 0){
      const d = new Date(today);
      let delta = (idx - d.getDay() + 7) % 7;
      if (delta === 0 && relWd && /^next$/i.test(relWd[1])) delta = 7;
      d.setDate(d.getDate() + delta);

      // A day-of-month mentioned separately ("this Sunday the 16th") is a check.
      if (dom && +dom[1] !== d.getDate()){
        const probe = new Date(d);
        for (let i = 0; i < 12; i++){
          probe.setDate(probe.getDate() + 7);
          if (probe.getDate() === +dom[1]) return resolved(probe, idx, 0.55, true);
        }
      }
      return resolved(d, idx, dom ? 0.8 : 0.6, true);
    }
  }

  return empty();

  function empty(){ return { date: '', iso: '', confidence: 0, provenance: 'empty', warnings }; }

  function finish(day, mon, year, wdIdx, conf){
    if (mon < 0 || !day || day > 31) return empty();
    let yr = year;
    const derivedYear = !year;
    if (derivedYear){
      yr = today.getFullYear();
      if (ymd(new Date(yr, mon, day)) < ymd(today)) yr += 1;
    }
    return resolved(new Date(yr, mon, day), wdIdx, derivedYear ? conf - 0.1 : conf, derivedYear);
  }

  function resolved(d, wdIdx, conf, yearDerived){
    if (isNaN(d.getTime())) return empty();
    if (ymd(d) < ymd(today)){
      warnings.push({ code: 'DATE_IN_PAST', field: 'date',
        message: 'This date has already passed. Check the year, or whether this is last month’s caption.' });
    }
    if (wdIdx != null && wdIdx >= 0 && wdIdx !== d.getDay()){
      warnings.push({ code: 'WEEKDAY_MISMATCH', field: 'date',
        message: 'The caption says ' + titleCase(WEEKDAYS[wdIdx]) + ', but ' + d.getDate() + ' ' +
                 titleCase(MONTHS[d.getMonth()]) + ' ' + d.getFullYear() + ' is a ' +
                 titleCase(WEEKDAYS[d.getDay()]) + '. The date was used, not the weekday.' });
      conf = Math.min(conf, 0.5);
    }
    return {
      date: formatDate(d),
      iso: d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' +
           String(d.getDate()).padStart(2, '0'),
      day: d.getDate(),
      monthName: titleCase(MONTHS[d.getMonth()]),
      weekday: titleCase(WEEKDAYS[d.getDay()]),
      confidence: Math.max(0.3, conf),
      provenance: yearDerived ? 'caption-normalised' : 'caption',
      warnings
    };
  }
}

// ===========================================================================
// Stage 1c — times
// ===========================================================================

function oneTime(hh, mm, mer){
  let h = hh % 24;
  let suffix;
  if (mer){
    suffix = /^a/i.test(mer) ? 'a.m.' : 'p.m.';
    if (h > 12) h -= 12;
  } else {
    suffix = h >= 12 ? 'p.m.' : 'a.m.';
    if (h > 12) h -= 12;
    if (h === 0) h = 12;
  }
  return h + '.' + String(mm || 0).padStart(2, '0') + ' ' + suffix;
}

function findTime(caption, lines, summaryOnly){
  // The event's explicit summary takes precedence over individual agenda times.
  const summary = lines.filter(l => !AGENDA_ENTRY_RE.test(l.text) &&
    (l.kind === 'marked-time' || /^time\s*:/i.test(l.text)));
  if (summary.length && !summaryOnly){
    const result = findTime(summary.map(l => l.text).join('\n'),
      summary.map(l => Object.assign({}, l, { kind: 'marked-time' })), true);
    if (result.time) return result;
  }
  const programmeRanges = lines
    .filter(l => PROGRAMME_HEADING_RE.test(l.text))
    .map(l => {
      const label = tidy(l.text.replace(/\s*:\s*.*$/, '')).replace(/\s+Programme$/i, '');
      const RE = /\b(\d{1,2})(?:[.:h](\d{2}))?\s*(a\.?\s?m\.?|p\.?\s?m\.?)\b|\b(\d{1,2}):(\d{2})\b/gi;
      const hits = [];
      let m;
      while ((m = RE.exec(l.text)) !== null){
        if (m[3]) hits.push({ h: +m[1], mm: m[2] ? +m[2] : 0, mer: m[3].replace(/[\s.]/g, '') });
        else if (m[5] != null) hits.push({ h: +m[4], mm: +m[5], mer: null });
      }
      if (hits.length < 2) return '';
      return titleCase(label || 'Programme') + ': ' +
        oneTime(hits[0].h, hits[0].mm, hits[0].mer) + ' – ' +
        oneTime(hits[1].h, hits[1].mm, hits[1].mer);
    })
    .filter(Boolean);
  if (programmeRanges.length > 1){
    const bare = programmeRanges.join('; ');
    const tz = TIMEZONE ? ' (' + TIMEZONE + ')' : '';
    return { time: bare + tz, bare, confidence: 0.9, provenance: 'caption-normalised' };
  }

  // Separate agenda entries are start times, not a continuous time range.
  const starts = lines.map(l => AGENDA_ENTRY_RE.exec(l.text)).filter(Boolean);
  if (starts.length > 1){
    const bare = starts.map(m => oneTime(+m[1], +(m[2] || 0), m[3].replace(/\./g, ''))).join('; ');
    return { time: bare + (TIMEZONE ? ' (' + TIMEZONE + ')' : ''), bare,
             confidence: 0.95, provenance: 'caption-normalised' };
  }

  const marked = lines.filter(l => l.kind === 'marked-time').map(l => l.text).join(' ');
  const source = marked || caption;
  const clock = !!marked;

  const RE = /\b(\d{1,2})(?:[.:h](\d{2}))?\s*(a\.?\s?m\.?|p\.?\s?m\.?)\b|\b(\d{1,2}):(\d{2})\b|\b(\d{1,2})\s*o'?\s?clock\b/gi;
  const hits = [];
  let m;
  while ((m = RE.exec(source)) !== null){
    if (m[3]) hits.push({ h: +m[1], mm: m[2] ? +m[2] : 0, mer: m[3].replace(/[\s.]/g, ''), at: m.index });
    else if (m[5] != null) hits.push({ h: +m[4], mm: +m[5], mer: null, at: m.index });
    else if (m[6] != null) hits.push({ h: +m[6], mm: 0, mer: null, at: m.index });
  }

  // A bare "7.00" is a time only on an explicit clock line.
  if (!hits.length && clock){
    const bare = /\b(\d{1,2})[.:](\d{2})\b|\b(\d{1,2})\b/.exec(marked);
    if (bare){
      const h = bare[1] != null ? +bare[1] : +bare[3];
      if (h >= 1 && h <= 23) hits.push({ h, mm: bare[2] != null ? +bare[2] : 0, mer: h >= 6 && h <= 11 ? 'pm' : null, at: 0 });
    }
  }

  if (!hits.length) return { time: '', bare: '', confidence: 0, provenance: 'empty' };

  const tz = TIMEZONE ? ' (' + TIMEZONE + ')' : '';
  const first = oneTime(hits[0].h, hits[0].mm, hits[0].mer);

  // Two times joined by a dash or "to" is a range.
  if (hits.length > 1 && /(?:-|–|—|\bto\b|\btill\b|\buntil\b)/i.test(source.slice(hits[0].at, hits[1].at))){
    const second = oneTime(hits[1].h, hits[1].mm, hits[1].mer);
    return { time: first + ' – ' + second + tz, bare: first + ' – ' + second,
             confidence: clock ? 0.9 : 0.8, provenance: 'caption-normalised' };
  }

  const onward = /\bonwards?\b/i.exec(source);
  const bare = first + (onward ? ' ' + onward[0].toLowerCase() : '');
  return { time: bare + tz, bare,
           confidence: clock ? 1 : 0.85, provenance: 'caption-normalised' };
}

// ===========================================================================
// Stage 1d — links, phone, venue
// ===========================================================================

function findLinks(lines){
  const found = [];
  lines.forEach((l, i) => l.urls.forEach(url => found.push({ url, lineIndex: i, marker: l.marker })));

  // Context for a bare link on its own line is the line above it.
  const contextFor = i => {
    const parts = [lines[i].text];
    for (let k = i - 1; k >= 0 && k >= i - 2; k--){
      if (lines[k].kind === 'blank') continue;
      parts.push(lines[k].text);
      if (lines[k].text.length > 4) break;
    }
    return parts.join(' ');
  };

  const REGISTER = /\bregist(?:er|ration)|\brsvp\b|\bsign\s?up\b|\bbook\b|\bform\b|\benrol/i;
  const STREAM = /\blive\s?stream|\bwatch\s+live\b|\bstream\b|\blive\b|\bonline\b|\bzoom\b/i;
  const abs = u => (/^https?:/i.test(u) ? u : 'https://' + u);

  let ctaUrl = '', streamUrl = '', ctaConfidence = 0, streamConfidence = 0;
  const extras = [];

  for (const f of found){
    const ctx = contextFor(f.lineIndex);
    const isYouTube = /youtu\.?be|youtube\.com/i.test(f.url);
    const isSocial = /facebook\.com|instagram\.com/i.test(f.url);
    const isForm = /jotform|forms\.gle|bit\.ly|tinyurl|t\.ly|linktr/i.test(f.url);

    if (isSocial) continue;                        // the footer already owns these

    if (!streamUrl && (isYouTube || f.marker === 'stream' || (STREAM.test(ctx) && !REGISTER.test(ctx)))){
      streamUrl = abs(f.url);
      streamConfidence = (f.marker === 'stream' || isYouTube) ? 1 : 0.7;
      continue;
    }
    if (!ctaUrl && (isForm || f.marker === 'link' || REGISTER.test(ctx))){
      ctaUrl = abs(f.url);
      ctaConfidence = (f.marker === 'link' || REGISTER.test(ctx)) ? 1 : 0.75;
      continue;
    }
    extras.push(f.url);
  }

  // One unclaimed link and nothing else — treat it as the call to action.
  if (!ctaUrl && !streamUrl && extras.length === 1){
    ctaUrl = abs(extras[0]);
    ctaConfidence = 0.5;
    extras.length = 0;
  }

  const streamLabel = streamUrl
    ? streamUrl.replace(/^https?:\/\//i, '').replace(/^www\./i, '').replace(/\/live\/?$/i, '').replace(/\/$/, '')
    : '';

  return { ctaUrl, ctaConfidence, streamUrl, streamLabel, streamConfidence, extras };
}

function findVenue(lines, caption){
  const marked = lines.filter(l => l.kind === 'marked-venue');
  // Keep a supplied full address (including its postal code); the lookup is
  // useful for shorthand, but must not replace more specific caption details.
  const fullAddress = marked.find(l => /\b\d{6}\b|#\d+-\d+/.test(l.text));
  if (fullAddress) return { venue: tidy(fullAddress.text.replace(/^(venue|location|where)\s*[:\-–]\s*/i, '')),
    confidence: 1, provenance: 'caption' };
  const probe = (marked.length ? marked.map(l => l.text).join(' ') : caption).toLowerCase();

  for (const key of Object.keys(VENUES)){
    if (probe.includes(key)) return { venue: VENUES[key], confidence: 1, provenance: 'lookup' };
  }
  // A marked venue line absent from the table is still the caption's own words.
  if (marked.length){
    const own = tidy(marked[0].text.replace(/^(venue|location|where)\s*[:\-–]\s*/i, ''));
    if (own) return { venue: own, confidence: 0.6, provenance: 'caption' };
  }
  return { venue: '', confidence: 0, provenance: 'empty' };
}

// ===========================================================================
// Stage 1e — quote (extracted, never generated)
// ===========================================================================

const ATTRIB_RE = /\b(?:as\s+)?(amma|mata\s+amritanandamayi(?:\s+devi)?|ammachi)\s+(?:reminds?\s+us|says?|said|tells?\s+us|teaches?|writes?|has\s+said)\b/i;
const QUOTE_CREDIT_RE = /^\s*\\?[~—–-]\s*(Amma|Ammachi|Mata\s+Amritanandamayi(?:\s+Devi)?)\s*[.,]?\s*$/i;

function findQuote(lines){
  for (let i = 0; i < lines.length; i++){
    const l = lines[i];
    if (l.kind === 'blank') continue;
    // Keep a verse and its adjacent translation together in their body context.
    const standaloneQuote = text => /^[“"][^”"]+[”"]$/.test(text);
    if (standaloneQuote(l.text) && [lines[i - 1], lines[i + 1]].some(n => n && standaloneQuote(n.text))) continue;
    const m = /[“"]([^”"]{25,600})[”"]/.exec(l.text) || /[‘']([^’']{40,600})[’']/.exec(l.text);
    if (!m) continue;
    const attrib = ATTRIB_RE.exec(l.text.slice(0, m.index)) || ATTRIB_RE.exec(l.text);
    const following = lines.findIndex((n, k) => k > i && n.kind !== 'blank');
    const inlineCredit = QUOTE_CREDIT_RE.exec(l.text.slice(m.index + m[0].length));
    const nextCredit = following >= 0 && QUOTE_CREDIT_RE.exec(
      tidy(stripWaMarkup(stripEmoji(lines[following].raw))));
    const credit = inlineCredit || nextCredit;
    const attributed = !!(attrib || credit);
    return {
      quote: tidy(m[1]),
      quoteAttr: attrib ? 'Amma' : credit ? credit[1] : '',
      lineIndex: i,
      attributionLineIndex: !inlineCredit && nextCredit ? following : -1,
      confidence: attributed ? 1 : 0.7,
      provenance: 'caption',
      attributed
    };
  }
  return { quote: '', quoteAttr: '', lineIndex: -1, confidence: 0, provenance: 'empty', attributed: false };
}

// ===========================================================================
// Stage 1f — title, greeting, signoff, paragraphs
// ===========================================================================

const GREETING_RE = /^(dear|blessed\s+self|namaste|hari\s+om|om\s+namah|beloved|greetings)\b[^.!?]{0,40}[,:]?$/i;
const SACRED_GREETING_RE = /^(?:om|ōm)\s+nama/i;
const SACRED_GREETING_PREFIX_RE = /^((?:om|ōm)\s+nama(?:ḥ|h)\s+(?:śivāya|shivaya))[,.]?\s*/i;
const SIGNOFF_LEAD_RE = /^(with\s+love|(?:ever\s+)?in\s+amma['’]?s\s+(?:love|service)|in\s+(?:his|her)\s+(?:love|service)|lovingly|warm\s+regards|regards|yours\s+in\s+amma|thank\s+you)\s*[,.]?$/i;
const VARIANT_PREFIX_RE = /^(last\s+call|final\s+call|reminder|invitation|save\s+the\s+date|today|tonight|thank\s+you)\b\s*[!:–—-]*\s*/i;
const PARTICIPATION_RE = /^(in\s+person|online\s+via\s+livestream|online|livestream|in\s+absentia|simply\s+as\s+an\s+observer)\s*(?::|$)/i;
const PROGRAMME_HEADING_RE = /^(morning|afternoon|evening|full\s+day|day|main)?\s*program(?:me|)\s*:/i;
const CELEBRATIONS_HEADING_RE = /^navar(?:a|ā)tri\s+celebrations\s*:?$/i;
const DATE_AGENDA_RE = /^days?\s+\d+(?:\s*[–—-]\s*\d+)?\s*\|/i;
const AGENDA_ENTRY_RE = /^(\d{1,2})(?:[.:](\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)\s*[—–-]\s*\p{L}/iu;
const OBSERVER_RE = /^if\s+you\s+would\s+simply\s+like\s+to\s+sit\s+quietly/i;
const CLOSING_BODY_RE = /^(thank\s+you|we\s+(?:warmly\s+)?look\s+forward|looking\s+forward)\b/i;
const DEADLINE_RE = /\b(registration|rsvp|sign\s?up)\s+closes?\b/i;
const DETAIL_LEAD_RE = /\b(?:celebrat(?:e|ing)|held|taking\s+place)\b.*\bon\s*$/i;
const LINK_LEAD_RE = /\b(?:register|registration|rsvp|sign\s?up|livestream|watch\s+live|open\s+to\s+all)\b.*:\s*$/i;

function findTitle(lines, caption){
  for (let i = 0; i < lines.length; i++){
    const l = lines[i];
    if (l.kind === 'blank' || l.kind === 'hashtags' || l.kind === 'noise') continue;
    if (l.marker || l.urls.length) continue;
    if (GREETING_RE.test(l.text) || SACRED_GREETING_RE.test(l.text)) continue;
    if (looksLikeDetailLine(l.text)) continue;   // a bare "7pm, MA Centre" is not a title

    let text = l.text;
    const prefix = VARIANT_PREFIX_RE.exec(text);
    if (prefix && text.length > prefix[0].length + 2) text = text.slice(prefix[0].length);
    text = tidy(text.replace(/[!]+$/, ''));

    // A first line that is a whole sentence is prose, not a title.
    if (/[.!?]\s+\p{Lu}/u.test(text) || text.split(/\s+/).length > 9) break;
    if (!text) continue;
    return { title: applyGlossary(deShout(text)), confidence: 0.9, provenance: 'caption', lineIndex: i };
  }

  if (/\bannual\s+general\s+meeting\s*\(agm\)|\bagm\b/i.test(caption)){
    return { title: 'Annual General Meeting (AGM)', confidence: 0.85, provenance: 'caption-normalised', lineIndex: -1 };
  }

  // Prose caption: name the occasion from the theme keywords instead.
  for (const t of THEME_MAP){
    const m = t.re.exec(caption);
    if (!m) continue;
    const named = /^(\p{Lu}[\p{L}̀-ͯ]*(?:\s+\p{Lu}[\p{L}̀-ͯ]*){0,2})/u
      .exec(caption.slice(m.index, m.index + 48));
    if (named) return { title: applyGlossary(named[1]), confidence: 0.6, provenance: 'caption', lineIndex: -1 };
  }
  return { title: '', confidence: 0, provenance: 'empty', lineIndex: -1 };
}

function findGreeting(lines){
  let nonblank = 0;
  for (let i = 0; i < lines.length && nonblank < 6; i++){
    if (lines[i].kind === 'blank') continue;
    nonblank++;
    if (/^(?:(?:om|ōm)\s+[^.!?]+[.!?]\s*){2,}$/i.test(lines[i].text)){
      return { greeting: lines[i].text, confidence: 1, provenance: 'caption', lineIndex: i };
    }
    const sacred = SACRED_GREETING_PREFIX_RE.exec(lines[i].text);
    if (sacred){
      const rest = tidy(lines[i].text.slice(sacred[0].length));
      const nextGreetingIndex = lines.findIndex((l, k) => k > i && k < i + 5 && GREETING_RE.test(l.text));
      const nextGreeting = nextGreetingIndex >= 0
        ? '\n' + titleCase(lines[nextGreetingIndex].text.replace(/[,:]?$/, ','))
        : '';
      return { greeting: titleCase(sacred[1].replace(/[,:]?$/, ',')),
                 confidence: 1, provenance: 'caption', lineIndex: rest ? -1 : i,
                 extraLineIndex: nextGreetingIndex, suffix: nextGreeting };
    }
    if (GREETING_RE.test(lines[i].text)){
      const next = lines.findIndex((l, k) => k > i && l.kind !== 'blank');
      const sacredNext = next >= 0 && SACRED_GREETING_PREFIX_RE.exec(lines[next].text);
      return { greeting: titleCase(lines[i].text.replace(/[,:]?$/, ',')),
               confidence: 1, provenance: 'caption', lineIndex: i,
               suffix: sacredNext ? '\n' + sacredNext[0].trim() : '',
               extraLineIndex: sacredNext && !lines[next].text.slice(sacredNext[0].length).trim() ? next : -1 };
    }
  }
  return { greeting: '', confidence: 0, provenance: 'empty', lineIndex: -1 };
}

function stripLeadingSacredGreeting(text){
  return tidy(String(text || '').replace(SACRED_GREETING_PREFIX_RE, ''));
}

function findSignoff(lines){
  for (let i = lines.length - 1; i >= 0; i--){
    if (!SIGNOFF_LEAD_RE.test(lines[i].text)) continue;
    const pieces = [];
    for (let k = i + 1; k < lines.length; k++){
      if (lines[k].kind === 'blank' || !lines[k].text) continue;
      if (lines[k].kind === 'hashtags') break;
      pieces.push({ text: tidy(lines[k].text), index: k });
      if (pieces.length >= 4) break;
    }
    if (pieces.length) return { signoff: pieces.map(p => p.text).join('\n'), lead: tidy(lines[i].text),
      confidence: 1, provenance: 'caption', lineIndex: pieces[0].index, lineIndexes: pieces.map(p => p.index), leadIndex: i };
  }
  return { signoff: '', lead: '', confidence: 0, provenance: 'empty', lineIndex: -1, leadIndex: -1 };
}

// Consecutive unclaimed prose lines become one paragraph block, which is how a
// caption wrapped across several physical lines stays a single paragraph.
function findParagraphs(lines, claimed){
  const blocks = [];
  let current = [];
  let currentMode = '';
  const flush = () => {
    if (!current.length) return;
    blocks.push(current.join(currentMode === 'programme' ? '\n' : ' '));
    current = [];
    currentMode = '';
  };
  lines.forEach((l, i) => {
    if (l.kind === 'para' && !claimed.has(i) && l.text) {
      let text = stripLeadingSacredGreeting(l.text);
      if (PARTICIPATION_RE.test(text) && !text.includes(':')) text += ':';
      if (!text) return;
      const mode = PARTICIPATION_RE.test(text) ? 'participation' :
                   (l.programmeHeading || PROGRAMME_HEADING_RE.test(text) || AGENDA_ENTRY_RE.test(text) || l.bullet || RITUALS.test(text)) ? 'programme' :
                   CLOSING_BODY_RE.test(text) ? 'closing' : 'prose';
      if (current.length && shouldStartNewParagraphBlock(current, currentMode, text, mode)){
        flush();
      }
      current.push(text);
      if (!currentMode || mode !== 'prose') currentMode = mode;
    }
    else if (current.length){ flush(); }
  });
  if (current.length) flush();
  return blocks.map(b => {
    const tidied = String(b || '').includes('\n')
      ? b.split(/\n+/).map(tidy).filter(Boolean).join('\n')
      : tidy(b);
    return applyGlossary(tidied);
  }).filter(Boolean);
}

function shouldStartNewParagraphBlock(current, currentMode, nextText, nextMode){
  const prev = current[current.length - 1] || '';
  if (nextMode === 'programme' && (currentMode !== 'programme' || PROGRAMME_HEADING_RE.test(nextText))) return true;
  if (currentMode === 'programme' && nextMode !== 'programme') return true;
  if (nextMode === 'participation' && currentMode !== 'participation') return true;
  if (nextMode === 'closing') return true;
  if (currentMode === 'closing') return true;
  if (/:$/.test(prev) && nextMode !== 'prose') return true;
  return false;
}

function isProgrammeContinuation(text){
  return PARTICIPATION_RE.test(text) || PROGRAMME_HEADING_RE.test(text) ||
         RITUALS.test(text) || OBSERVER_RE.test(text) || CLOSING_BODY_RE.test(text);
}

function isProgrammeBlock(text){
  return PROGRAMME_HEADING_RE.test(text) || RITUALS.test(text);
}

function isEventBodyContinuation(text){
  return CLOSING_BODY_RE.test(text) ||
         /\b(?:lord\s+ga(?:n|ṇ)(?:e|ē|eś|ēś)|remover\s+of\s+obstacles|bestower\s+of\s+wisdom|primordial\s+sound|auspiciousness|may\s+his\s+grace)\b/i.test(text);
}

function formatProgrammeText(text){
  const withBreaks = String(text || '').split(/\n+/).map(tidy).filter(Boolean).join('\n')
    .replace(/\s+(In Person:)/gi, '\n$1')
    .replace(/\s+(Online via Livestream:)/gi, '\n$1')
    .replace(/\s+(In Absentia:)/gi, '\n$1')
    .replace(/\s+(If you would simply like)/gi, '\n$1')
    .replace(/\s+(Thank you for your continued support)/gi, '\n$1');
  return withBreaks.split('\n').map(asProse).filter(Boolean).join('\n');
}

// ===========================================================================
// Stage 2 (deterministic) — derived fields
// ===========================================================================

function detectVariant(caption, title){
  if (NOTICE_RE.test(caption) || NOTICE_RE.test(title)) return 'announcement';
  for (const v of VARIANTS) if (v.re && (v.re.test(title) || v.re.test(caption))) return v.id;
  return 'announcement';
}

function detectLayout(caption, title){
  return (NOTICE_RE.test(caption) || NOTICE_RE.test(title)) ? 'notice' : 'event';
}

function captionEyebrow(lines, variantId, title){
  if (variantId === 'announcement') return { eyebrow: '', confidence: 0, provenance: 'empty' };
  for (const l of lines){
    if (l.kind === 'blank' || !VARIANT_PREFIX_RE.test(l.text)) continue;
    if (l.text.split(/\s+/).length > 8) continue;
    let own = deShout(tidy(l.text.replace(/[!]+/g, '')));
    // The line often carries the occasion name too; the title already shows it.
    if (title) own = own.replace(new RegExp(escapeRe(title), 'i'), '');
    own = tidy(own).replace(/^[–—:-]\s*/, '').replace(/\s*[–—:-]$/, '');
    if (own) return { eyebrow: applyGlossary(own), confidence: 0.9, provenance: 'caption' };
  }
  const v = VARIANTS.find(x => x.id === variantId);
  return { eyebrow: v ? v.eyebrow : '', confidence: 0.5, provenance: 'derived' };
}

function buildPreheader(f, dateParts, timeBare){
  const bits = [];
  if (f.title) bits.push(f.title);
  if (dateParts && dateParts.weekday) bits.push(dateParts.weekday + ', ' + dateParts.day + ' ' + dateParts.monthName);
  else if (f.date) bits.push(f.date);
  if (timeBare) bits.push(timeBare);
  if (f.venue) bits.push(f.venue.split(',')[0].trim());
  let s = bits.join(' · ');
  if (s.length > 90){
    s = s.slice(0, 90);
    s = s.slice(0, Math.max(s.lastIndexOf(' '), 60)).replace(/[\s·]+$/, '');
  }
  return s;
}

function buildSubjects(f, dateParts, variantId, timeBare){
  const out = [];
  const push = s => {
    s = tidy(s).replace(/[!]+/g, '');
    if (s && s.length <= 60 && !out.includes(s)) out.push(s);
  };
  const t = f.title;
  if (!t) return out;

  if (variantId === 'last-call') push('Last call: ' + t + ' registration');
  if (variantId === 'today' && timeBare) push(t + ' today at ' + timeBare);
  if (variantId === 'thank-you') push('Thank you — ' + t);

  if (dateParts && dateParts.weekday && timeBare) push(t + ' — ' + dateParts.weekday + ' ' + timeBare);
  if (dateParts && dateParts.range) push(t + ' · ' + f.date);
  else if (dateParts && dateParts.day) push(t + ' · ' + dateParts.day + ' ' + dateParts.monthName);
  if (f.venue) push(t + ' at ' + f.venue.split(',')[0].trim());
  push(t);
  return out.slice(0, 3);
}

function deriveCtaLabel(caption, variantId, hasCta, hasStream){
  if (NOTICE_RE.test(caption)){
    return { ctaLabel: /\bagm\b|annual\s+general\s+meeting/i.test(caption) ? 'View AGM notice' : 'View notice',
             confidence: 0.75, provenance: 'derived' };
  }
  if (!hasCta) return hasStream
    ? { ctaLabel: 'Watch live', confidence: 0.6, provenance: 'derived' }
    : { ctaLabel: '', confidence: 0, provenance: 'empty' };
  // "Watch live" is only honest when there is actually a stream to watch.
  if (variantId === 'today' && hasStream) return { ctaLabel: 'Watch live', confidence: 0.7, provenance: 'derived' };
  if (variantId === 'last-call') return { ctaLabel: 'Register now', confidence: 0.8, provenance: 'derived' };
  if (variantId === 'thank-you') return { ctaLabel: 'See the photos', confidence: 0.6, provenance: 'derived' };
  if (/\brsvp\b/i.test(caption)) return { ctaLabel: 'RSVP', confidence: 0.8, provenance: 'caption' };
  if (/\bregist/i.test(caption)) return { ctaLabel: 'Register', confidence: 0.85, provenance: 'caption' };
  if (/\bsign\s?up\b/i.test(caption)) return { ctaLabel: 'Sign up', confidence: 0.85, provenance: 'caption' };
  return { ctaLabel: 'Open the link', confidence: 0.4, provenance: 'derived' };
}

function pickTheme(title, caption){
  for (const t of THEME_MAP) if (t.re.test(title)) return { themeId: t.id, confidence: 0.95 };
  for (const t of THEME_MAP) if (t.re.test(caption)) return { themeId: t.id, confidence: 0.75 };
  return { themeId: FALLBACK_THEME, confidence: 0.3 };
}

// ===========================================================================
// Campaign tracking — off unless the caller asks for it
// ===========================================================================

function slugify(s){
  return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);
}

function campaignSlug(title, iso){
  const base = slugify(title) || 'event';
  return iso ? base + '-' + iso.slice(0, 7) : base;
}

function addUtm(url, campaign, content){
  if (!url || !/^https?:\/\//i.test(url)) return url;
  try {
    const u = new URL(url);
    u.searchParams.set('utm_source', 'mailchimp');
    u.searchParams.set('utm_medium', 'email');
    if (campaign) u.searchParams.set('utm_campaign', campaign);
    if (content) u.searchParams.set('utm_content', content);
    return u.toString();
  } catch (e){ return url; }
}

// ===========================================================================
// parseCaption
// ===========================================================================

function parseCaption(raw, opts){
  const o = opts || {};
  const today = o.today ? new Date(o.today) : new Date();
  today.setHours(0, 0, 0, 0);

  const lines = classify(raw || '');
  const caption = lines.filter(l => l.kind !== 'hashtags' && l.kind !== 'noise')
                       .map(l => l.text).join('\n');

  const titleR = findTitle(lines, caption);
  const greetR = findGreeting(lines);
  const signR  = findSignoff(lines);
  const dateR  = findDate(caption, lines, today);
  const timeR  = findTime(caption, lines);
  const venueR = findVenue(lines, caption);
  const linkR  = findLinks(lines);
  const quoteR = findQuote(lines);

  // Recognise an agenda by its structure, regardless of the activities' names.
  // A short heading immediately above the first timed entry belongs with it.
  const firstEntry = lines.findIndex(l => AGENDA_ENTRY_RE.test(l.text));
  if (firstEntry >= 0){
    let previous = firstEntry - 1;
    while (previous >= 0 && lines[previous].kind === 'blank') previous--;
    const heading = lines[previous];
    if (heading && previous !== titleR.lineIndex && heading.kind === 'para' &&
        !heading.urls.length && heading.text.split(/\s+/).length <= 8 &&
        !/[.!?,]$/.test(heading.text) && !QUOTE_CREDIT_RE.test(heading.text)) heading.programmeHeading = true;
  }

  // Which lines have already been spoken for and must not resurface as body copy.
  const claimed = new Set();
  lines.forEach((l, i) => {
    if (AGENDA_ENTRY_RE.test(l.text)) { l.kind = 'para'; return; }
    if (l.kind !== 'para') claimed.add(i);
    else if (l.urls.length && l.text.replace(l.urls.join(''), '').replace(/\W/g, '').length < 30) claimed.add(i);
    else if (looksLikeDetailLine(l.text)) claimed.add(i);
    else if (SIGNOFF_LEAD_RE.test(l.text)) claimed.add(i);
    else if (DETAIL_LEAD_RE.test(l.text)) claimed.add(i);
    else if (/\bregistration\s*:?$/i.test(l.text) && lines.slice(i + 1).filter(n => n.kind !== 'blank').slice(0, 2).some(n => n.urls.length)) claimed.add(i);
    else if (LINK_LEAD_RE.test(l.text) && lines.slice(i + 1).filter(n => n.kind !== 'blank').slice(0, 2).some(n => n.urls.length)) claimed.add(i);
  });
  [titleR.lineIndex, greetR.lineIndex, greetR.extraLineIndex, signR.lineIndex, signR.leadIndex, quoteR.lineIndex, quoteR.attributionLineIndex]
    .forEach(i => { if (i >= 0) claimed.add(i); });
  (signR.lineIndexes || []).forEach(i => { if (i >= 0) claimed.add(i); });

  const variantId = o.variant || detectVariant(caption, titleR.title);
  const layoutId = detectLayout(caption, titleR.title);
  const eyebrowR = o.variant
    ? (function(){
        const v = VARIANTS.find(x => x.id === o.variant);
        return v && v.eyebrow ? { eyebrow: v.eyebrow, confidence: 0.5, provenance: 'derived' }
                              : { eyebrow: '', confidence: 0, provenance: 'empty' };
      })()
    : captionEyebrow(lines, variantId, titleR.title);

  // A short line that produced the eyebrow is not also body copy.
  lines.forEach((l, i) => {
    if (l.kind === 'para' && VARIANT_PREFIX_RE.test(l.text) && l.text.split(/\s+/).length <= 8) claimed.add(i);
  });

  let blocks = findParagraphs(lines, claimed);

  // ---- ctaNote: the caption's own fine print, lifted out of the prose -----
  let ctaNote = '', noteConf = 0;
  for (let b = 0; b < blocks.length && !ctaNote; b++){
    for (const s of sentencesOf(blocks[b])){
      if (PHONE_RE.test(s)){ ctaNote = s; noteConf = 0.9; break; }
      if (DEADLINE_RE.test(s)){ ctaNote = s; noteConf = 0.9; break; }
    }
  }
  if (!ctaNote && blocks.length){
    const last = blocks[blocks.length - 1];
    const sents = sentencesOf(last);
    if (sents.length === 1 && ASK_RE.test(last) && last.length <= 200){ ctaNote = last; noteConf = 0.8; }
    else if (sents.length > 1 && ASK_RE.test(sents[sents.length - 1])){ ctaNote = sents[sents.length - 1]; noteConf = 0.75; }
  }
  if (ctaNote){
    blocks = blocks.map(b => asBodyBlock(b.split(ctaNote).join(' '))).filter(Boolean);
  }
  // ---- para1 / para2 -----------------------------------------------------
  let para1 = '', para2 = '', p1conf = 0, p2conf = 0;
  const unused = [];

  const programmeHeadings = lines.filter(l => l.programmeHeading).map(l => applyGlossary(l.text));
  const explicitProgramme = blocks.findIndex(b => PARTICIPATION_RE.test(b) || CELEBRATIONS_HEADING_RE.test(b) || PROGRAMME_HEADING_RE.test(b) ||
    AGENDA_ENTRY_RE.test(b) || programmeHeadings.some(h => b === h || b.startsWith(h + '\n')));
  if (explicitProgramme >= 0){
    // An explicit heading defines the boundary even when introductory prose
    // mentions chanting or rituals. Preserve all surrounding copy in order.
    para1 = blocks.slice(0, explicitProgramme).map(asBodyBlock).join('\n');
    para2 = blocks.slice(explicitProgramme).map(asBodyBlock).join('\n');
    p1conf = para1 ? 0.95 : 0;
    p2conf = 0.95;
  } else if (blocks.length === 1){
    const sents = sentencesOf(blocks[0]);
    const r = sents.findIndex(s => isProgrammeBlock(s));
    if (r > 0){
      para1 = asProse(sents.slice(0, r).join(' ')); p1conf = 0.9;
      para2 = asBodyBlock(sents.slice(r).join(' '));    p2conf = 0.9;
    } else if (r === 0){
      para2 = asBodyBlock(blocks[0]); p2conf = 0.85;
    } else {
      para1 = asProse(blocks[0]); p1conf = 0.9;
    }
  } else if (blocks.length > 1){
    const r = blocks.findIndex((b, i) => i > 0 && isProgrammeBlock(b));
    para1 = asProse(blocks[0]); p1conf = 0.95;
    if (r > 0){
      para2 = asBodyBlock(blocks[r]); p2conf = 0.95;
      blocks.forEach((b, i) => { if (i !== 0 && i !== r) unused.push(b); });
    } else {
      para2 = asBodyBlock(blocks[1]); p2conf = 0.85;
      blocks.slice(2).forEach(b => unused.push(b));
    }
  }

  if (unused.length){
    const stillUnused = [];
    const programmeAdds = [];
    unused.forEach(b => {
      if (isProgrammeContinuation(b)) programmeAdds.push(asBodyBlock(b));
      else stillUnused.push(b);
    });
    if (programmeAdds.length){
      para2 = [para2].concat(programmeAdds).filter(Boolean).join('\n');
      p2conf = Math.max(p2conf, 0.85);
      unused.length = 0;
      stillUnused.forEach(b => unused.push(b));
    }
  }
  if (layoutId === 'notice' && unused.length){
    para2 = [para2].concat(unused.map(asBodyBlock)).filter(Boolean).join('\n');
    p2conf = Math.max(p2conf, 0.85);
    unused.length = 0;
  }
  if (layoutId === 'event' && para2 && unused.length){
    const stillUnused = [];
    const continuations = [];
    unused.forEach(b => {
      if (isEventBodyContinuation(b)) continuations.push(asBodyBlock(b));
      else stillUnused.push(b);
    });
    if (continuations.length){
      const before = [];
      const after = [];
      continuations.forEach(b => (CLOSING_BODY_RE.test(b) ? after : before).push(b));
      para2 = before.concat([para2], after).filter(Boolean).join('\n');
      p2conf = Math.max(p2conf, 0.85);
      unused.length = 0;
      stillUnused.forEach(b => unused.push(b));
    }
  }
  if (para2) para2 = formatProgrammeText(para2);

  const ctaR = deriveCtaLabel(caption, variantId, !!linkR.ctaUrl, !!linkR.streamUrl);
  const themeR = pickTheme(titleR.title, caption);

  const fields = {
    layout: layoutId,
    preheader: '',
    eyebrow: eyebrowR.eyebrow,
    title: titleR.title,
    greeting: greetR.greeting + (greetR.suffix || ''),
    para1: para1,
    para2: para2,
    quote: quoteR.quote,
    quoteAttr: quoteR.quoteAttr,
    date: dateR.date,
    time: timeR.time,
    venue: venueR.venue,
    streamLabel: linkR.streamLabel,
    streamUrl: linkR.streamUrl,
    ctaLabel: ctaR.ctaLabel,
    ctaUrl: linkR.ctaUrl,
    ctaNote: applyGlossary(ctaNote),
    signoffLead: signR.lead,
    signoff: signR.signoff,
    posterUrl: '',
    logoUrl: ''
  };
  fields.preheader = buildPreheader(fields, dateR, timeR.bare);

  const subjects = buildSubjects(fields, dateR, variantId, timeR.bare);
  const campaign = campaignSlug(fields.title, dateR.iso);

  if (o.utm){
    fields.ctaUrl = addUtm(fields.ctaUrl, campaign, variantId);
    fields.streamUrl = addUtm(fields.streamUrl, campaign, variantId + '-livestream');
  }

  // ---- warnings ----------------------------------------------------------
  const warnings = (dateR.warnings || []).slice();
  if (!fields.title) warnings.push({ code: 'NO_TITLE', field: 'title', message: 'No occasion name found. Type the title before sending.' });
  if (!fields.date)  warnings.push({ code: 'NO_DATE', field: 'date', message: 'No date found in the caption.' });
  if (!fields.time)  warnings.push({ code: 'NO_TIME', field: 'time', message: 'No time found in the caption.' });
  if (!fields.venue) warnings.push({ code: 'NO_VENUE', field: 'venue', message: 'No venue found. Nothing has been guessed — type it in.' });
  if (!fields.ctaUrl && /\bregist|\brsvp\b|\bsign\s?up\b/i.test(caption)){
    warnings.push({ code: 'CTA_URL_MISSING', field: 'ctaUrl',
      message: 'The caption asks people to register but carries no registration link.' });
  }
  if (fields.quote && !quoteR.attributed){
    warnings.push({ code: 'QUOTE_UNATTRIBUTED', field: 'quoteAttr',
      message: 'A quotation was found but the caption does not say who said it. Attribution left empty on purpose — confirm before sending.' });
  }
  if (!fields.para1 && !fields.para2){
    warnings.push({ code: 'NO_BODY', field: 'para1', message: 'The caption had no body paragraphs to use. Write the copy here.' });
  }
  if (unused.length){
    warnings.push({ code: 'UNUSED_TEXT', field: 'para2',
      message: unused.length + ' caption paragraph(s) had nowhere to go — the event layout holds two. They are listed below so nothing is lost.' });
  }

  const confidence = {
    preheader: fields.preheader ? 0.6 : 0,
    eyebrow: eyebrowR.confidence,
    title: titleR.confidence,
    greeting: greetR.confidence,
    para1: p1conf,
    para2: p2conf,
    quote: quoteR.confidence,
    quoteAttr: quoteR.attributed ? 1 : 0,
    date: dateR.confidence,
    time: timeR.confidence,
    venue: venueR.confidence,
    streamLabel: linkR.streamConfidence,
    streamUrl: linkR.streamConfidence,
    ctaLabel: ctaR.confidence,
    ctaUrl: linkR.ctaConfidence,
    ctaNote: noteConf,
    signoffLead: signR.confidence,
    signoff: signR.confidence
  };

  const provenance = {
    preheader: fields.preheader ? 'derived' : 'empty',
    eyebrow: eyebrowR.provenance,
    title: titleR.provenance,
    greeting: greetR.provenance,
    para1: para1 ? 'caption' : 'empty',
    para2: para2 ? 'caption' : 'empty',
    quote: quoteR.provenance,
    quoteAttr: quoteR.attributed ? 'caption' : 'empty',
    date: dateR.provenance,
    time: timeR.provenance,
    venue: venueR.provenance,
    streamLabel: linkR.streamUrl ? 'caption-normalised' : 'empty',
    streamUrl: linkR.streamUrl ? 'caption' : 'empty',
    ctaLabel: ctaR.provenance,
    ctaUrl: linkR.ctaUrl ? 'caption' : 'empty',
    ctaNote: ctaNote ? 'caption' : 'empty',
    signoffLead: signR.provenance,
    signoff: signR.provenance
  };

  return {
    fields, themeId: themeR.themeId, themeConfidence: themeR.confidence,
    variant: variantId, subjects, campaign, confidence, provenance, warnings,
    unusedText: unused, signoffLead: signR.lead, extraLinks: linkR.extras, notes: []
  };
}

const api = {
  parseCaption, VENUES, SOCIAL, GLOSSARY, THEME_MAP, VARIANTS, TIMEZONE, PARSER_VERSION,
  applyGlossary, addUtm, campaignSlug, slugify, sentencesOf
};

if (typeof module !== 'undefined' && module.exports) module.exports = api;
else root.CaptionParser = api;

})(typeof window !== 'undefined' ? window : globalThis);
