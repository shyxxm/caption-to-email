'use strict';
// Customize: the block document and its renderer. The contract is that every
// form layout can be turned into blocks without losing content, that the export
// is clean email HTML (balanced tables, no editor markup), and that nothing a
// person types or pastes — or that sits in a tampered localStorage — can put
// script, unsafe links or broken styles into the email.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const P = require('../public/caption-parser.js');
const Prune = require('../public/email-prune.js');
const F = require('./fixtures.js');
global.window = global.window || {};
require('../public/email-builder.js');
const EB = global.window.EmailBuilder;
const CB = require('../public/custom-builder.js');

const theme = EB.THEMES[0];
const TODAY = '2026-08-10';
const parsed = (caption, layout, extra) =>
  Object.assign({}, P.parseCaption(caption, { today: TODAY }).fields, { layout }, extra || {});

function balanced(html){
  for (const tag of ['table', 'tr', 'td', 'p', 'a', 'div']) {
    const open = (html.match(new RegExp('<' + tag + '\\b', 'g')) || []).length;
    const close = (html.match(new RegExp('</' + tag + '>', 'g')) || []).length;
    assert.equal(open, close, tag + ' tags are balanced');
  }
}

function assertCleanExport(html){
  balanced(html);
  assert.doesNotMatch(html, /data-bid|data-edit|data-rich|data-optional|contenteditable|studio-editor-css|is-selected/);
  assert.doesNotMatch(html, /<script|javascript:|\son[a-z]+\s*=/i);
  assert.match(html, /\*\|UNSUB\|\*/, 'the unsubscribe footer is always there');
  assert.ok(Prune.sizeCheck(html).ok);
}

// ---------------------------------------------------------------------------
// From the form to blocks
// ---------------------------------------------------------------------------

for (const layout of ['event', 'event-editorial', 'event-bulletin', 'notice']) {
  test(layout + ': the draft becomes blocks and exports cleanly', () => {
    const c = parsed(F.A, layout);
    const doc = CB.fromContent(c);
    const html = CB.buildCustom(theme, doc);
    assertCleanExport(html);
    assert.ok(html.includes(c.title), 'title');
    assert.ok(html.includes(c.date), 'date');
    assert.ok(html.includes(c.venue), 'venue');
    assert.ok(html.includes(c.ctaUrl), 'registration link');
  });
}

test('blocks follow the order of the layout they came from', () => {
  const c = parsed(F.A, 'event-editorial');
  const types = CB.fromContent(c).blocks.map(b => b.type);
  assert.deepEqual(types.slice(0, 3), ['title', 'details', 'text']);

  const poster = CB.fromContent(Object.assign({}, c, { layout: 'event', posterUrl: 'https://example.com/p.jpg' })).blocks;
  assert.equal(poster[0].type, 'image');
  assert.equal(poster[0].bleed, true);
  assert.equal(poster[1].type, 'title');
});

test('a programme becomes a label heading and a list, not one long paragraph', () => {
  const doc = CB.fromContent(parsed(F.G, 'event'));
  const headings = doc.blocks.filter(b => b.type === 'heading' && b.variant === 'label');
  const lists = doc.blocks.filter(b => b.type === 'list');
  assert.equal(headings.length, 2);
  assert.match(headings[0].text, /Morning Programme/);
  assert.equal(lists.length, 2);
  assert.ok(lists[0].items.split('\n').includes('Mahā Gaṇapati Hōmam'));
});

test('empty form fields produce no blocks', () => {
  const doc = CB.fromContent({ layout: 'event', title: 'Satsang' });
  assert.deepEqual(doc.blocks.map(b => b.type), ['title']);
});

test('PDF documents carry over and stay in order', () => {
  const documents = [
    { title: 'Agenda', url: 'https://mcusercontent.com/x/agenda.pdf' },
    { title: 'Report', url: 'https://mcusercontent.com/x/report.pdf' },
    { title: 'Unfinished', url: '' }
  ];
  const doc = CB.fromContent(parsed(F.A, 'notice', { documents }));
  const block = doc.blocks.find(b => b.type === 'documents');
  assert.equal(block.items.length, 2);
  const html = CB.buildCustom(theme, doc);
  assert.ok(html.indexOf('>Agenda</a>') < html.indexOf('>Report</a>'));
});

