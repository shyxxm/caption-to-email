// "Create draft": sends the finished email to Mailchimp as a draft campaign.
//
// The browser never holds the Mailchimp key. It talks to /api/mailchimp, which
// checks the studio password on every request and can only upload images,
// create drafts and send a test to the owner's own address. Sending to the
// audience stays in Mailchimp, after a last look.
//
// Without the server settings (a portfolio visitor, or `npm start` without a
// .env) the dialog says so and points to Copy for Mailchimp instead.

(function(){
'use strict';

const $ = id => document.getElementById(id);
const S = window.Studio;
const STORE = 'emailStudio.mcPassword';
const MAX_WIDTH = 1200;              // twice the 600 px email column
const KEEP_BYTES = 1.5 * 1024 * 1024;

const mc = {
  configured: null,          // null until asked
  password: '',
  busy: false,
  draft: null
};

function storedPassword(){
  try { return localStorage.getItem(STORE) || ''; } catch (e) { return ''; }
}
function storePassword(p){
  try { if (p) localStorage.setItem(STORE, p); else localStorage.removeItem(STORE); } catch (e) { /* private mode */ }
}

async function api(action, body){
  let res;
  try {
    res = await fetch('/api/mailchimp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, password: mc.password, body })
    });
  } catch (e){
    throw Object.assign(new Error('Could not reach the studio’s server. Check your connection and try again.'), { status: 0 });
  }
  let data = {};
  try { data = await res.json(); } catch (e) { data = {}; }
  if (!res.ok) throw Object.assign(new Error(data.error || 'Something went wrong (' + res.status + ').'), { status: res.status });
  return data;
}

async function isConfigured(){
  if (mc.configured !== null) return mc.configured;
  try {
    const res = await fetch('/api/mailchimp', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"action":"status"}' });
    mc.configured = res.ok && !!(await res.json()).configured;
  } catch (e){ mc.configured = false; }
  return mc.configured;
}

// Large photos are scaled to 1200 px wide and saved as JPEG, which keeps the
// email quick to load and under the upload limit. GIFs are left alone so
// animation survives.
function prepareImage(dataUrl){
  const type = (/^data:([^;,]+)/.exec(dataUrl) || [])[1] || '';
  const bytes = Math.floor((dataUrl.length - dataUrl.indexOf(',') - 1) * 3 / 4);
  if (type === 'image/gif') return Promise.resolve(dataUrl);
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onerror = () => reject(new Error('One of the images could not be opened.'));
    img.onload = () => {
      const keep = ['image/jpeg', 'image/png'].includes(type) && img.naturalWidth <= MAX_WIDTH && bytes <= KEEP_BYTES;
      if (keep) return resolve(dataUrl);
      const scale = Math.min(1, MAX_WIDTH / img.naturalWidth);
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(img.naturalWidth * scale);
      canvas.height = Math.round(img.naturalHeight * scale);
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#ffffff';                  // JPEG has no transparency
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      resolve(canvas.toDataURL('image/jpeg', 0.86));
    };
    img.src = dataUrl;
  });
}

// ---------------------------------------------------------------------------
// Dialog
// ---------------------------------------------------------------------------

