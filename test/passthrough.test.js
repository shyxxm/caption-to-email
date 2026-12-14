'use strict';
// Bypass mode. The contract is narrow on purpose: whatever was pasted comes out
// the other side unchanged, and nothing else is ever invented.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const PT = require('../public/passthrough.js');
const Prune = require('../public/email-prune.js');
global.window = global.window || {};
require('../public/email-builder.js');
const EB = global.window.EmailBuilder;

const theme = EB.THEMES[0];
const render = (result, extra) => {
  const c = Object.assign({ layout: 'event' }, result.fields, extra);
  return Prune.pruneEmptyBlocks(EB.buildEmail(theme, c), c);
};

const CAPTION = 'KĀRTIKĀ PŪJĀ\n\nJoin us for a sacred evening of collective worship.\nAll are welcome.';

test('the caption becomes the body, line for line', () => {
  const r = PT.passthrough(CAPTION, {});
  assert.equal(r.fields.para1, CAPTION);
  assert.equal(r.fields.para2, '');

  const html = render(r);
  assert.match(html, /<p style="[^"]*">KĀRTIKĀ PŪJĀ<\/p>/);
  assert.match(html, /<p style="[^"]*">Join us for a sacred evening of collective worship\.<\/p>/);
  assert.match(html, /<p style="[^"]*">All are welcome\.<\/p>/);
});

test('nothing is extracted out of the caption into the detail fields', () => {
  const r = PT.passthrough('Kārtikā Pūjā on Thursday 6 August at 7pm, MA Centre. Register: bit.ly/x', {});
  for (const name of ['title', 'date', 'time', 'venue', 'ctaUrl', 'quote', 'greeting', 'signoff', 'eyebrow']) {
    assert.equal(r.fields[name], '', name + ' should stay empty in bypass mode');
  }
  assert.deepEqual(r.warnings, []);
  assert.deepEqual(r.unusedText, []);
  assert.deepEqual(r.extraLinks, []);
  assert.equal(r.mode, 'passthrough');
});

test('typed details land exactly where they were typed', () => {
  const r = PT.passthrough(CAPTION, {
    title: 'Kārtikā Pūjā',
    date: 'Thursday, 6 August 2026',
    time: '7.00 p.m. (SGT)',
    venue: 'MA Centre, 3 Hindoo Road, Singapore',
    ctaUrl: 'https://example.com/register'
  });
  assert.equal(r.fields.title, 'Kārtikā Pūjā');
  assert.equal(r.fields.venue, 'MA Centre, 3 Hindoo Road, Singapore');
  assert.equal(r.provenance.title, 'edited');
  assert.equal(r.confidence.title, 1);

  const html = render(r);
  assert.match(html, /mc:edit="title"[^>]*>Kārtikā Pūjā</);
  assert.match(html, />Thursday, 6 August 2026</);
  assert.match(html, />MA Centre, 3 Hindoo Road, Singapore</);
  assert.match(html, /href="https:\/\/example\.com\/register"/);
});

test('a registration link implies a button label, a label alone invents no link', () => {
  assert.equal(PT.passthrough('x', { ctaUrl: 'https://example.com/r' }).fields.ctaLabel, 'Register');
  assert.equal(PT.passthrough('x', { ctaLabel: 'Register' }).fields.ctaUrl, '');
  assert.equal(PT.passthrough('x', { ctaUrl: 'https://e.com/r', ctaLabel: 'RSVP' }).fields.ctaLabel, 'RSVP');

  const stream = PT.passthrough('x', { streamUrl: 'https://youtube.com/@AmmaSingapore/live' }).fields;
  assert.equal(stream.streamLabel, 'youtube.com/@AmmaSingapore/live');
});

test('"With love," appears only when there is a name beneath it', () => {
  assert.equal(PT.passthrough('x', {}).fields.signoffLead, '');
  assert.equal(PT.passthrough('x', { signoff: 'Amriteswari Society' }).fields.signoffLead, 'With love,');
  assert.equal(PT.passthrough('x', { signoff: 'A', signoffLead: 'In Amma’s Love,' }).fields.signoffLead, 'In Amma’s Love,');
});

