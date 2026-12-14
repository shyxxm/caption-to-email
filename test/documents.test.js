'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const P = require('../public/caption-parser.js');
const Prune = require('../public/email-prune.js');
const F = require('./fixtures.js');
global.window = global.window || {};
require('../public/email-builder.js');
const EB = global.window.EmailBuilder;
const theme = EB.THEMES[0];
const documents = [
  { title: 'AGM notice', url: 'https://mcusercontent.com/example/files/notice.pdf' },
  { title: 'Meeting agenda', url: 'https://mcusercontent.com/example/files/agenda.pdf' },
  { title: 'Annual report', url: 'https://mcusercontent.com/example/files/report.pdf' }
];
const content = extra => Object.assign({}, P.parseCaption(F.H, { today:'2026-08-10' }).fields, extra);
const render = c => Prune.pruneEmptyBlocks(EB.buildEmail(theme, c), c);

for (const layout of ['notice', 'event', 'event-editorial', 'event-bulletin']) {
  test(layout + ': three distinct PDF links survive export and pruning', () => {
    const c = content({ layout, documents, ctaUrl:'', ctaNote:'', signoff:'' });
    const html = render(c);
    for (const doc of documents) {
      assert.equal(html.split('href="' + doc.url + '"').length - 1, 1);
      assert.ok(html.includes('>' + doc.title + '</a>'));
    }
    assert.ok(html.indexOf('AGM notice</a>') < html.indexOf('Meeting agenda</a>'));
    assert.ok(html.indexOf('Meeting agenda</a>') < html.indexOf('Annual report</a>'));
    assert.match(html, /mc:edit="documents"/);
    assert.doesNotMatch(html, /mc:edit="cta"/);
    assert.doesNotMatch(html, /mc:edit="signoff"/);
    assert.equal((html.match(/<tr\b/g) || []).length, (html.match(/<\/tr>/g) || []).length);
    assert.equal((html.match(/<td\b/g) || []).length, (html.match(/<\/td>/g) || []).length);
    assert.equal((html.match(/<table\b/g) || []).length, (html.match(/<\/table>/g) || []).length);
    assert.ok(Prune.sizeCheck(html).ok);
  });
}

test('PDF documents coexist with the registration button', () => {
  const html = render(content({ documents, ctaUrl:'https://example.com/register', ctaLabel:'Register' }));
  assert.match(html, /href="https:\/\/example.com\/register"/);
  assert.match(html, /mc:edit="documents"/);
  assert.match(html, />Annual report<\/a>/);
});

test('no documents leaves existing emails unchanged', () => {
  const base = content({});
  assert.equal(EB.buildEmail(theme, base), EB.buildEmail(theme, { ...base, documents:[] }));
  assert.doesNotMatch(EB.buildEmail(theme, { ...base, documents:[] }), /mc:edit="documents"/);
});

test('document URLs reject local files and executable schemes', () => {
  for (const url of ['javascript:alert(1)', 'data:application/pdf;base64,abc', 'blob:https://example.com/123', 'file:///tmp/agenda.pdf', '//example.com/a.pdf', '/agenda.pdf', 'https://', 'https://user:password@example.com/a.pdf', '']) {
    assert.equal(EB.documentUrl(url), '');
  }
  assert.equal(EB.documentUrl(' https://mcusercontent.com/agenda.pdf '), 'https://mcusercontent.com/agenda.pdf');
  assert.equal(EB.documentUrl('http://example.com/download?id=3'), 'http://example.com/download?id=3');
});

test('unfinished or unsafe PDF entries do not create dead links in HTML', () => {
  const html = render(content({ documents:[{title:'',url:documents[0].url},{title:'Local file',url:'file:///tmp/report.pdf'},{title:'Unfinished',url:''},null] }));
  assert.doesNotMatch(html, /mc:edit="documents"|Local file|Unfinished/);
});

test('PDF labels are escaped and signed query strings are preserved', () => {
  const html = render(content({ documents:[{title:'Agenda <script>alert(1)</script> & report', url:'https://example.com/document?id=3&signature=a%2Bb%3D'}] }));
  assert.match(html, /Agenda &lt;script&gt;alert\(1\)&lt;\/script&gt; &amp; report/);
  assert.match(html, /href="https:\/\/example.com\/document\?id=3&amp;signature=a%2Bb%3D"/);
  assert.doesNotMatch(html, /<script>/);
});

test('documents follow the selected order without mutating the draft', () => {
  const reordered = [documents[2],documents[0],documents[1]];
  const html = render(content({documents:reordered}));
  assert.ok(html.indexOf('Annual report</a>') < html.indexOf('AGM notice</a>'));
  assert.deepEqual(reordered,[documents[2],documents[0],documents[1]]);
});
