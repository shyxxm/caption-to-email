'use strict';
// Create Mailchimp drafts from the studio. Server side only: the API key never
// reaches the browser.
//
// What this can do, and nothing else:
//   status  — is the studio connected? (no password needed; reveals nothing)
//   check   — confirm the password, and show which campaign drafts copy
//   upload  — put one image (JPEG, PNG or GIF) in Mailchimp's file manager
//   draft   — copy the last sent campaign, set subject, preview text and HTML
//   test    — send a test of a *draft* to the one address set in Vercel
//
// It never sends or schedules a campaign: there is no code path to those
// endpoints, so a guessed password can at worst create drafts. Every action
// but status needs the studio password, compared in constant time, with a
// pause after a wrong one to slow guessing.
//
// Settings (Vercel → Settings → Environment Variables, or .env locally):
//   MAILCHIMP_API_KEY     the key, ending in -us21 or similar
//   STUDIO_PASSWORD       at least 12 characters
//   MAILCHIMP_TEST_EMAIL  where "Send me a test" goes: one address, or several
//                         separated by commas. The browser cannot change it.

const crypto = require('node:crypto');

const MIN_PASSWORD = 12;
const MAX_IMAGE_BYTES = 3 * 1024 * 1024;     // Vercel's request limit is 4.5 MB, base64 included
const MAX_HTML_BYTES = 400 * 1024;
const WRONG_PASSWORD_DELAY = 1200;

function config(env){
  const key = String(env.MAILCHIMP_API_KEY || '').trim();
  const password = String(env.STUDIO_PASSWORD || '');
  // One address or several, separated by commas. Anything that isn't an
  // email address is ignored rather than passed to Mailchimp.
  const testEmails = String(env.MAILCHIMP_TEST_EMAIL || '').split(/[,;\s]+/)
    .map(e => e.trim()).filter(e => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)).slice(0, 10);
  const dc = (/-([a-z]+\d+)$/.exec(key) || [])[1] || '';
  let problem = '';
  if (!key) problem = 'MAILCHIMP_API_KEY is not set.';
  else if (!dc) problem = 'MAILCHIMP_API_KEY does not end in a server code such as -us21.';
  else if (!password) problem = 'STUDIO_PASSWORD is not set.';
  else if (password.length < MIN_PASSWORD) problem = 'STUDIO_PASSWORD must be at least ' + MIN_PASSWORD + ' characters.';
  return { key, password, testEmails, dc, ok: !problem, problem };
}

function passwordMatches(given, expected){
  // Hashing first gives equal-length buffers, so the comparison takes the same
  // time whatever was typed.
  const a = crypto.createHash('sha256').update(String(given || '')).digest();
  const b = crypto.createHash('sha256').update(String(expected)).digest();
  return crypto.timingSafeEqual(a, b);
}

function maskEmails(list){
  if (!list.length) return '';
  return maskEmail(list[0]) + (list.length > 1 ? ' and ' + (list.length - 1) + (list.length === 2 ? ' other' : ' others') : '');
}

function maskEmail(email){
  const m = /^([^@]{0,2})[^@]*(@.+)$/.exec(email || '');
  return m ? m[1] + '•••' + m[2] : '';
}

class MailchimpError extends Error {
  constructor(message, status){ super(message); this.status = status; }
}

