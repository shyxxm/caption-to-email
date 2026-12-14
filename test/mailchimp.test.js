'use strict';
// "Create draft": the server side. A fake Mailchimp records every call, so
// these tests show what the function will and will not do with the key —
// above all, that nothing can send a campaign or email anyone but the owner.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { handle, config, maskEmail, maskEmails, imageKind } = require('../src/mailchimp.js');

// Assembled at run time so the source holds nothing shaped like a real key.
const KEY = ['f'.repeat(32), 'us21'].join('-');
const PASSWORD = 'correct horse battery';
const ENV = { MAILCHIMP_API_KEY: KEY, STUDIO_PASSWORD: PASSWORD, MAILCHIMP_TEST_EMAIL: 'owner@example.com' };
const EMAIL = '<!DOCTYPE html><html><body><p>Hello</p><a href="*|UNSUB|*">Unsubscribe</a></body></html>';
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(40)]).toString('base64');

function fakeMailchimp(overrides){
  const calls = [];
  const routes = Object.assign({
    'GET /campaigns': () => ({ campaigns: [{ id: 'abc123def0', send_time: '2026-12-01T10:00:00Z',
      settings: { title: 'Kārtikā Pūjā' }, recipients: { list_name: 'Society members', recipient_count: 812 } }] }),
    'POST /campaigns/abc123def0/actions/replicate': () => ({ id: 'new456abc0', web_id: 98765 }),
    'PATCH /campaigns/new456abc0': () => ({}),
    'PUT /campaigns/new456abc0/content': () => ({}),
    'DELETE /campaigns/new456abc0': () => ({}),
    'POST /file-manager/files': () => ({ full_size_url: 'https://mcusercontent.com/x/images/studio-poster.png' }),
    'GET /campaigns/new456abc0': () => ({ status: 'save' }),
    'POST /campaigns/new456abc0/actions/test': () => ({})
  }, overrides || {});
  const fetch = async (url, init) => {
    const u = new URL(url);
    const path = u.pathname.replace('/3.0', '');
    const call = { method: init.method, path, url, headers: init.headers, body: init.body ? JSON.parse(init.body) : undefined };
    calls.push(call);
    const route = routes[init.method + ' ' + path];
    if (!route) return new Response(JSON.stringify({ detail: 'not found' }), { status: 404 });
    const out = route(call);
    if (out instanceof Response) return out;
    return new Response(JSON.stringify(out), { status: 200 });
  };
  return { fetch, calls };
}

const run = (input, env, mc) => handle(input, env || ENV, { fetch: (mc || fakeMailchimp()).fetch, delay: 0 });

test('status says whether the studio is connected, without a password and without calling Mailchimp', async () => {
  const mc = fakeMailchimp();
  assert.deepEqual((await run({ action: 'status' }, ENV, mc)).body, { configured: true });
  assert.deepEqual((await run({ action: 'status' }, {}, mc)).body, { configured: false });
  assert.equal(mc.calls.length, 0);
});

test('a wrong or missing password is refused before anything reaches Mailchimp', async () => {
  const mc = fakeMailchimp();
  for (const password of ['', 'wrong', PASSWORD + ' ', PASSWORD.toUpperCase()]) {
    const out = await run({ action: 'draft', password, body: { subject: 'Hi', html: EMAIL } }, ENV, mc);
    assert.equal(out.status, 401);
  }
  assert.equal(mc.calls.length, 0);
});

test('a missing key or a short password leaves the studio unconnected', async () => {
  assert.equal(config({}).ok, false);
  assert.equal(config({ MAILCHIMP_API_KEY: 'abc', STUDIO_PASSWORD: PASSWORD }).ok, false, 'no server code in the key');
  assert.equal(config({ MAILCHIMP_API_KEY: KEY, STUDIO_PASSWORD: 'short' }).ok, false);
  const out = await run({ action: 'check', password: 'short' }, { MAILCHIMP_API_KEY: KEY, STUDIO_PASSWORD: 'short' });
  assert.equal(out.status, 501);
});