function el(tag, cls, text){
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

function button(label, cls, onclick){
  const b = el('button', 'btn ' + cls, label);
  b.type = 'button';
  b.onclick = onclick;
  return b;
}

function setView(body, actions){
  $('mc-body').replaceChildren(...body);
  $('mc-actions').replaceChildren(...actions);
}

function close(){ if (!mc.busy) $('mc-dialog').close(); }

async function open(){
  mc.draft = null;
  if (!mc.password) mc.password = storedPassword();
  setView([el('p', 'mc-muted', 'Checking the Mailchimp connection…')], [button('Cancel', 'ghost', close)]);
  $('mc-dialog').showModal();
  if (!(await isConfigured())) return showPrivate();
  showReady();
}

function showPrivate(){
  setView([
    el('p', '', 'This studio’s Mailchimp connection is private to its owner.'),
    el('p', 'mc-muted', 'To use the email in your own Mailchimp account, choose Copy for Mailchimp and paste it into a “Code your own” campaign.')
  ], [button('Close', 'primary', close)]);
}

function summaryRow(label, value, warn){
  const row = el('div', 'mc-row' + (warn ? ' warn' : ''));
  row.append(el('span', 'mc-label', label), el('span', 'mc-value', value));
  return row;
}

function showReady(error){
  const out = S.exportForDraft();
  const images = S.localImages();
  const body = [];
  if (error) body.push(el('p', 'notice warn', error));

  const list = el('div', 'mc-summary');
  list.append(
    summaryRow('Subject', out.subject || 'None yet — add one before creating the draft', !out.subject),
    summaryRow('Preview text', out.preheader || 'None (optional)')
  );
  if (images.length) list.append(summaryRow('Images', images.length === 1 ? '1 local image will be uploaded to Mailchimp' : images.length + ' local images will be uploaded to Mailchimp'));
  // Each local image is one of the panel's problems until it is uploaded,
  // which this is about to do.
  const leftOut = Math.max(0, (out.leftOut || 0) - images.length);
  if (leftOut) list.append(summaryRow('Left out', leftOut + (leftOut === 1 ? ' incomplete item' : ' incomplete items') + ' — see the panel', true));
  body.push(list);
  if (out.error) body.push(el('p', 'notice warn', out.error));

  let input, remember;
  if (!mc.password){
    const wrap = el('div', 'mc-password');
    const label = el('label', 'field-label', 'Studio password');
    input = el('input');
    input.type = 'password';
    input.id = 'mc-password';
    input.autocomplete = 'current-password';
    label.htmlFor = 'mc-password';
    const rem = el('label', 'mc-remember');
    remember = el('input');
    remember.type = 'checkbox';
    remember.checked = true;
    rem.append(remember, document.createTextNode(' Remember on this computer'));
    wrap.append(label, input, rem);
    body.push(wrap);
    input.onkeydown = e => { if (e.key === 'Enter'){ e.preventDefault(); go(); } };
  }

  if (!input){
    const forget = el('button', 'link-btn mc-forget', 'Use a different password');
    forget.type = 'button';
    forget.onclick = () => { mc.password = ''; storePassword(''); showReady(); };
    body.push(forget);
  }
  body.push(el('p', 'mc-muted', 'The draft copies the audience and settings of your last sent campaign. Nothing is sent: you check it and send it in Mailchimp.'));

  const create = button('Create draft', 'primary', () => go());
  create.disabled = !out.subject || !!out.error;
  setView(body, [button('Cancel', 'ghost', close), create]);
  if (input) setTimeout(() => input.focus(), 30);

  async function go(){
    if (create.disabled) return;
    if (input){
      if (!input.value){ input.focus(); return; }
      mc.password = input.value;
      if (remember.checked) storePassword(mc.password);
    }
    await run();
  }
}

function progress(text){
  setView([el('p', 'mc-muted mc-progress', text)], [button('Cancel', 'ghost', close)]);
  $('mc-actions').firstChild.disabled = true;
}

async function run(){
  mc.busy = true;
  try {
    progress('Checking the password…');
    await api('check');

    const images = S.localImages();
    for (let i = 0; i < images.length; i++){
      progress(images.length === 1 ? 'Uploading the image…' : 'Uploading image ' + (i + 1) + ' of ' + images.length + '…');
      const data = await prepareImage(images[i].data);
      const up = await api('upload', { name: images[i].name, data });
      S.applyImageUrl(images[i].key, up.url);   // the hosted link now lives in the email, and stays
    }

    const out = S.exportForDraft();
    if (out.error) throw new Error(out.error);
    progress('Creating the draft…');
    mc.draft = await api('draft', { subject: out.subject, preheader: out.preheader, html: out.html, title: out.title });
    mc.busy = false;
    showDone();
  } catch (err){
    mc.busy = false;
    if (err.status === 401){ mc.password = ''; storePassword(''); }
    showReady(err.message);
  }
}

function showDone(){
  const d = mc.draft;
  const from = d.from || {};
  const body = [
    el('p', 'notice good', 'Draft created in Mailchimp. Nothing has been sent.'),
  ];
  const list = el('div', 'mc-summary');
  if (from.audience) list.append(summaryRow('Audience', from.audience + (from.recipients ? ' · ' + from.recipients.toLocaleString() + ' contacts' : '')));
  if (d.testTo) list.append(summaryRow('Tests go to', d.testTo));
  list.append(summaryRow('Settings from', '“' + from.title + '”' + (from.sentAt ? ', sent ' + new Date(from.sentAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '')));
  body.push(list);
  body.push(el('p', 'mc-muted', 'Open it in Mailchimp to check the audience and send it. Send yourself a test first to see it as subscribers will.'));

  const actions = [button('Close', 'ghost', close)];
  if (d.testTo){
    const test = button('Send me a test', 'ghost', async () => {
      test.disabled = true;
      test.textContent = 'Sending…';
      try {
        await api('test', { id: d.id });
        test.textContent = 'Test sent ✓';
      } catch (err){
        test.disabled = false;
        test.textContent = 'Send me a test';
        S.showToast(err.message);
      }
    });
    actions.push(test);
  }
  const openLink = el('a', 'btn primary', 'Open in Mailchimp');
  openLink.href = d.editUrl;
  openLink.target = '_blank';
  openLink.rel = 'noopener noreferrer';
  actions.push(openLink);
  setView(body, actions);
}

$('btn-draft').onclick = open;
$('mc-dialog').addEventListener('cancel', e => { if (mc.busy) e.preventDefault(); });

})();