function client(cfg, fetchImpl){
  const base = 'https://' + cfg.dc + '.api.mailchimp.com/3.0';
  const auth = 'Basic ' + Buffer.from('studio:' + cfg.key).toString('base64');
  return async function call(method, path, body){
    const res = await fetchImpl(base + path, {
      method,
      headers: { Authorization: auth, 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    const text = await res.text();
    let data = {};
    try { data = text ? JSON.parse(text) : {}; } catch (e) { data = {}; }
    if (!res.ok){
      // Mailchimp's own explanation, never anything of ours.
      const detail = String(data.detail || data.title || ('Mailchimp answered ' + res.status)).replace(cfg.key, '[key]');
      throw new MailchimpError(detail, res.status);
    }
    return data;
  };
}

// The campaign every draft copies: the most recently sent regular campaign,
// which is what the studio's owner replicated by hand before.
async function templateCampaign(call){
  const q = '/campaigns?type=regular&status=sent&sort_field=send_time&sort_dir=DESC&count=1' +
    '&fields=campaigns.id,campaigns.send_time,campaigns.settings.title,campaigns.settings.subject_line,' +
    'campaigns.recipients.list_name,campaigns.recipients.recipient_count';
  const data = await call('GET', q);
  const c = (data.campaigns || [])[0];
  if (!c) throw new MailchimpError('No sent campaign to copy settings from. Send one campaign from Mailchimp first.', 409);
  return c;
}

function describe(c){
  return {
    title: (c.settings && (c.settings.title || c.settings.subject_line)) || 'Untitled',
    sentAt: c.send_time || '',
    audience: (c.recipients && c.recipients.list_name) || '',
    recipients: (c.recipients && c.recipients.recipient_count) || 0
  };
}

function imageKind(buf){
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
  if (buf.length > 8 && buf.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (buf.length > 6 && /^GIF8[79]a$/.test(buf.slice(0, 6).toString('latin1'))) return 'gif';
  return '';
}

function safeName(name, ext){
  const stem = String(name || 'image').replace(/\.[a-z0-9]+$/i, '').normalize('NFKD')
    .replace(/[^\w.-]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'image';
  return 'studio-' + stem + '.' + ext;
}

const clean = (s, max) => String(s || '').replace(/[\u0000-\u001f]+/g, ' ').trim().slice(0, max);

const ACTIONS = {
  async check(call, cfg){
    return { from: describe(await templateCampaign(call)), testTo: maskEmails(cfg.testEmails) };
  },

  async upload(call, cfg, body){
    const data = String(body.data || '').replace(/^data:[^,]*,/, '');
    if (!/^[A-Za-z0-9+/=\s]+$/.test(data)) throw new MailchimpError('That image could not be read.', 400);
    const buf = Buffer.from(data, 'base64');
    if (!buf.length) throw new MailchimpError('That image is empty.', 400);
    if (buf.length > MAX_IMAGE_BYTES) throw new MailchimpError('That image is over 3 MB. Use a smaller one.', 413);
    const ext = imageKind(buf);
    if (!ext) throw new MailchimpError('Only JPEG, PNG and GIF images can be uploaded.', 415);
    const file = await call('POST', '/file-manager/files', { name: safeName(body.name, ext), file_data: buf.toString('base64') });
    if (!/^https:\/\//.test(file.full_size_url || '')) throw new MailchimpError('Mailchimp did not return a link for the image.', 502);
    return { url: file.full_size_url };
  },

  async draft(call, cfg, body){
    const subject = clean(body.subject, 150);
    const preheader = clean(body.preheader, 150);
    const html = String(body.html || '');
    if (!subject) throw new MailchimpError('Add a subject line first.', 400);
    if (!/^\s*<!DOCTYPE html[\s>]/i.test(html) || !/\*\|UNSUB\|\*/.test(html)) throw new MailchimpError('That is not an email from the studio.', 400);
    if (Buffer.byteLength(html) > MAX_HTML_BYTES) throw new MailchimpError('The email is too large.', 413);

    const from = await templateCampaign(call);
    const copy = await call('POST', '/campaigns/' + encodeURIComponent(from.id) + '/actions/replicate');
    try {
      await call('PATCH', '/campaigns/' + encodeURIComponent(copy.id), {
        settings: { subject_line: subject, preview_text: preheader, title: clean(body.title || subject, 90) + ' · studio draft' }
      });
      await call('PUT', '/campaigns/' + encodeURIComponent(copy.id) + '/content', { html });
    } catch (err){
      // Don't leave a half-made copy of the old campaign lying around. This
      // only ever deletes the draft made a moment ago in this same request.
      await call('DELETE', '/campaigns/' + encodeURIComponent(copy.id)).catch(() => {});
      throw err;
    }
    return {
      id: copy.id,
      editUrl: 'https://' + cfg.dc + '.admin.mailchimp.com/campaigns/edit?id=' + encodeURIComponent(copy.web_id || ''),
      from: describe(from),
      testTo: maskEmails(cfg.testEmails)
    };
  },

  async test(call, cfg, body){
    if (!cfg.testEmails.length) throw new MailchimpError('MAILCHIMP_TEST_EMAIL is not set in Vercel, so there is nowhere to send a test.', 501);
    const id = String(body.id || '');
    if (!/^[a-z0-9]{6,20}$/i.test(id)) throw new MailchimpError('Unknown draft.', 400);
    const c = await call('GET', '/campaigns/' + id + '?fields=status');
    if (c.status !== 'save') throw new MailchimpError('Tests can only be sent for drafts.', 409);
    // The address comes from the server's settings only: the studio is never
    // a way to email anyone else.
    await call('POST', '/campaigns/' + id + '/actions/test', { test_emails: cfg.testEmails, send_type: 'html' });
    return { sentTo: maskEmails(cfg.testEmails) };
  }
};

// One request in, one { status, body } out. Shared by the Vercel function and
// the local server.
async function handle(input, env, opts){
  const o = Object.assign({ fetch: globalThis.fetch, delay: WRONG_PASSWORD_DELAY }, opts || {});
  const cfg = config(env || {});
  const action = String((input && input.action) || '');

  if (action === 'status') return { status: 200, body: { configured: cfg.ok } };
  if (!Object.prototype.hasOwnProperty.call(ACTIONS, action)) return { status: 400, body: { error: 'Unknown action.' } };
  if (!cfg.ok) return { status: 501, body: { error: 'Mailchimp is not connected. ' + cfg.problem } };
  if (!passwordMatches(input.password, cfg.password)){
    await new Promise(r => setTimeout(r, o.delay));
    return { status: 401, body: { error: 'That password isn’t right.' } };
  }
  try {
    return { status: 200, body: await ACTIONS[action](client(cfg, o.fetch), cfg, input.body || {}) };
  } catch (err){
    // Mailchimp refusing the key is a setup problem, not a wrong studio
    // password, so it must not come back as a 401 to the browser.
    if (err instanceof MailchimpError && (err.status === 401 || err.status === 403)){
      return { status: 502, body: { error: 'Mailchimp refused the request: ' + err.message + (err.status === 401 ? ' Check MAILCHIMP_API_KEY in Vercel.' : '') } };
    }
    if (err instanceof MailchimpError) return { status: err.status >= 400 && err.status < 600 ? err.status : 502, body: { error: err.message } };
    return { status: 502, body: { error: 'Could not reach Mailchimp. Try again in a moment.' } };
  }
}

module.exports = { handle, config, maskEmail, maskEmails, imageKind };
