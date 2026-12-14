'use strict';
// node --test test/
//
// Regression suite. The five fixtures are the real captions from the design
// handoff; "today" is pinned so date resolution is deterministic.

const { test } = require('node:test');
const assert = require('node:assert');

const P = require('../public/caption-parser.js');
const Prune = require('../public/email-prune.js');
const F = require('./fixtures.js');

// email-builder.js is a browser IIFE that publishes onto `window`.
global.window = global.window || {};
require('../public/email-builder.js');
const EB = global.window.EmailBuilder;

const TODAY = '2026-08-10';
const parse = (caption, opts) => P.parseCaption(caption, Object.assign({ today: TODAY }, opts));
const themeById = id => EB.THEMES.find(t => t.id === id);

function render(result, opts){
  const html = EB.buildEmail(themeById(result.themeId), result.fields);
  return (opts && opts.raw) ? html : Prune.pruneEmptyBlocks(html, result.fields);
}

// ---------------------------------------------------------------------------
// Example A — structured, emoji-led. The README's first milestone.
// ---------------------------------------------------------------------------

test('A: fills the first-milestone fields', () => {
  const r = parse(F.A);
  assert.equal(r.themeId, 'karthika');
  assert.equal(r.fields.title, 'Kārtikā Pūjā');
  assert.equal(r.fields.date, 'Thursday, 6 August 2026');
  assert.equal(r.fields.time, '7.00 p.m. (SGT)');
  assert.equal(r.fields.venue, 'MA Centre, 3 Hindoo Road, Singapore');
  assert.equal(r.fields.ctaUrl, 'https://bit.ly/karthika-aug');
  assert.equal(r.fields.para1, 'Join us for a sacred evening of collective worship.');
  assert.match(r.fields.para2, /Aṣṭōttaram, Śrī Lalitā Triśatī, bhajans and Ārati/);
});

test('A: the registration line does not leak into the body', () => {
  const r = parse(F.A);
  assert.doesNotMatch(r.fields.para1 + r.fields.para2, /bit\.ly|Register:/);
});