// ---------------------------------------------------------------------------
// Export rules
// ---------------------------------------------------------------------------

test('an image without a hosted URL and a button without a link are left out, and reported', () => {
  const doc = {
    blocks: [
      CB.createBlock('image', { src: '' }),
      CB.createBlock('button', { label: 'Register', url: '' }),
      CB.createBlock('button', { label: 'Donate', url: 'https://example.org/give' })
    ]
  };
  const html = CB.buildCustom(theme, doc);
  assertCleanExport(html);
  assert.doesNotMatch(html, /<img[^>]+src=""/);
  assert.ok(!html.includes('>Register</a>'));
  assert.ok(html.includes('>Donate</a>'));
  const problems = CB.problems(doc);
  assert.equal(problems.length, 2);
  assert.equal(problems[0].id, doc.blocks[0].id);
});

test('a local image preview is shown in the editor but never exported', () => {
  const img = CB.createBlock('image');
  const doc = { blocks: [img] };
  const local = { [img.id]: 'data:image/png;base64,AAAA' };
  assert.match(CB.buildCustom(theme, doc, { editor: true, localImages: local }), /src="data:image\/png/);
  assert.doesNotMatch(CB.buildCustom(theme, doc, { localImages: local }), /data:image/);
  assert.match(CB.problems(doc, { localImages: local })[0].message, /local preview/);
});

test('editor markup marks every block; the export carries none of it', () => {
  const doc = CB.fromContent(parsed(F.A, 'event-editorial'));
  const editor = CB.buildCustom(theme, doc, { editor: true });
  for (const b of doc.blocks) assert.ok(editor.includes('data-bid="' + b.id + '"'), b.type);
  assert.match(editor, /id="studio-editor-css"/);
  assertCleanExport(CB.buildCustom(theme, doc));
});

test('blocks render in whatever order they are put', () => {
  const a = CB.createBlock('heading', { text: 'First heading' });
  const b = CB.createBlock('button', { label: 'Go', url: 'https://example.org' });
  const html1 = CB.buildCustom(theme, { blocks: [a, b] });
  const html2 = CB.buildCustom(theme, { blocks: [b, a] });
  assert.ok(html1.indexOf('First heading') < html1.indexOf('>Go</a>'));
  assert.ok(html2.indexOf('First heading') > html2.indexOf('>Go</a>'));
});

test('fonts are email-safe stacks and colours come from the palette unless set', () => {
  const doc = {
    settings: { bodyFont: 'verdana', headingFont: 'palatino' },
    blocks: [
      CB.createBlock('heading', { text: 'Hello' }),
      CB.createBlock('text', { html: '<p>Body</p>', color: '#123456' }),
      CB.createBlock('text', { html: '<p>Other</p>', font: 'courier' })
    ]
  };
  const html = CB.buildCustom(theme, doc);
  assert.match(html, /font-family:'Palatino Linotype',Palatino,'Book Antiqua',serif;[^"]*color:#2A2118/);
  assert.match(html, /font-family:Verdana,Geneva,sans-serif;[^"]*color:#123456/);
  assert.match(html, /font-family:'Courier New',Courier,monospace/);
});

test('button settings: full width, pill shape, custom colours', () => {
  const html = CB.buildCustom(theme, { blocks: [CB.createBlock('button', {
    label: 'Join', url: 'https://example.org', width: 'full', shape: 'pill', color: '#000000', textColor: '#ffffff', caps: false
  })] });
  assert.match(html, /class="btn" width="100%"/);
  assert.match(html, /border-radius:30px/);
  assert.match(html, /bgcolor="#000000"/);
  assert.match(html, /color:#ffffff; text-decoration:none/);
  assert.doesNotMatch(html, />Join<\/a>[\s\S]*text-transform:uppercase[\s\S]*>Join</);
});

test('newsletter: stories are numbered in order and the dates table renders', () => {
  const doc = CB.newsletterDoc();
  const html = CB.buildCustom(EB.THEMES[1], doc);
  assertCleanExport(html);
  assert.ok(html.indexOf('>01<') < html.indexOf('>02<'));
  assert.ok(html.indexOf('>02<') < html.indexOf('>03<'));
  assert.ok(html.includes('Dates ahead'));
  assert.ok(html.includes('Krishna Jayanti celebration'));
  // Moving a story renumbers it rather than carrying its old number.
  doc.blocks.splice(2, 0, doc.blocks.splice(4, 1)[0]);
  const moved = CB.buildCustom(EB.THEMES[1], doc);
  assert.ok(moved.indexOf('New bhajan class') < moved.indexOf('>02<'));
});

// ---------------------------------------------------------------------------
// Rich text and untrusted input
// ---------------------------------------------------------------------------

test('rich text keeps paragraphs, bold, italic, underline and safe links only', () => {
  const out = CB.sanitizeRich('<div>One <strong>two</strong> <em>three</em> <u>four</u></div>' +
    '<p style="color:red" class="x">Five <span style="font-size:40px">six</span></p>' +
    '<p><a href="https://example.org/a?b=1&amp;c=2" onclick="steal()">link</a></p>');
  assert.equal(out, '<p>One <b>two</b> <i>three</i> <u>four</u></p><p>Five six</p>' +
    '<p><a href="https://example.org/a?b=1&amp;c=2">link</a></p>');
});

test('scripts, styles, unsafe links and stray markup never survive', () => {
  const out = CB.sanitizeRich('Hi<script>alert(1)</script><style>p{}</style>' +
    '<a href="javascript:alert(1)">x</a><a href="data:text/html,1">y</a><img src=x onerror=alert(1)>' +
    '<iframe src="https://evil"></iframe> 3 < 4 & 5');
  assert.doesNotMatch(out, /script|alert|style|javascript|data:|img|iframe|onerror/i);
  assert.equal(out, '<p>Hixy 3 &lt; 4 &amp; 5</p>');
});

test('mailto, tel and Mailchimp merge-tag links are allowed', () => {
  assert.match(CB.sanitizeRich('<a href="mailto:hello@example.org">m</a>'), /href="mailto:hello@example.org"/);
  assert.match(CB.sanitizeRich('<a href="tel:+65 6123 4567">t</a>'), /href="tel:/);
  assert.match(CB.sanitizeRich('<a href="*|UPDATE_PROFILE|*">u</a>'), /href="\*\|UPDATE_PROFILE\|\*"/);
});

test('links in text get the palette colour inline, and empty paragraphs are dropped', () => {
  const html = CB.buildCustom(theme, { blocks: [CB.createBlock('text', {
    html: '<p>Read <a href="https://example.org">this</a></p><p></p><p><br></p><p>End</p>'
  })] });
  assert.match(html, /<a href="https:\/\/example.org\/" target="_blank" style="color:#B4531B; text-decoration:underline;">this<\/a>/);
  assert.equal((html.match(/<p style="margin:/g) || []).length, 2);
  assert.match(html, /<p style="margin:0px 0;">End<\/p>|<p style="margin:0 0 0px 0;">End<\/p>/);
});

test('a tampered saved document cannot break out of styles or attributes', () => {
  const doc = CB.normaliseDoc({
    settings: { bodyFont: '"><script>alert(1)</script>', headingFont: 'nope' },
    blocks: [
      { type: 'text', html: '<p>x</p>', color: 'red;background:url(javascript:1)', size: '9999', padTop: -50 },
      { type: 'image', src: 'javascript:alert(1)', link: 'javascript:alert(2)' },
      { type: 'button', label: '<b>Go</b>', url: 'https://example.org" onmouseover="x', bg: '#fff;x' },
      { type: 'heading', text: '</p><script>alert(3)</script>', align: 'center;x' },
      { type: 'nonsense', foo: 1 },
      null
    ]
  });
  assert.equal(doc.blocks.length, 4, 'unknown blocks are dropped');
  const html = CB.buildCustom(theme, doc);
  assertCleanExport(html);
  assert.doesNotMatch(html, /url\(javascript/);
  assert.ok(html.includes('&lt;/p&gt;&lt;script&gt;'), 'heading text is escaped');
  assert.match(html, /font-size:28px/, 'text size is clamped');
  assert.match(html, /padding:0px 44px/, 'negative padding is clamped');
});

test('normaliseDoc fills in settings and properties added after a layout was saved', () => {
  const doc = CB.normaliseDoc({ blocks: [{ id: 'a', type: 'button', label: 'Go' }] });
  assert.equal(doc.blocks[0].shape, 'rounded');
  assert.equal(doc.settings.bodyFont, 'georgia');
  assert.equal(CB.normaliseDoc({ nope: true }), null);
  assert.equal(CB.normaliseDoc(null), null);
});

test('duplicating a block copies its settings under a new id', () => {
  const a = CB.createBlock('details', { rows: [{ label: 'Date', value: 'Today', url: '' }] });
  const b = CB.cloneBlock(a);
  assert.notEqual(a.id, b.id);
  assert.deepEqual(b.rows, a.rows);
  b.rows[0].value = 'Tomorrow';
  assert.equal(a.rows[0].value, 'Today', 'the copy is independent');
});

test('the form-built email is unchanged by the shared header and footer refactor', () => {
  const c = parsed(F.A, 'event');
  const html = EB.buildEmail(theme, c);
  assert.ok(html.endsWith('</html>\n'));
  assert.match(html, /mc:edit="signoff"[\s\S]*mc:edit="footer_links"[\s\S]*\*\|UNSUB\|\*/);
});

test('the Add menu offers opening and closing, and every entry is a real block type', () => {
  const all = CB.ADD_MENU.common.concat(CB.ADD_MENU.more);
  assert.deepEqual(CB.ADD_MENU.common.map(i => i.key).slice(0, 1), ['opening']);
  assert.ok(CB.ADD_MENU.common.some(i => i.role === 'closing'));
  for (const item of all) assert.ok(CB.createBlock(item.type, item.role ? { role: item.role } : null));
  // Nothing is offered twice, and nothing is missing.
  const types = new Set(all.map(i => i.type));
  assert.equal(types.size, CB.BLOCK_TYPES.length);
});

test('opening and closing are text blocks with their own names, and export like text', () => {
  const opening = CB.createBlock('text', { role: 'opening', html: '<p>Dear <b>friends</b>,</p>' });
  const closing = CB.createBlock('text', { role: 'closing', html: '<p>With love,<br>Priya</p>' });
  assert.equal(CB.blockName(opening), 'Opening');
  assert.equal(CB.blockName(closing), 'Closing');
  assert.equal(CB.blockName(CB.createBlock('text')), 'Text');
  const html = CB.buildCustom(theme, { v: 1, kind: 'event', settings: CB.defaultSettings(), blocks: [opening, closing] });
  assert.match(html, /Dear <b>friends<\/b>,[\s\S]*With love,<br>Priya/);
  // An empty opening is left out rather than exported blank.
  const empty = CB.buildCustom(theme, { v: 1, kind: 'event', settings: CB.defaultSettings(), blocks: [CB.createBlock('text', { role: 'opening' })] });
  assert.doesNotMatch(empty, /Dear friends/);
});

test('the form sign-off becomes a closing block, and a tampered role is dropped', () => {
  const doc = CB.fromContent(parsed(F.A, 'event', { signoff: 'Priya' }));
  const last = doc.blocks[doc.blocks.length - 1];
  assert.equal(last.role, 'closing');
  assert.equal(CB.normaliseDoc({ blocks: [{ type: 'text', role: '"><script>' }] }).blocks[0].role, '');
});

// ---------------------------------------------------------------------------
// Columns
// ---------------------------------------------------------------------------

const docOf = blocks => ({ v: 1, kind: 'event', settings: CB.defaultSettings(), blocks });

test('columns put two blocks side by side and stack them on phones', () => {
  const c = CB.createBlock('columns');
  c.cols[0][0].html = '<p>Left words</p>';
  c.cols[1][0].html = '<p>Right words</p>';
  const html = CB.buildCustom(theme, docOf([c]));
  balanced(html);
  assert.match(html, /<td class="stack" width="47.66%"[\s\S]*Left words[\s\S]*class="stack colgap"[\s\S]*<td class="stack" width="47.66%"[\s\S]*Right words/);
  assert.match(html, /\.colgap \{ height:18px/, 'space between stacked columns on phones');
  assert.doesNotMatch(html, /data-bid|data-parent/);

  c.stack = false;
  c.ratio = '2-1';
  const side = CB.buildCustom(theme, docOf([c]));
  assert.doesNotMatch(side, /class="stack/);
  assert.match(side, /width="63\.48%"[\s\S]*width="31\.84%"/);
});

test('the phone rule for columns is only added when there are columns', () => {
  assert.doesNotMatch(CB.buildCustom(theme, docOf([CB.createBlock('text', { html: '<p>Hi</p>' })])), /colgap/);
});

test('two buttons preset: two full-width buttons that stay side by side', () => {
  const c = CB.createBlock('columns', CB.columnsPreset('buttons'));
  c.cols[0][0].url = 'https://example.com/register';
  c.cols[1][0].url = 'https://youtube.com/live';
  const html = CB.buildCustom(theme, docOf([c]));
  assert.equal((html.match(/class="btn" width="100%"/g) || []).length, 2);
  assert.match(html, /REGISTER|Register[\s\S]*Watch live/);
  assert.equal(c.stack, false);
});

test('an image in a column is sized to the column, never edge to edge', () => {
  const c = CB.createBlock('columns');
  c.cols[0] = [CB.childBlock('image', { src: 'https://example.com/a.jpg', bleed: true })];
  const html = CB.buildCustom(theme, docOf([c]));
  assert.match(html, /<img src="https:\/\/example.com\/a.jpg" width="244"/);
});

test('incomplete blocks inside columns are reported and left out; empty rows vanish', () => {
  const c = CB.createBlock('columns');
  c.cols[0] = [CB.childBlock('button', { label: 'Register', url: '' })];
  c.cols[1] = [CB.childBlock('image', { src: '' })];
  const found = CB.problems(docOf([c])).map(p => p.id);
  assert.deepEqual(found, [c.cols[0][0].id, c.cols[1][0].id]);
  assert.doesNotMatch(CB.buildCustom(theme, docOf([c])), /class="stack"/, 'a row with nothing to show is left out');
});

test('in the editor, blocks in columns are selectable and marked as children', () => {
  const c = CB.createBlock('columns');
  const html = CB.buildCustom(theme, docOf([c]), { editor: true });
  assert.match(html, new RegExp('data-bid="' + c.cols[0][0].id + '" data-type="text" data-parent="1"'));
  assert.match(html, new RegExp('data-bid="' + c.id + '" data-type="columns">'));
});

test('normaliseDoc keeps only column-friendly blocks in columns, and never nests columns', () => {
  const raw = { blocks: [{ type: 'columns', cols: [
    [{ type: 'text', html: '<p>ok</p>' }, { type: 'title', text: 'no' }, { type: 'columns', cols: [[], []] }],
    'nonsense'
  ] }] };
  const doc = CB.normaliseDoc(raw);
  assert.deepEqual(doc.blocks[0].cols.map(col => col.map(b => b.type)), [['text'], []]);
  assert.ok(doc.blocks[0].cols[0][0].id);
  balanced(CB.buildCustom(theme, doc));
});

test('duplicating columns gives every block inside a new id', () => {
  const c = CB.createBlock('columns');
  const copy = CB.cloneBlock(c);
  assert.notEqual(copy.cols[0][0].id, c.cols[0][0].id);
  assert.notEqual(copy.cols[1][0].id, c.cols[1][0].id);
  copy.cols[0][0].html = '<p>changed</p>';
  assert.equal(c.cols[0][0].html, '');
});