test('only the known actions exist; there is no send or schedule', async () => {
  for (const action of ['send', 'schedule', 'delete', 'constructor', '__proto__', 'toString']) {
    const out = await run({ action, password: PASSWORD });
    assert.equal(out.status, 400, action);
  }
});

test('a draft copies the last sent campaign, then sets subject, preview text and HTML', async () => {
  const mc = fakeMailchimp();
  const out = await run({ action: 'draft', password: PASSWORD,
    body: { subject: 'Kārtikā Pūjā: Thursday', preheader: 'All welcome', html: EMAIL, title: 'Kārtikā Pūjā' } }, ENV, mc);
  assert.equal(out.status, 200);
  assert.deepEqual(mc.calls.map(c => c.method + ' ' + c.path), [
    'GET /campaigns',
    'POST /campaigns/abc123def0/actions/replicate',
    'PATCH /campaigns/new456abc0',
    'PUT /campaigns/new456abc0/content'
  ]);
  assert.match(mc.calls[0].url, /status=sent/);
  assert.equal(mc.calls[0].url.startsWith('https://us21.api.mailchimp.com/3.0/'), true);
  assert.deepEqual(mc.calls[2].body.settings, { subject_line: 'Kārtikā Pūjā: Thursday', preview_text: 'All welcome', title: 'Kārtikā Pūjā · studio draft' });
  assert.equal(mc.calls[3].body.html, EMAIL);
  assert.equal(out.body.editUrl, 'https://us21.admin.mailchimp.com/campaigns/edit?id=98765');
  assert.equal(out.body.from.audience, 'Society members');
  assert.equal(out.body.testTo, 'ow•••@example.com');
});

test('both doctypes the studio writes are accepted', async () => {
  global.window = global.window || {};
  require('../public/email-builder.js');
  const EB = global.window.EmailBuilder;
  const formEmail = EB.buildEmail(EB.THEMES[0], EB.DEFAULT_CONTENT);
  const out = await run({ action: 'draft', password: PASSWORD, body: { subject: 'Hi', html: formEmail } });
  assert.equal(out.status, 200, 'the form email (XHTML doctype)');
  const CB = require('../public/custom-builder.js');
  const doc = { v: 1, kind: 'event', settings: CB.defaultSettings(), blocks: [CB.createBlock('text', { html: '<p>Hi</p>' })] };
  assert.equal((await run({ action: 'draft', password: PASSWORD, body: { subject: 'Hi', html: CB.buildCustom(EB.THEMES[0], doc) } })).status, 200, 'a custom layout');
});

test('a draft needs a subject and a studio email', async () => {
  const mc = fakeMailchimp();
  assert.equal((await run({ action: 'draft', password: PASSWORD, body: { subject: '', html: EMAIL } }, ENV, mc)).status, 400);
  assert.equal((await run({ action: 'draft', password: PASSWORD, body: { subject: 'Hi', html: '<p>spam</p>' } }, ENV, mc)).status, 400);
  assert.equal(mc.calls.length, 0);
});

test('if filling the copy fails, the half-made draft is deleted and the error explained', async () => {
  const mc = fakeMailchimp({ 'PUT /campaigns/new456abc0/content': () => new Response(JSON.stringify({ detail: 'Content is invalid' }), { status: 400 }) });
  const out = await run({ action: 'draft', password: PASSWORD, body: { subject: 'Hi', html: EMAIL } }, ENV, mc);
  assert.equal(out.status, 400);
  assert.equal(out.body.error, 'Content is invalid');
  assert.equal(mc.calls[mc.calls.length - 1].method + ' ' + mc.calls[mc.calls.length - 1].path, 'DELETE /campaigns/new456abc0');
});

test('with no sent campaign to copy, it says so', async () => {
  const mc = fakeMailchimp({ 'GET /campaigns': () => ({ campaigns: [] }) });
  const out = await run({ action: 'draft', password: PASSWORD, body: { subject: 'Hi', html: EMAIL } }, ENV, mc);
  assert.equal(out.status, 409);
  assert.match(out.body.error, /No sent campaign/);
});