test('the preheader is assembled from typed values only, and is marked as assembled', () => {
  const r = PT.passthrough(CAPTION, { title: 'Kārtikā Pūjā', date: 'Thu, 6 Aug', venue: 'MA Centre, 3 Hindoo Road' });
  assert.equal(r.fields.preheader, 'Kārtikā Pūjā · Thu, 6 Aug · MA Centre');
  assert.equal(r.provenance.preheader, 'derived');

  const typed = PT.passthrough(CAPTION, { preheader: 'My own line' });
  assert.equal(typed.fields.preheader, 'My own line');
  assert.equal(typed.provenance.preheader, 'edited');

  assert.equal(PT.passthrough(CAPTION, {}).fields.preheader, '');
  assert.ok(PT.passthrough(CAPTION, { title: 'x'.repeat(200) }).fields.preheader.length <= 90);
});

test('messaging-app emphasis marks are removed, the words kept', () => {
  const caption = '*Significance of the Haridrā Gaṇapati Pūjā*\n\n' +
    'worshipped with _haridrā_ (turmeric), which holds a special place.\n\n' +
    '*Programme*\n7:00 AM — Mahā Gaṇapati Hōma';
  const body = PT.passthrough(caption, {}).fields.para1;

  assert.ok(!body.includes('*'), 'asterisks survived: ' + body);
  assert.match(body, /^Significance of the Haridrā Gaṇapati Pūjā$/m);
  assert.match(body, /worshipped with haridrā \(turmeric\), which holds a special place\./);
  assert.match(body, /^Programme$/m);
  assert.match(body, /^7:00 AM — Mahā Gaṇapati Hōma$/m);
});

test('every emphasis style is handled, including the markdown doubles', () => {
  assert.equal(PT.stripFormatting('*bold* and _italic_ and ~strike~ and `mono`'), 'bold and italic and strike and mono');
  assert.equal(PT.stripFormatting('**bold** and __also bold__'), 'bold and also bold');
  assert.equal(PT.stripFormatting('a *multi word phrase* here'), 'a multi word phrase here');
  assert.equal(PT.stripFormatting('ends the line *bolded*'), 'ends the line bolded');
  assert.equal(PT.stripFormatting('*bolded*, then more'), 'bolded, then more');
});

test('stripping leaves links, bullets and ordinary punctuation alone', () => {
  const url = 'https://form.jotform.com/AmriteswariSociety/ganesh-chaturthi-2026';
  assert.equal(PT.stripFormatting(url), url);
  assert.equal(PT.stripFormatting('https://example.com/a_b_c_d'), 'https://example.com/a_b_c_d');
  assert.equal(PT.stripFormatting('youtube.com/@AmmaSingapore/live'), 'youtube.com/@AmmaSingapore/live');
  assert.equal(PT.stripFormatting('snake_case_name stays'), 'snake_case_name stays');
  // A marker touching a space is not emphasis — arithmetic and bullets survive.
  assert.equal(PT.stripFormatting('2 * 3 * 4'), '2 * 3 * 4');
  assert.equal(PT.stripFormatting('* first item\n* second item'), '* first item\n* second item');
  assert.equal(PT.stripFormatting('Ever in Amma’s Service,'), 'Ever in Amma’s Service,');
});

test('typed details are stripped too, but never the URLs', () => {
  const r = PT.passthrough('body', { title: '*Haridrā Gaṇapati Pūjā*', ctaUrl: 'https://example.com/a_b_c' });
  assert.equal(r.fields.title, 'Haridrā Gaṇapati Pūjā');
  assert.equal(r.fields.ctaUrl, 'https://example.com/a_b_c');
});