test('A: hashtag block is dropped entirely', () => {
  const r = parse(F.A);
  const all = Object.values(r.fields).join(' ');
  assert.doesNotMatch(all, /#Amma|#Karthika|AmriteswariSingapore/);
});

test('A: "All are welcome." becomes the fine print, not a paragraph', () => {
  const r = parse(F.A);
  assert.equal(r.fields.ctaNote, 'All are welcome.');
  assert.doesNotMatch(r.fields.para1 + r.fields.para2, /All are welcome/);
});

test('A: a past date is flagged rather than silently shifted', () => {
  const r = parse(F.A);
  assert.ok(r.warnings.some(w => w.code === 'DATE_IN_PAST'));
  assert.equal(r.fields.date, 'Thursday, 6 August 2026');
});

// ---------------------------------------------------------------------------
// Example B — prose, unstructured. No LLM involved.
// ---------------------------------------------------------------------------

test('B: resolves "this Sunday the 16th" against today', () => {
  const r = parse(F.B);
  assert.equal(r.fields.date, 'Sunday, 16 August 2026');
  assert.equal(r.fields.time, '6.00 p.m. (SGT)');
});

test('B: names the occasion from prose and picks the theme', () => {
  const r = parse(F.B);
  assert.equal(r.fields.title, 'Krishna Jayanti');
  assert.equal(r.themeId, 'krishna');
});

test('B: splits one prose paragraph into why and programme', () => {
  const r = parse(F.B);
  assert.match(r.fields.para1, /we celebrate Krishna Jayanti/);
  assert.match(r.fields.para2, /bhajans, Uriyadi for the children/);
});

test('B: the phone sentence becomes fine print and is not duplicated', () => {
  const r = parse(F.B);
  assert.match(r.fields.ctaNote, /WhatsApp 9123 4567/);
  assert.doesNotMatch(r.fields.para1 + r.fields.para2, /9123 4567/);
});

test('B: corrects prasad to prasād', () => {
  assert.match(parse(F.B).fields.ctaNote, /prasād/);
});

test('B: a phone number never becomes the call-to-action URL', () => {
  const r = parse(F.B);
  assert.equal(r.fields.ctaUrl, '');
});

// ---------------------------------------------------------------------------
// Example C — minimal. Most body copy stays empty, as the README expects.
// ---------------------------------------------------------------------------

test('C: normalises the occasion name with diacritics', () => {
  const r = parse(F.C);
  assert.equal(r.fields.title, 'Guru Pūrṇimā');
  assert.equal(r.themeId, 'gurupurnima');
});

test('C: a bare "29 July" rolls forward to the next occurrence', () => {
  const r = parse(F.C);
  assert.equal(r.fields.date, 'Thursday, 29 July 2027');
  assert.ok(!r.warnings.some(w => w.code === 'DATE_IN_PAST'));
});

test('C: the detail line does not become body copy', () => {
  const r = parse(F.C);
  assert.doesNotMatch(r.fields.para1 + r.fields.para2, /29 July|7pm/);
  assert.equal(r.fields.para1, '');
  assert.equal(r.fields.para2, 'Pada Pūjā + Guru Stotram + bhajans');
});

test('C: nothing is invented for the fields the caption omits', () => {
  const r = parse(F.C);
  assert.equal(r.fields.greeting, '');
  assert.equal(r.fields.signoff, '');
  assert.equal(r.fields.quote, '');
  assert.equal(r.fields.ctaUrl, '');
  assert.equal(r.fields.ctaNote, '');
  assert.equal(r.fields.streamUrl, '');
});

// ---------------------------------------------------------------------------
// Example D — the full caption. Near-complete fill.
// ---------------------------------------------------------------------------

test('D: extracts the quote and its attribution from the caption', () => {
  const r = parse(F.D);
  assert.equal(r.fields.quote,
    'When many hearts pray together with sincerity, the power of those prayers brings peace not only to ourselves, but to the whole world.');
  assert.equal(r.fields.quoteAttr, 'Amma');
});

test('D: the quote is not repeated in the body copy', () => {
  const r = parse(F.D);
  assert.doesNotMatch(r.fields.para1 + r.fields.para2, /many hearts pray together/);
  assert.doesNotMatch(r.fields.para1 + r.fields.para2, /As Amma reminds us/);
});

test('D: detects the last-call role and takes the eyebrow from the caption', () => {
  const r = parse(F.D);
  assert.equal(r.variant, 'last-call');
  assert.equal(r.fields.eyebrow, 'Last Call – Registration Closing Soon');
  assert.doesNotMatch(r.fields.eyebrow, /!/);
});

test('D: separates the registration link from the livestream link', () => {
  const r = parse(F.D);
  assert.equal(r.fields.ctaUrl, 'https://form.jotform.com/AmriteswariSociety/karthika-puja');
  assert.equal(r.fields.streamUrl, 'https://youtube.com/@AmmaSingapore/live');
  assert.equal(r.fields.streamLabel, 'youtube.com/@AmmaSingapore');
});

test('D: greeting and signoff come from the caption', () => {
  const r = parse(F.D);
  assert.equal(r.fields.greeting, 'Dear Devotee,');
  assert.equal(r.fields.signoff, 'Amriteswari Society Singapore');
});

test('D: the third paragraph is surfaced rather than dropped', () => {
  const r = parse(F.D);
  assert.equal(r.unusedText.length, 1);
  assert.match(r.unusedText[0], /May this gathering be an offering/);
  assert.ok(r.warnings.some(w => w.code === 'UNUSED_TEXT'));
});

test('D: every field the caption supplies is filled', () => {
  const r = parse(F.D);
  const required = ['preheader','eyebrow','title','greeting','para1','para2','quote',
                    'quoteAttr','date','time','venue','streamLabel','streamUrl',
                    'ctaLabel','ctaUrl','ctaNote','signoff'];
  const empty = required.filter(k => !r.fields[k]);
  assert.deepEqual(empty, []);
});

// ---------------------------------------------------------------------------
// Example E — WhatsApp formatting, prefix in the title line.
// ---------------------------------------------------------------------------

test('E: strips WhatsApp asterisks and the LAST CALL prefix from the title', () => {
  const r = parse(F.E);
  assert.equal(r.fields.title, 'Kārtikā Pūjā');
  assert.doesNotMatch(r.fields.title, /[*!]|LAST CALL/i);
});

test('E: the eyebrow does not repeat the title', () => {
  const r = parse(F.E);
  assert.equal(r.fields.eyebrow, 'Last Call');
});

test('E: reads the signoff through a curly apostrophe', () => {
  assert.equal(parse(F.E).fields.signoff, 'Amriteswari Society Singapore');
});

test('E: canonicalises "3 Hindoo Rd" to the full venue', () => {
  assert.equal(parse(F.E).fields.venue, 'MA Centre, 3 Hindoo Road, Singapore');
});

test('E: the invitation is the opening, not the programme', () => {
  const r = parse(F.E);
  assert.match(r.fields.para1, /^We warmly invite you/);
  assert.equal(r.fields.para2, '');
});

test('E: weekday and date agree, so no mismatch is raised', () => {
  const r = parse(F.E);
  assert.equal(r.fields.date, 'Friday, 10 July 2026');
  assert.ok(!r.warnings.some(w => w.code === 'WEEKDAY_MISMATCH'));
});

// ---------------------------------------------------------------------------
// Example F — dense caption with Markdown links and participation options.
// ---------------------------------------------------------------------------

test('F: parses Markdown links without corrupting the URLs', () => {
  const r = parse(F.F);
  assert.equal(r.fields.ctaUrl, 'https://form.jotform.com/AmriteswariSociety/krishna-jayanti-puja-2026');
  assert.equal(r.fields.streamUrl, 'https://youtube.com/@AmmaSingapore/live');
  assert.equal(r.fields.streamLabel, 'youtube.com/@AmmaSingapore');
  assert.deepEqual(r.extraLinks, []);
});

test('F: recognises M.A. Centre and the sacred greeting', () => {
  const r = parse(F.F);
  assert.equal(r.fields.greeting, 'Om Namaḥ Śivāya,');
  assert.equal(r.fields.venue, 'MA Centre, 3 Hindoo Road, Singapore');
});

test('F: keeps participation options in the programme instead of omissions', () => {
  const r = parse(F.F);
  assert.match(r.fields.para1, /participate in whichever way feels most meaningful/);
  assert.match(r.fields.para2, /In Person:/);
  assert.match(r.fields.para2, /Online via Livestream:/);
  assert.match(r.fields.para2, /In Absentia:/);
  assert.match(r.fields.para2, /^In Person:/);
  assert.match(r.fields.para2, /\nOnline via Livestream:/);
  assert.match(r.fields.para2, /\nIn Absentia:/);
  assert.deepEqual(r.unusedText, []);
  assert.ok(!r.warnings.some(w => w.code === 'UNUSED_TEXT'));
});

test('F: participation options still stay in programme when separated by blank lines', () => {
  const spaced = F.F
    .replace('*In Person*:', '\n*In Person*:')
    .replace('*Online via Livestream*:', '\n*Online via Livestream*:')
    .replace('*In Absentia*:', '\n*In Absentia*:')
    .replace('If you would simply like', '\nIf you would simply like');
  const r = parse(spaced);
  assert.match(r.fields.para2, /In Person:/);
  assert.match(r.fields.para2, /Online via Livestream:/);
  assert.match(r.fields.para2, /In Absentia:/);
  assert.match(r.fields.para2, /sit quietly, reflect, pray/);
  assert.deepEqual(r.unusedText, []);
});

test('F: uses the registration deadline as fine print', () => {
  const r = parse(F.F);
  assert.equal(r.fields.ctaNote, 'Registration closes on Thursday at 10:55 p.m. (22:55 hrs).');
  assert.doesNotMatch(r.fields.para1 + r.fields.para2, /10:55 p\.m/);
});

test('F: renders programme options as separate readable paragraphs', () => {
  const r = parse(F.F);
  const html = render(r);
  assert.match(html, /meaningful to you\.<\/p>\s*<p[^>]*>In Person:/);
  assert.match(html, /pūjā\.<\/p>\s*<p[^>]*>Online via Livestream:/);
  assert.match(html, /sacred atmosphere\.<\/p>\s*<p[^>]*>In Absentia:/);
  assert.ok(html.indexOf('If you would simply like') < html.indexOf('Thank you for your continued support'));
});

// ---------------------------------------------------------------------------
// Example G — programme headings and bullet lists.
// ---------------------------------------------------------------------------

test('G: recognises Gaṇēśa Caturthī and its society details', () => {
  const r = parse(F.G);
  assert.equal(r.fields.title, 'Gaṇēśa Caturthī');
  assert.equal(r.themeId, 'ruby-leaf');
  assert.equal(r.fields.greeting, 'Ōm Namaḥ Śivāya,');
  assert.equal(r.fields.time, 'Morning: 7.00 a.m. – 9.00 a.m.; Evening: 7.00 p.m. – 9.00 p.m. (SGT)');
  assert.equal(r.fields.venue, 'MA Centre, 3 Hindoo Road, Singapore');
  assert.equal(r.fields.signoff, 'Amriteswari Society Singapore');
});

test('G: keeps morning and evening bullet programmes readable', () => {
  const r = parse(F.G);
  assert.match(r.fields.para1, /Lord Gaṇēśa removes the obstacles/);
  assert.match(r.fields.para2, /^Morning Programme: 7:00 a\.m\. – 9:00 a\.m\./);
  assert.match(r.fields.para2, /\nMahā Gaṇapati Hōmam\n/);
  assert.match(r.fields.para2, /\nEvening Programme: 7:00 p\.m\. – 9:00 p\.m\.\n/);
  assert.match(r.fields.para2, /\nHaridrā Gaṇapati Pūjā \(Participatory Pūjā\)\n/);
  assert.match(r.fields.para2, /\nWe look forward to welcoming you/);
});

test('G: does not report programme, register lead-in or signoff as omissions', () => {
  const r = parse(F.G);
  assert.equal(r.fields.ctaUrl, 'https://form.jotform.com/AmriteswariSociety/ganesh-chaturthi-2026');
  assert.equal(r.fields.streamUrl, 'https://youtube.com/@AmmaSingapore/live');
  assert.deepEqual(r.unusedText, []);
  assert.ok(!r.warnings.some(w => w.code === 'UNUSED_TEXT'));
});

test('G: renders programme bullets as structured programme lists', () => {
  const r = parse(F.G);
  const html = render(r);
  assert.match(html, /Morning Programme: 7:00 a\.m\. – 9:00 a\.m\.<\/p>\s*<table[^>]*>\s*<tr>[\s\S]*&bull;[\s\S]*Mahā Gaṇapati Hōmam/);
  assert.match(html, /Evening Programme: 7:00 p\.m\. – 9:00 p\.m\.<\/p>\s*<table[^>]*>[\s\S]*Haridrā Gaṇapati Pūjā \(Participatory Pūjā\)/);
  assert.match(html, /<td[^>]*>&bull;<\/td>\s*<td[^>]*>Bhajans<\/td>/);
});

test('G: recovers list rows from a flattened star-separated programme field', () => {
  const r = parse(F.G);
  r.fields.para2 = r.fields.para2
    .replace(/Mahā Gaṇapati Hōmam\nGaṇēśa Abhishekam\nGuru Pāduka Pūjā\nAmma’s Aṣṭōttaram\nGaṇēśa Aṣṭōttaram\nGaṇapati Atharvaśīrṣa\nĀratī and Closing Prayers/,
      '* Mahā Gaṇapati Hōmam * Gaṇēśa Abhishekam * Guru Pāduka Pūjā * Amma’s Aṣṭōttaram * Gaṇēśa Aṣṭōttaram * Gaṇapati Atharvaśīrṣa * Āratī and Closing Prayers')
    .replace(/Guru Pāduka Pūjā\nHaridrā Gaṇapati Pūjā \(Participatory Pūjā\)\nAmma’s Aṣṭōttaram\nGaṇēśa Aṣṭōttaram\nBhajans\nĀratī and Closing Prayers/,
      '* Guru Pāduka Pūjā * Haridrā Gaṇapati Pūjā (Participatory Pūjā) * Amma’s Aṣṭōttaram * Gaṇēśa Aṣṭōttaram * Bhajans * Āratī and Closing Prayers');
  const html = render(r);
  assert.match(html, /<td[^>]*>&bull;<\/td>\s*<td[^>]*>Mahā Gaṇapati Hōmam<\/td>/);
  assert.match(html, /<td[^>]*>&bull;<\/td>\s*<td[^>]*>Gaṇēśa Abhishekam<\/td>/);
  assert.match(html, /<td[^>]*>&bull;<\/td>\s*<td[^>]*>Haridrā Gaṇapati Pūjā \(Participatory Pūjā\)<\/td>/);
  assert.doesNotMatch(html, /\* Mahā Gaṇapati Hōmam \*/);
});

// ---------------------------------------------------------------------------
// Example H — formal notice with an uploaded PDF as the intended CTA.
// ---------------------------------------------------------------------------

test('H: parses an AGM notice as a formal notice email', () => {
  const r = parse(F.H);
  assert.equal(r.fields.layout, 'notice');
  assert.equal(r.fields.title, 'Annual General Meeting (AGM)');
  assert.equal(r.variant, 'announcement');
  assert.equal(r.fields.greeting, 'Om Namah Shivaya,\nDear Members,');
  assert.equal(r.fields.date, 'Sunday, 20 September 2026');
  assert.equal(r.fields.time, '10.30 a.m. (SGT)');
  assert.equal(r.fields.venue, 'MA Centre, 3 Hindoo Road, Singapore');
  assert.equal(r.fields.ctaLabel, 'View AGM notice');
  assert.equal(r.fields.ctaUrl, '');
});

test('H: keeps the formal secretary signoff and reports no omitted text', () => {
  const r = parse(F.H);
  assert.equal(r.fields.signoffLead, 'Thank you');
  assert.equal(r.fields.signoff, 'Mr V Shana Babu\nSecretary\nAmriteswari Society');
  assert.deepEqual(r.unusedText, []);
  assert.ok(!r.warnings.some(w => w.code === 'UNUSED_TEXT'));
});

test('H: notice layout has no poster placeholder and accepts a PDF CTA link', () => {
  const r = parse(F.H);
  r.fields.ctaUrl = 'https://mcusercontent.com/example/agm-notice.pdf';
  const html = render(r);
  assert.doesNotMatch(html, /PASTE POSTER IMAGE HERE/);
  assert.doesNotMatch(html, /mc:edit="poster"/);
  assert.match(html, /href="https:\/\/mcusercontent\.com\/example\/agm-notice\.pdf"/);
  assert.match(html, />View AGM notice<\/a>/);
  assert.match(html, /Thank you<br \/><span[^>]*>Mr V Shana Babu<br \/>Secretary<br \/>Amriteswari Society<\/span>/);
});

// ---------------------------------------------------------------------------
// Example I — long prose event with extra devotional context and closing blessing.
// ---------------------------------------------------------------------------

test('I: keeps long Gaṇeśa event prose instead of reporting false omissions', () => {
  const r = parse(F.I);
  assert.equal(r.fields.layout, 'event');
  assert.equal(r.fields.title, 'Gaṇeśa Caturthī');
  assert.equal(r.fields.signoffLead, 'Ever in Amma’s Service,');
  assert.equal(r.fields.signoff, 'Amriteswari Society Singapore');
  assert.deepEqual(r.unusedText, []);
  assert.ok(!r.warnings.some(w => w.code === 'UNUSED_TEXT'));
});

test('I: retains devotional context, programme and closing blessing in body copy', () => {
  const r = parse(F.I);
  assert.match(r.fields.para1, /This month is particularly auspicious/);
  assert.match(r.fields.para1, /Lord Gaṇeśa is the remover of obstacles/);
  assert.match(r.fields.para2, /Mahā Gaṇapati Hōmam/);
  assert.match(r.fields.para2, /We warmly look forward to celebrating/);
  assert.match(r.fields.para2, /May His grace remove the obstacles/);
  assert.equal(r.fields.ctaUrl, 'https://form.jotform.com/AmriteswariSociety/ganesh-chaturthi-2026');
  assert.equal(r.fields.streamUrl, 'https://youtube.com/@AmmaSingapore/live');
});

// ---------------------------------------------------------------------------
// Guardrails
// ---------------------------------------------------------------------------

test('a wrong weekday is reported, and the date wins', () => {
  const r = parse('Kārtikā Pūjā\n📅 Monday, 6 August 2026\n🕖 7pm\n📍 MA Centre');
  const w = r.warnings.find(x => x.code === 'WEEKDAY_MISMATCH');
  assert.ok(w, 'expected a weekday mismatch warning');
  assert.match(w.message, /Monday/);
  assert.match(w.message, /Thursday/);
  assert.equal(r.fields.date, 'Thursday, 6 August 2026');
});

// WEEKDAY_RE leaves the "day" suffix optional, so sat/sun/wed/mon match as bare
// words. Devotional prose is full of them, and a date invented from one is worse
// than no date at all — it looks authoritative and is wrong.
test('a weekday in ordinary prose never becomes the date', () => {
  const prose = [
    'As we sat together in prayer',
    'The sun of wisdom guides us',
    'They wed in the temple that morning',
    'Our Sunday satsang continues as usual',
    'Classes resume Monday'
  ];
  for (const line of prose){
    const r = parse('Gaṇapati Pūjā\n' + line + '\n🕖 7pm\n📍 MA Centre');
    assert.equal(r.fields.date, '', 'should not have set a date from: ' + line);
    assert.ok(r.warnings.some(w => w.code === 'NO_DATE'), 'expected NO_DATE for: ' + line);
  }
});

test('a weekday still resolves when the caption points at it', () => {
  assert.ok(parse('Gaṇapati Pūjā\nthis Thursday at 7pm\n📍 MA Centre').fields.date);
  assert.ok(parse('Gaṇapati Pūjā\nnext Monday at 7pm\n📍 MA Centre').fields.date);
  assert.ok(parse('Gaṇapati Pūjā\ncoming Friday at 7pm\n📍 MA Centre').fields.date);
  // A weekday carrying a day number is explicit enough on its own.
  assert.ok(parse('Gaṇapati Pūjā\nSunday the 16th at 6pm\n📍 MA Centre').fields.date);
});

test('an explicit date is unaffected by a weekday elsewhere in the prose', () => {
  const r = parse('Gaṇapati Pūjā\nAs we sat together last year\n📅 14 September 2026\n🕖 7pm\n📍 MA Centre');
  assert.equal(r.fields.date, 'Monday, 14 September 2026');
});

test('asking people to register with no link is reported', () => {
  const r = parse('Kārtikā Pūjā\n29 August, 7pm, MA Centre\nPlease register to join us.');
  assert.ok(r.warnings.some(w => w.code === 'CTA_URL_MISSING'));
});

test('an unattributed quotation leaves the attribution empty and warns', () => {
  const r = parse('Kārtikā Pūjā\n"Let your heart be a temple of love and compassion for all beings."\n29 August, 7pm, MA Centre');
  assert.match(r.fields.quote, /^Let your heart/);
  assert.equal(r.fields.quoteAttr, '');
  assert.ok(r.warnings.some(w => w.code === 'QUOTE_UNATTRIBUTED'));
});

test('a quotation is never generated when the caption has none', () => {
  for (const k of ['A', 'B', 'C', 'E']) assert.equal(parse(F[k]).fields.quote, '');
});

test('an unrecognised occasion falls back to the house theme', () => {
  const r = parse('Monthly Satsang\n20 September, 7pm, MA Centre');
  assert.equal(r.themeId, 'karthika');
  assert.ok(r.themeConfidence < 0.5, 'fallback should be low confidence');
});

test('an unknown venue is taken from the caption, never guessed', () => {
  const r = parse('Kārtikā Pūjā\n📅 20 September 2026\n📍 Jurong Community Hall, Blk 5\n🕖 7pm');
  assert.equal(r.fields.venue, 'Jurong Community Hall, Blk 5');
  assert.equal(r.provenance.venue, 'caption');
});

test('social links in a caption never become the call to action', () => {
  const r = parse('Kārtikā Pūjā\n29 August, 7pm, MA Centre\nFollow us: https://www.instagram.com/ammasingapore/');
  assert.equal(r.fields.ctaUrl, '');
  assert.equal(r.fields.streamUrl, '');
});

// ---------------------------------------------------------------------------
// Campaign tracking
// ---------------------------------------------------------------------------

test('links are untouched unless tracking is asked for', () => {
  assert.equal(parse(F.D).fields.ctaUrl,
    'https://form.jotform.com/AmriteswariSociety/karthika-puja');
});

test('tracking tags the CTA and the livestream distinctly', () => {
  const r = parse(F.D, { utm: true });
  assert.match(r.fields.ctaUrl, /utm_source=mailchimp/);
  // The slug is ASCII, so diacritics are folded away: Kārtikā → kartika.
  assert.match(r.fields.ctaUrl, /utm_campaign=kartika-puja-2026-08/);
  assert.match(r.fields.ctaUrl, /utm_content=last-call/);
  assert.match(r.fields.streamUrl, /utm_content=last-call-livestream/);
});

// ---------------------------------------------------------------------------
// Rendering: the email constraints the README says must not regress
// ---------------------------------------------------------------------------

test('the parsed fields render through the untouched builder', () => {
  const r = parse(F.D);
  const html = render(r);
  assert.match(html, /Kārtikā Pūjā/);
  assert.match(html, /MA Centre, 3 Hindoo Road, Singapore/);
  assert.match(html, /form\.jotform\.com/);
});

test('rendered HTML stays far below the Gmail clipping threshold', () => {
  for (const k of ['A', 'B', 'C', 'D', 'E']){
    const size = Prune.sizeCheck(render(parse(F[k])));
    assert.ok(size.ok, k + ' exceeded ' + size.limit + ' bytes at ' + size.bytes);
    assert.equal(size.hasDataUri, false, k + ' embedded a data: URI');
  }
});

test('no base64 crest reaches the exported HTML', () => {
  const html = render(parse(F.D));
  assert.doesNotMatch(html, /data:image/);
  assert.match(html, new RegExp(EB.SOCIETY_CREST_URL.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  assert.doesNotMatch(html, /placehold\.co/);
});

test('every mc:edit region survives the prune on a full caption', () => {
  const html = render(parse(F.D));
  for (const region of ['preheader','logo','poster','eyebrow','title','body','quote',
                        'details','cta','signoff','footer_links','footer_legal']){
    assert.match(html, new RegExp('mc:edit="' + region + '"'), 'lost mc:edit="' + region + '"');
  }
});

test('table layout and Outlook line-height rules are preserved', () => {
  const html = render(parse(F.A));
  assert.match(html, /mso-line-height-rule:exactly/);
  assert.match(html, /role="presentation"/);
  assert.doesNotMatch(html, /display:\s*flex|display:\s*grid/);
});

test('the CTA is a bgcolor table cell, not a styled anchor', () => {
  const html = render(parse(F.A));
  assert.match(html, /<td align="center" bgcolor="[^"]+" style="background-color:[^"]+; border-radius:4px;">/);
});

test('event designs are structural alternatives, not just theme changes', () => {
  const r = parse(F.D);
  const theme = themeById(r.themeId);

  const posterFirst = EB.buildEmail(theme, Object.assign({}, r.fields, { layout: 'event' }));
  const editorial = EB.buildEmail(theme, Object.assign({}, r.fields, { layout: 'event-editorial' }));
  const bulletin = EB.buildEmail(theme, Object.assign({}, r.fields, { layout: 'event-bulletin' }));

  assert.notEqual(editorial, posterFirst);
  assert.notEqual(bulletin, posterFirst);
  assert.ok(posterFirst.indexOf('mc:edit="poster"') < posterFirst.indexOf('mc:edit="title"'));
  assert.ok(editorial.indexOf('mc:edit="title"') < editorial.indexOf('mc:edit="poster"'));
  assert.ok(editorial.indexOf('mc:edit="details"') < editorial.indexOf('mc:edit="poster"'));
  assert.ok(bulletin.indexOf('mc:edit="details"') < bulletin.indexOf('mc:edit="body"'));
  assert.ok(bulletin.indexOf('mc:edit="body"') < bulletin.indexOf('mc:edit="poster"'));
});

test('all event designs keep the Mailchimp edit regions and prune cleanly', () => {
  const r = parse(F.B);
  const theme = themeById(r.themeId);
  for (const layout of EB.LAYOUTS.filter(l => /^event/.test(l.id)).map(l => l.id)){
    const content = Object.assign({}, r.fields, { layout });
    const html = Prune.pruneEmptyBlocks(EB.buildEmail(theme, content), content);
    for (const region of ['preheader','logo','poster','title','body','details','cta','footer_links','footer_legal']){
      assert.match(html, new RegExp('mc:edit="' + region + '"'), layout + ' lost mc:edit="' + region + '"');
    }
    assert.doesNotMatch(html, /&ldquo;&rdquo;/, layout + ' left an empty quote');
    assert.doesNotMatch(html, />Live stream</, layout + ' left an empty livestream row');
  }
});

// ---------------------------------------------------------------------------
// Pruning empty blocks
// ---------------------------------------------------------------------------

test('an empty quote leaves no empty quotation marks behind', () => {
  const r = parse(F.A);
  assert.match(render(r, { raw: true }), /&ldquo;&rdquo;/);   // what the builder emits
  const html = render(r);
  assert.doesNotMatch(html, /&ldquo;&rdquo;/);
  assert.doesNotMatch(html, /mc:edit="quote"/);
});

test('a missing livestream removes its row, and the rest survive', () => {
  const html = render(parse(F.A));
  assert.doesNotMatch(html, />Live stream</);
  assert.match(html, />Date</);
  assert.match(html, />Time</);
  assert.match(html, />Venue</);
});

test('the details table keeps its top and bottom spacing after a row is cut', () => {
  const html = render(parse(F.A));
  const table = html.slice(html.indexOf('mc:edit="details"'), html.indexOf('mc:edit="cta"'));
  assert.match(table, /padding:14px 10px 6px 0;/);   // first row
  assert.match(table, /padding:6px 10px 14px 0;/);   // last row
});

test('no CTA link means no button, but the fine print stays', () => {
  const r = parse(F.B);
  assert.equal(r.fields.ctaUrl, '');
  const html = render(r);
  assert.doesNotMatch(html, /class="btn"/);
  assert.match(html, /WhatsApp 9123 4567/);
});

test('an empty greeting leaves no blank paragraph', () => {
  const r = parse(F.A);
  assert.equal(r.fields.greeting, '');
  const html = render(r);
  assert.doesNotMatch(html, /<p style="margin:0 0 16px 0;"><\/p>/);
  assert.match(html, /Join us for a sacred evening/);
});

test('an empty signoff removes the row rather than dangling "With love,"', () => {
  const r = parse(F.A);
  assert.equal(r.fields.signoff, '');
  const html = render(r);
  assert.doesNotMatch(html, /With love,/);
});

test('a full caption loses nothing to the prune', () => {
  const r = parse(F.D);
  const raw = render(r, { raw: true });
  const pruned = render(r);
  assert.equal(raw, pruned);
});

test('pruning never leaves an orphaned tr or td', () => {
  for (const k of ['A', 'B', 'C', 'D', 'E']){
    const html = render(parse(F[k]));
    const open = (html.match(/<tr[ >]/g) || []).length;
    const close = (html.match(/<\/tr>/g) || []).length;
    assert.equal(open, close, k + ': <tr> ' + open + ' vs </tr> ' + close);
    const tdOpen = (html.match(/<td[ >]/g) || []).length;
    const tdClose = (html.match(/<\/td>/g) || []).length;
    assert.equal(tdOpen, tdClose, k + ': <td> ' + tdOpen + ' vs </td> ' + tdClose);
    const tOpen = (html.match(/<table[ >]/g) || []).length;
    const tClose = (html.match(/<\/table>/g) || []).length;
    assert.equal(tOpen, tClose, k + ': <table> ' + tOpen + ' vs </table> ' + tClose);
  }
});

test('the empty poster placeholder is kept for swapping inside Mailchimp', () => {
  const html = render(parse(F.A));
  assert.match(html, /PASTE POSTER IMAGE HERE/);
  assert.match(html, /mc:edit="poster"/);
});

// ---------------------------------------------------------------------------
// Poster and crest
// ---------------------------------------------------------------------------

test('the parser leaves both image fields empty for Mailchimp to fill', () => {
  for (const k of ['A', 'B', 'C', 'D', 'E']){
    const r = parse(F[k]);
    assert.equal(r.fields.posterUrl, '');
    assert.equal(r.fields.logoUrl, '');
  }
});

test('a hosted poster URL replaces the placeholder box and links to the CTA', () => {
  const r = parse(F.D);
  r.fields.posterUrl = 'https://mcusercontent.com/abc/poster.jpg';
  const html = render(r);
  assert.match(html, /<img src="https:\/\/mcusercontent\.com\/abc\/poster\.jpg" width="600"/);
  assert.doesNotMatch(html, /PASTE POSTER IMAGE HERE/);
  assert.match(html, /<a href="https:\/\/form\.jotform\.com[^"]*"[^>]*><img src="https:\/\/mcusercontent/);
});

test('a hosted crest URL overrides the hardcoded Society logo', () => {
  const r = parse(F.D);
  r.fields.logoUrl = 'https://mcusercontent.com/abc/crest.png';
  const html = render(r);
  assert.match(html, /src="https:\/\/mcusercontent\.com\/abc\/crest\.png"/);
  assert.doesNotMatch(html, new RegExp(EB.SOCIETY_CREST_URL.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  assert.doesNotMatch(html, /placehold\.co/);
});

test('the default Society logo keeps a white header across palettes and layouts', () => {
  const r = parse(F.K);
  for (const theme of EB.THEMES){
    for (const layout of ['event', 'event-editorial', 'event-bulletin', 'notice', 'newsletter']){
      const fields = Object.assign({}, r.fields, { layout });
      const html = EB.buildEmail(theme, fields);
      const header = /<td align="center" bgcolor="([^"]+)" style="background-color:([^;]+); padding:22px 24px 20px 24px;">/.exec(html);
      assert.ok(header, theme.id + ' / ' + layout + ': missing header');
      assert.equal(header[1], '#FFFFFF');
      assert.equal(header[2], '#FFFFFF');
      assert.ok(html.includes('src="' + EB.SOCIETY_CREST_URL + '" width="260"'));
      assert.ok(html.includes('background-color:' + theme.pageBg));
      assert.ok(html.includes('bgcolor="' + theme.rule + '"'));
    }
  }
});

test('no poster URL keeps the placeholder the volunteer clicks in Mailchimp', () => {
  const html = render(parse(F.D));
  assert.match(html, /PASTE POSTER IMAGE HERE/);
  assert.match(html, /600&nbsp;px wide &middot; hosted https URL/);
  assert.match(html, new RegExp(EB.SOCIETY_CREST_URL.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
});

test('the poster keeps its mc:edit region with a hosted URL set', () => {
  const r = parse(F.D);
  r.fields.posterUrl = 'https://mcusercontent.com/abc/poster.jpg';
  r.fields.logoUrl = 'https://mcusercontent.com/abc/crest.png';
  const html = render(r);
  assert.match(html, /mc:edit="poster"/);
  assert.match(html, /mc:edit="logo"/);
});

test('hosted images keep the export well under the Gmail limit', () => {
  const r = parse(F.D);
  r.fields.posterUrl = 'https://mcusercontent.com/abc/poster.jpg';
  r.fields.logoUrl = 'https://mcusercontent.com/abc/crest.png';
  const size = Prune.sizeCheck(render(r));
  assert.ok(size.ok, 'exceeded the limit at ' + size.bytes + ' bytes');
  assert.equal(size.hasDataUri, false);
});

// This is the failure mode the handoff calls out: an inlined image once pushed a
// send to 230 KB and Gmail clipped every one. A locally previewed poster is a
// data: URI, so it must never be what gets copied.
test('a data: URI poster is detected as unsafe to send', () => {
  const r = parse(F.D);
  r.fields.posterUrl = 'data:image/png;base64,' + 'A'.repeat(300000);
  const size = Prune.sizeCheck(render(r));
  assert.equal(size.hasDataUri, true);
  assert.equal(size.ok, false);
});

test('the builder never emits the base64 crest of its own accord', () => {
  const html = render(parse(F.D));
  assert.doesNotMatch(html, /data:image/);
  assert.ok(EB.LOGO_FALLBACK.startsWith('data:image/'),
    'the fallback is a data URI, which is why it is preview-only');
});

// ---------------------------------------------------------------------------
// Subject lines
// ---------------------------------------------------------------------------

test('subject lines are short, factual and free of exclamation marks', () => {
  for (const k of ['A', 'C', 'D', 'E']){
    const r = parse(F[k]);
    assert.ok(r.subjects.length >= 1, k + ' produced no subject line');
    for (const s of r.subjects){
      assert.ok(s.length <= 60, k + ': "' + s + '" is ' + s.length + ' chars');
      assert.doesNotMatch(s, /!/);
      assert.ok(r.fields.title && s.includes(r.fields.title), k + ': "' + s + '" lost the title');
    }
  }
});

test('the last-call role leads with a last-call subject', () => {
  assert.match(parse(F.D).subjects[0], /^Last call:/);
});

test('no title means no subject lines rather than a made-up one', () => {
  const r = parse('7pm at the MA Centre.');
  assert.equal(r.fields.title, '');
  assert.deepEqual(r.subjects, []);
});

// ---------------------------------------------------------------------------
// Volunteer overrides
// ---------------------------------------------------------------------------

test('choosing a role by hand sets the eyebrow', () => {
  const r = parse(F.A, { variant: 'today' });
  assert.equal(r.variant, 'today');
  assert.equal(r.fields.eyebrow, 'Today');
});

test('the today role says "Watch live" only when there is a stream', () => {
  // Example D carries a livestream link, Example A does not.
  assert.equal(parse(F.D, { variant: 'today' }).fields.ctaLabel, 'Watch live');
  assert.equal(parse(F.A, { variant: 'today' }).fields.ctaLabel, 'Register');
});

test('the announcement role leaves the eyebrow empty', () => {
  const r = parse(F.D, { variant: 'announcement' });
  assert.equal(r.fields.eyebrow, '');
});

test('parsing is stable: the same caption twice gives the same result', () => {
  assert.deepEqual(parse(F.D), parse(F.D));
});

test('an empty caption produces empty fields and warnings, not a crash', () => {
  const r = parse('');
  assert.equal(r.fields.title, '');
  assert.equal(r.themeId, 'karthika');
  assert.ok(r.warnings.some(w => w.code === 'NO_TITLE'));
  assert.ok(r.warnings.some(w => w.code === 'NO_BODY'));
  assert.doesNotThrow(() => render(r));
});

test('J: retains both mantras, verse and translation before the explicit programme', () => {
  const r = parse(F.J);
  assert.equal(r.fields.title, 'Śrī Gaṇeśa Chaturthī');
  assert.equal(r.fields.greeting, 'Om namaḥ śivāya. Om gam gaṇapataye namaḥ.');
  assert.match(r.fields.para1, /^As part of/);
  assert.match(r.fields.para1, /“Tvaṁ eva pratyakṣaṁ tattvam asi”\s+“You alone are the manifest Truth.”/);
  assert.match(r.fields.para1, /While chanting.*inner strength\./s);
  assert.match(r.fields.para2, /^Programme/);
  assert.match(r.fields.para2, /7:00 AM.*\n7:00 PM/);
  assert.match(r.fields.para2, /We look forward/);
  assert.equal(r.fields.quote, '');
  assert.deepEqual(r.unusedText, []);
  const html = render(r);
  assert.match(html, /You alone are the manifest Truth/);
  assert.ok(html.indexOf('You alone are the manifest Truth') < html.indexOf('7:00 AM'));
});

test('J: separates session starts, extracts links and leaves absent details empty', () => {
  const r = parse(F.J);
  assert.equal(r.fields.time, '7.00 a.m.; 7.00 p.m. (SGT)');
  assert.equal(r.fields.date, '');
  assert.equal(r.fields.venue, '');
  assert.equal(r.fields.ctaUrl, 'https://form.jotform.com/AmriteswariSociety/ganesh-chaturthi-2026');
  assert.equal(r.fields.streamUrl, 'https://youtube.com/@AmmaSingapore/live');
  assert.equal(r.fields.signoff, 'Amriteswari Society Singapore');
  assert.deepEqual(r.warnings.map(w => w.code).sort(), ['NO_DATE', 'NO_VENUE']);
});

test('K: explicit event time wins over the fourteen programme start times', () => {
  const r = parse(F.K);
  assert.equal(r.fields.time, '7.00 a.m. onwards (SGT)');
  assert.equal(r.fields.date, 'Sunday, 27 September 2026');
  assert.doesNotMatch(r.fields.preheader, /8\.30|9\.00/);
  assert.equal(r.themeId, 'birthday');
});

test('K: all programme entries survive in order, including meals and non-ritual activities', () => {
  const r = parse(F.K);
  const entries = F.K.split('\n').filter(l => /^\d+:/.test(l));
  assert.equal(entries.length, 14);
  const bodyLines = r.fields.para2.split('\n');
  assert.deepEqual(bodyLines.slice(1, 15), entries.map(P.applyGlossary));
  assert.match(r.fields.para2, /^OUR DAY OF OFFERING\n/);
  assert.match(r.fields.para2, /Participatory Hōma & Pūjās/);
  assert.match(r.fields.para2, /Live Streaming of all Pūjās & Chanting/);
  assert.match(r.fields.para2, /Let us come together as Amma's children/);
  assert.match(r.fields.para1, /Amma has spent her life serving humanity/);
  assert.deepEqual(r.unusedText, []);
  assert.deepEqual(r.warnings, []);
});

test('K: keeps the greeting, attribution, full address, links and signoff', () => {
  const { fields: f } = parse(F.K);
  assert.equal(f.greeting, 'Blessed Self,\nŌm namaḥ śivāya.');
  assert.equal(f.quote, 'Vow to live a life of service to others.');
  assert.equal(f.quoteAttr, 'Amma');
  assert.doesNotMatch(f.para1 + f.para2, /~ Amma|Blessed Self/);
  assert.equal(f.venue, 'M.A. Centre, 3 Hindoo Road, Singapore 209106');
  assert.equal(f.ctaUrl, 'https://form.jotform.com/AmriteswariSociety/VishwaSevaDinam');
  assert.equal(f.streamUrl, 'https://www.youtube.com/@AmmaSingapore/live');
  assert.equal(f.signoffLead, 'In Amma’s Service,');
  assert.equal(f.signoff, 'Amriteswari Society, Singapore');
});

test('K: extra blank lines do not change the extracted greeting or programme entries', () => {
  const r = parse(F.K.replace(/\n/g, '\n\n'));
  const original = parse(F.K);
  for (const field of ['greeting', 'para2', 'quoteAttr', 'time']) {
    assert.equal(r.fields[field], original.fields[field], field);
  }
  assert.deepEqual(r.unusedText, []);
});

test('timed programmes are retained without a recognised heading or ritual vocabulary', () => {
  for (const heading of ['', 'THE DAY TOGETHER\n']) {
    const r = parse('Community Day\nJoin us for a day together.\n' + heading +
      '8:30 a.m. — Tea\n9:00 a.m. — Games\n11:00 a.m. — Lunch\n' +
      'Time: 8:30 a.m. onwards\nWe look forward to seeing you.');
    assert.equal(r.fields.time, '8.30 a.m. onwards (SGT)');
    assert.match(r.fields.para2, /8:30 a.m. — Tea\n9:00 a.m. — Games\n11:00 a.m. — Lunch/);
    assert.deepEqual(r.unusedText, []);
  }
});

test('an explicit summary time retains ranges and bare clock-line support', () => {
  const agenda = 'Community Day\nProgramme:\n8:00 AM — Tea\n9:00 AM — Games\n';
  assert.equal(parse(agenda + '🕖 8am to 11am').fields.time, '8.00 a.m. – 11.00 a.m. (SGT)');
  assert.equal(parse(agenda + '🕖 14:00').fields.time, '2.00 p.m. (SGT)');
  assert.equal(parse(agenda + '🕖 7').fields.time, '7.00 p.m. (SGT)');
});

test('quote credits support tilde, escaped tilde and dash on the same or following line', () => {
  for (const separator of ['~', '\\~', '—', '–', '-']) {
    for (const gap of [' ', '\n', '\n\n']) {
      const r = parse('Community Day\n“Vow to live a life of service to others.”' + gap + separator + ' Amma');
      assert.equal(r.fields.quoteAttr, 'Amma');
      assert.doesNotMatch(r.fields.para1 + r.fields.para2, /Amma/);
      assert.ok(!r.warnings.some(w => w.code === 'QUOTE_UNATTRIBUTED'));
    }
  }
});

test('extracting a registration note does not collapse programme line breaks', () => {
  const r = parse('Community Day\nProgramme:\n8:00 AM — Tea\n9:00 AM — Games\nAll are welcome.');
  assert.equal(r.fields.ctaNote, 'All are welcome.');
  assert.match(r.fields.para2, /8:00 AM — Tea\n9:00 AM — Games/);
});

test('K: every schedule entry and both links reach the exported HTML in all event layouts', () => {
  const r = parse(F.K);
  const escape = s => s.replace(/&/g, '&amp;').replace(/'/g, '&#39;');
  for (const layout of EB.LAYOUTS.filter(l => /^event/.test(l.id)).map(l => l.id)) {
    const fields = Object.assign({}, r.fields, { layout });
    const html = Prune.pruneEmptyBlocks(EB.buildEmail(themeById(r.themeId), fields), fields);
    let previous = -1;
    for (const entry of fields.para2.split('\n').filter(l => /^\d+:/.test(l))) {
      const position = html.indexOf(escape(entry));
      assert.ok(position > previous, layout + ' lost or reordered ' + entry);
      previous = position;
    }
    assert.ok(html.includes('href="' + fields.ctaUrl + '"'));
    assert.ok(html.includes('href="' + fields.streamUrl + '"'));
    assert.ok(Prune.sizeCheck(html).ok);
  }
});

test('L: sectioned Navarātri caption preserves all participation and celebration copy', () => {
  const r = parse(F.L, { today: '2026-10-07' });
  const f = r.fields;
  assert.equal(f.title, 'Navarātri Pūjā');
  assert.equal(f.date, '11–19 October 2026');
  assert.equal(f.time, '');
  assert.equal(f.venue, '');
  assert.equal(f.signoffLead, 'In Her Service,');
  assert.equal(f.signoff, 'Amriteswari Society Singapore');
  assert.deepEqual(r.unusedText, []);
  assert.deepEqual(r.warnings.map(w => w.code).sort(), ['NO_TIME', 'NO_VENUE']);
  const body = f.para1 + '\n' + f.para2;
  let previous = -1;
  for (const text of ['These nine sacred days', 'You may participate', 'In Person:',
    'Join us at the Centre', 'Online via Livestream:', 'Participate from wherever',
    'In Absentia:', 'If you are unable', 'Simply as an Observer:',
    'There is no obligation', 'Navarātri Celebrations', 'Days 1–3 | 11–13 October',
    'Durgā Pūjā', 'Days 4–6 | 14–16 October', 'Lakshmi Pūjā',
    'Days 7–9 | 17–19 October', 'Saraswati Pūjā', 'Mahānavami falls on Tuesday, 20 October']) {
    const position = body.indexOf(text);
    assert.ok(position > previous, 'lost or reordered ' + text);
    previous = position;
  }
  assert.doesNotMatch(body, /Registration|Live Streaming|To register/);
  assert.ok(r.subjects[0].includes('11–19 October'));
  for (const layout of EB.LAYOUTS.filter(l => /^event/.test(l.id)).map(l => l.id)) {
    const fields = Object.assign({}, f, { layout });
    const html = Prune.pruneEmptyBlocks(EB.buildEmail(themeById(r.themeId), fields), fields);
    for (const text of ['In Person:', 'Online via Livestream:', 'In Absentia:', 'Simply as an Observer:', 'Days 1–3', 'Days 4–6', 'Days 7–9', 'Mahānavami']) assert.ok(html.includes(text), layout + ' lost ' + text);
    assert.ok(html.includes('href="' + f.ctaUrl + '"'));
    assert.ok(html.includes('href="' + f.streamUrl + '"'));
    assert.ok(Prune.sizeCheck(html).ok);
  }
});

test('L: WhatsApp invisible marks and additional blank lines do not lose sections', () => {
  const original = parse(F.L);
  const spaced = parse(F.L.replace(/\n/g, '\n\n'));
  for (const field of Object.keys(original.fields)) {
    assert.equal(spaced.fields[field].replace(/\s+/g, ' '), original.fields[field].replace(/\s+/g, ' '), field);
  }
  assert.deepEqual(spaced.unusedText, []);
});