test('a test goes only to the address in the server settings, and only for a draft', async () => {
  const mc = fakeMailchimp();
  const out = await run({ action: 'test', password: PASSWORD, body: { id: 'new456abc0', test_emails: ['stranger@example.com'], to: 'x@y.z' } }, ENV, mc);
  assert.equal(out.status, 200);
  const sent = mc.calls.find(c => c.path.endsWith('/actions/test'));
  assert.deepEqual(sent.body.test_emails, ['owner@example.com']);

  const sentCampaign = fakeMailchimp({ 'GET /campaigns/new456abc0': () => ({ status: 'sent' }) });
  assert.equal((await run({ action: 'test', password: PASSWORD, body: { id: 'new456abc0' } }, ENV, sentCampaign)).status, 409);
  assert.ok(!sentCampaign.calls.some(c => c.path.endsWith('/actions/test')));

  assert.equal((await run({ action: 'test', password: PASSWORD, body: { id: '../lists' } })).status, 400);
  const noAddress = Object.assign({}, ENV, { MAILCHIMP_TEST_EMAIL: '' });
  assert.equal((await run({ action: 'test', password: PASSWORD, body: { id: 'new456abc0' } }, noAddress)).status, 501);
});

test('uploads accept real JPEG, PNG and GIF images only, up to 3 MB', async () => {
  const mc = fakeMailchimp();
  const ok = await run({ action: 'upload', password: PASSWORD, body: { name: 'My Poster (final).png', data: 'data:image/png;base64,' + PNG } }, ENV, mc);
  assert.equal(ok.status, 200);
  assert.equal(ok.body.url, 'https://mcusercontent.com/x/images/studio-poster.png');
  assert.equal(mc.calls[0].body.name, 'studio-My-Poster-final.png');

  const html = Buffer.from('<script>alert(1)</script>').toString('base64');
  assert.equal((await run({ action: 'upload', password: PASSWORD, body: { name: 'x.png', data: html } })).status, 415);
  const big = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(3 * 1024 * 1024)]).toString('base64');
  assert.equal((await run({ action: 'upload', password: PASSWORD, body: { name: 'x.jpg', data: big } })).status, 413);
  assert.equal(imageKind(Buffer.from('GIF89a......')), 'gif');
});

test('the key never appears in an answer, and a refused key is not mistaken for a wrong password', async () => {
  const mc = fakeMailchimp({ 'GET /campaigns': () => new Response(JSON.stringify({ detail: 'Your API key ' + KEY + ' may be invalid' }), { status: 401 }) });
  const out = await run({ action: 'check', password: PASSWORD }, ENV, mc);
  assert.equal(out.status, 502);
  assert.ok(!JSON.stringify(out.body).includes(KEY));
  assert.match(out.body.error, /MAILCHIMP_API_KEY/);
  assert.match(mc.calls[0].headers.Authorization, /^Basic /);
});

test('several test addresses, separated by commas, all get the test; junk is ignored', async () => {
  const env = Object.assign({}, ENV, { MAILCHIMP_TEST_EMAIL: 'owner@example.com, helper@example.org ,not-an-email' });
  assert.deepEqual(config(env).testEmails, ['owner@example.com', 'helper@example.org']);
  const mc = fakeMailchimp();
  const out = await run({ action: 'test', password: PASSWORD, body: { id: 'new456abc0' } }, env, mc);
  assert.equal(out.status, 200);
  assert.deepEqual(mc.calls.find(c => c.path.endsWith('/actions/test')).body.test_emails, ['owner@example.com', 'helper@example.org']);
  assert.equal(out.body.sentTo, 'ow•••@example.com and 1 other');
  assert.equal(maskEmails(['a@b.co', 'c@d.co', 'e@f.co']), 'a•••@b.co and 2 others');
});

test('maskEmail hides most of the address', () => {
  assert.equal(maskEmail('shyam@example.com'), 'sh•••@example.com');
  assert.equal(maskEmail(''), '');
});