test('line endings are normalised without disturbing the wording', () => {
  assert.equal(PT.bodyFrom('a\r\nb'), 'a\nb');
  assert.equal(PT.bodyFrom('a\n\n\n\n\nb'), 'a\n\nb');
  // Whitespace around the whole pasted block is noise; spacing inside a line is not.
  assert.equal(PT.bodyFrom('  a   b  \ntrailing   \n'), 'a   b\ntrailing');
  assert.equal(PT.bodyFrom(null), '');
  assert.equal(PT.bodyFrom('a\n\nb'), 'a\n\nb');
});

test('a bare caption renders an email with no empty furniture', () => {
  const r = PT.passthrough(CAPTION, {});
  const html = render(r);
  // Nothing was typed, so none of these blocks should exist at all.
  assert.doesNotMatch(html, /mc:edit="quote"/);
  assert.doesNotMatch(html, /mc:edit="details"/);
  assert.doesNotMatch(html, /mc:edit="cta"/);
  assert.doesNotMatch(html, /mc:edit="signoff"/);
  assert.doesNotMatch(html, /mc:edit="title"/);
  assert.doesNotMatch(html, /mc:edit="eyebrow"/);
  // and the default sample copy must never leak through.
  assert.doesNotMatch(html, /Aṣṭōttaram|jotform|Divine Presence/);
  assert.match(html, /mc:edit="body"/);
});

test('an omitted title leaves no empty heading, a given one survives', () => {
  assert.doesNotMatch(render(PT.passthrough(CAPTION, {})), /mc:edit="title"/);
  assert.match(render(PT.passthrough(CAPTION, { title: 'Guru Pūrṇimā' })), /mc:edit="title"[^>]*>Guru Pūrṇimā</);
  assert.match(render(PT.passthrough(CAPTION, { eyebrow: 'A reminder' })), /mc:edit="eyebrow"[^>]*>A reminder</);
});

test('the exported HTML stays well formed and within the Gmail limit', () => {
  for (const extra of [{}, { title: 'T', date: 'D', time: 'T', venue: 'V', ctaUrl: 'https://e.com/r', quote: 'Q', quoteAttr: 'Amma', signoff: 'S' }]) {
    for (const layout of ['event', 'event-editorial', 'event-bulletin', 'notice']) {
      const html = render(PT.passthrough(CAPTION, extra), { layout });
      assert.equal((html.match(/<tr\b/g) || []).length, (html.match(/<\/tr>/g) || []).length, layout);
      assert.equal((html.match(/<td\b/g) || []).length, (html.match(/<\/td>/g) || []).length, layout);
      assert.equal((html.match(/<table\b/g) || []).length, (html.match(/<\/table>/g) || []).length, layout);
      assert.ok(Prune.sizeCheck(html).ok, layout);
    }
  }
});

test('markup pasted inside a caption is escaped, never rendered', () => {
  const html = render(PT.passthrough('Hello <script>alert(1)</script> & goodbye', {}));
  assert.doesNotMatch(html, /<script>/);
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt; &amp; goodbye/);
});

test('subject suggestions come from the title, or there are none', () => {
  assert.deepEqual(PT.passthrough(CAPTION, {}).subjects, []);
  const r = PT.passthrough(CAPTION, { title: 'Kārtikā Pūjā', date: 'Thursday, 6 August', venue: 'MA Centre, 3 Hindoo Road' });
  assert.deepEqual(r.subjects, ['Kārtikā Pūjā · 6 August', 'Kārtikā Pūjā at MA Centre', 'Kārtikā Pūjā']);
});

test('the result carries the same shape the studio expects from the parser', () => {
  const r = PT.passthrough(CAPTION, {});
  for (const key of ['fields', 'confidence', 'provenance', 'warnings', 'subjects', 'variant', 'unusedText', 'extraLinks', 'notes']) {
    assert.ok(key in r, 'missing ' + key);
  }
  assert.equal(r.variant, 'announcement');
  assert.equal(PT.passthrough(CAPTION, { variant: 'reminder' }).variant, 'reminder');
  assert.equal(r.themeId, null);   // the studio keeps whatever palette is chosen
});
