(function(){
'use strict';
// Email studio — one screen, two modes.
//
//   Simple  the caption is the email. Nothing is extracted; the optional fields
//           are whatever the volunteer chooses to type. Live as you type.
//   Smart   caption-parser.js reads the caption and fills what it recognises,
//           showing where each value came from so the job is to skim and correct.
//
// Both modes produce the same result shape, so everything below this line —
// fields, preview, export — runs the same either way. Nothing is ever sent.

const EB = window.EmailBuilder;
const CP = window.CaptionParser;
const PT = window.Passthrough;
const PR = window.EmailPrune;

const $ = id => document.getElementById(id);

// ---------------------------------------------------------------------------
// Field vocabulary
// ---------------------------------------------------------------------------

const LABELS = {
  title: 'Event name', eyebrow: 'Small line above the title', date: 'Date', time: 'Time',
  venue: 'Venue', greeting: 'Greeting', para1: 'Opening message', para2: 'Programme & details',
  signoff: 'Sign-off', quote: 'Quotation', quoteAttr: 'Attribution', ctaLabel: 'Button text',
  ctaUrl: 'Registration link', ctaNote: 'Note below the button', streamLabel: 'Livestream text',
  streamUrl: 'Livestream link', preheader: 'Preview text', posterUrl: 'Poster image URL',
  logoUrl: 'Logo URL', documents: 'PDF documents'
};

const PLACEHOLDERS = {
  title: 'Kārtikā Pūjā', date: 'Thursday, 6 August 2026', time: '7.00 p.m.',
  venue: 'MA Centre, 3 Hindoo Road, Singapore', ctaLabel: 'Register',
  greeting: 'Dear Devotee,', signoff: 'Amriteswari Society Singapore',
  quoteAttr: 'Amma', streamLabel: 'youtube.com/@AmmaSingapore'
};

const HINTS = {
  posterUrl: 'Paste the hosted URL from Mailchimp’s Content Studio. 1200 × 1500 px suits the layouts.',
  logoUrl: 'Leave blank to use the Society logo, which is already included.',
  quote: 'Only ever a quotation that is already in your caption, with its original attribution.',
  preheader: 'The short line shown beside the subject in the inbox. Left blank, it is assembled from your details.'
};

const LONG = ['para1', 'para2', 'quote', 'ctaNote', 'preheader'];
const SOFT_MAX = { preheader: 90 };
const IMAGE_FIELDS = ['posterUrl', 'logoUrl'];
const REQUIRED = ['title', 'date', 'time', 'venue'];

// What the editor column shows, per mode. Smart mode mirrors the parser's own
// groupings; simple mode leads with the handful of details people actually add.
const LAYOUT_SIMPLE = [
  { kind: 'section', name: 'Details', note: 'All optional', fields: ['title', ['date', 'time'], 'venue', 'ctaUrl', 'ctaLabel'] },
  { kind: 'block', id: 'more', name: 'More details', fields: ['eyebrow', 'greeting', 'quote', 'quoteAttr', 'streamUrl', 'streamLabel', 'ctaNote', 'signoff'] },
  { kind: 'block', id: 'images', name: 'Poster & logo', fields: ['posterUrl', 'logoUrl'] },
  { kind: 'inbox', id: 'inbox', name: 'Subject & preview text', fields: ['preheader'] }
];

const LAYOUT_SMART = [
  { kind: 'section', name: 'Event details', note: 'The what, when & where', fields: ['title', ['date', 'time'], 'venue'] },
  { kind: 'block', id: 'message', name: 'Message', open: true, fields: ['greeting', 'para1', 'para2', 'signoff'] },
  { kind: 'block', id: 'links', name: 'Registration & links', fields: ['ctaLabel', 'ctaUrl', 'ctaNote', 'streamLabel', 'streamUrl'] },
  { kind: 'block', id: 'quote', name: 'Quotation', fields: ['quote', 'quoteAttr'] },
  { kind: 'block', id: 'images', name: 'Poster & logo', fields: ['posterUrl', 'logoUrl'] },
  { kind: 'block', id: 'more', name: 'More', fields: ['eyebrow'] },
  { kind: 'inbox', id: 'inbox', name: 'Subject & preview text', fields: ['preheader'] }
];

const MODE_NOTES = {
  simple: 'Your caption becomes the email, word for word. Add any details below — every one of them is optional.',
  smart: 'Reads the caption and fills in the date, time, venue and body copy it recognises. Check what it found.',
  custom: 'Design the email block by block. Click any text in the preview to edit it, select a block to change its look, and drag it to move it.'
};

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------

let state = {
  mode: 'smart',
  caption: '',
  result: null,
  fields: {},
  provenance: {},
  confidence: {},
  extras: {},           // simple mode: only what the volunteer typed
  stale: false,         // smart mode: the caption was edited after it was read
  themeId: 'karthika',
  templateId: 'event',
  variant: 'announcement',
  subject: '',
  autoTheme: true,
  autoDesign: true,
  mobile: false,
  localPoster: '',      // data: URI — preview only, never exported
  localPosterName: '',
  documents: []
};

function fieldLayout(){ return state.mode === 'simple' ? LAYOUT_SIMPLE : LAYOUT_SMART; }

function allFieldNames(){
  return fieldLayout().reduce((acc, group) => acc.concat(group.fields.flat()), []);
}

// ---------------------------------------------------------------------------
// Mode
// ---------------------------------------------------------------------------

function setMode(mode, opts){
  clearTimeout(captionTimer);   // drop any pending re-read from the mode being left
  state.stale = false;
  state.mode = mode;
  syncMode(false);
  $('read-row').hidden = mode !== 'smart';
  $('audit-block').hidden = mode !== 'smart';
  $('caption').placeholder = mode === 'simple'
    ? 'Paste your caption here.\n\nIt becomes the body of the email exactly as written.'
    : 'Paste your caption here, then choose “Read the caption”.';

  if (mode === 'simple') applySimple();
  else if (!(opts && opts.silent)) {
    // Coming from simple mode with text already pasted: read it straight away
    // rather than leaving the volunteer staring at an unchanged screen.
    if ($('caption').value.trim()) runSmart();
    else renderAll();
  }
}

// Marks the switch without changing anything else. Customize sits beside
// Simple and Smart; it is on while the block editor is open.
function syncMode(custom){
  const on = custom ? 'custom' : state.mode;
  document.querySelectorAll('[data-mode]').forEach(btn => {
    btn.setAttribute('aria-checked', String(btn.dataset.mode === on));
  });
  $('mode-note').textContent = MODE_NOTES[on];
}

document.querySelectorAll('[data-mode]').forEach(btn => {
  btn.onclick = () => {
    const mode = btn.dataset.mode;
    if (mode === 'custom'){ if (!customizing()) window.CustomStudio.open(); return; }
    if (customizing()) window.CustomStudio.leave();
    if (state.mode !== mode) setMode(mode);
  };
});

// ---------------------------------------------------------------------------
// Simple mode — the caption is the email
// ---------------------------------------------------------------------------

// Tells an edit from a replacement by how much of the old text survives at the
// head and the tail. Fixing a typo leaves nearly all of it in place; pasting
// something new leaves almost none. It judges how much changed, never what the
// words mean.
function isReplacement(before, after){
  const a = String(before || '').trim();
  const b = String(after || '').trim();
  if (!a) return false;                 // there was nothing to lose
  if (!b) return true;                  // the box was emptied
  let head = 0;
  while (head < a.length && head < b.length && a[head] === b[head]) head++;
  let tail = 0;
  while (tail < a.length - head && tail < b.length - head &&
         a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++;
  return (head + tail) < Math.min(a.length, b.length) * 0.5;
}

function applySimple(){
  // A debounced call can land after the volunteer has switched to Smart mode.
  // Letting it through would quietly wipe everything the parser just filled in.
  if (state.mode !== 'simple') return;
  const caption = $('caption').value;
  // Details typed for one caption must not go out describing a different one.
  // Editing the text you already had keeps them; replacing it does not.
  if (isReplacement(state.caption, caption)){
    state.extras = {};
    state.subject = '';
  }
  state.caption = caption;
  const result = PT.passthrough(caption, Object.assign({ variant: state.variant }, state.extras));

  state.result = result;
  state.fields = result.fields;
  state.provenance = result.provenance;
  state.confidence = result.confidence;
  if (state.autoTheme) suggestTheme(caption);
  if (!result.subjects.includes(state.subject)) state.subject = result.subjects[0] || state.subject;
  renderAll();
}

// A palette suggestion is a colour choice, not a claim about the text, so it is
// safe to make in a mode that otherwise reads nothing.
function suggestTheme(text){
  const hit = (CP.THEME_MAP || []).find(t => t.re.test(text || ''));
  if (hit) state.themeId = hit.id;
}

// ---------------------------------------------------------------------------
// Smart mode — the parser fills what it recognises
// ---------------------------------------------------------------------------

// Drops everything the parser lifted out of a caption that is no longer in the
// box. A field the volunteer typed themselves is theirs, and is left alone.
function clearParsedFields(){
  allFieldNames().forEach(name => {
    if (state.provenance[name] === 'edited') return;
    state.fields[name] = '';
    state.provenance[name] = 'empty';
    state.confidence[name] = 0;
  });
  if (state.result){
    // The subject suggestions were built from the old caption as well.
    if (state.result.subjects.includes(state.subject)) state.subject = '';
    state.result.subjects = [];
    state.result.warnings = [];
    state.result.unusedText = [];
    state.result.extraLinks = [];
  }
}

function runSmart(opts){
  // Smart mode only, guarded here so every entry point is covered — the button,
  // the keyboard shortcut and the alert action. Parsing while Simple is active
  // would fill the fields from the parser, only for the next keystroke to
  // overwrite them from the caption: a confusing half-and-half state.
  if (state.mode !== 'smart') return;
  const caption = $('caption').value;
  const o = opts || {};
  if (!caption.trim()){
    showToast('Paste a caption first, or switch to Simple and write the email here.');
    $('caption').focus();
    return;
  }

  // A different caption starts fresh; re-reading the same one keeps the
  // volunteer's images, PDFs and chosen design. This has to be decided before
  // state.caption is reassigned below, or every read looks like a re-read.
  const sameCaption = caption === state.caption;
  if (!sameCaption){
    state.autoTheme = true;
    state.autoDesign = true;
    state.localPoster = '';
    state.localPosterName = '';
    state.documents = [];
  }
  const keep = sameCaption ? { posterUrl: state.fields.posterUrl, logoUrl: state.fields.logoUrl } : {};
  const keepProv = sameCaption ? { posterUrl: state.provenance.posterUrl, logoUrl: state.provenance.logoUrl } : {};

  state.caption = caption;
  const result = CP.parseCaption(caption, { variant: o.variant || null, utm: false });

  state.result = result;
  state.fields = Object.assign({}, result.fields, keep);
  state.provenance = Object.assign({}, result.provenance, keepProv);
  state.confidence = result.confidence;
  state.variant = result.variant;
  if (state.autoTheme) state.themeId = result.themeId;
  if (state.autoDesign && result.fields.layout && result.fields.layout !== 'newsletter'){
    state.templateId = result.fields.layout === 'event' && !state.fields.posterUrl ? 'event-editorial' : result.fields.layout;
  }
  state.subject = result.subjects[0] || '';
  state.stale = false;
  renderAll();
}

$('btn-read').onclick = () => runSmart();
$('confirm-reset').onclick = () => { $('reset-dialog').close(); runSmart({ reset: true }); showToast('Read again from your caption.'); };
$('cancel-reset').onclick = () => $('reset-dialog').close();

// ---------------------------------------------------------------------------
// Caption input
// ---------------------------------------------------------------------------

let captionTimer;
$('caption').addEventListener('input', () => {
  updateCaptionMeta();
  if (state.mode === 'simple'){
    clearTimeout(captionTimer);
    captionTimer = setTimeout(applySimple, 130);
  } else if (state.result && $('caption').value !== state.caption){
    $('read-hint').textContent = 'Caption changed — read it again to update.';
    // What the parser pulled out of the OLD caption no longer describes what is
    // in the box. Clearing it once, the moment the two diverge, is what stops a
    // previous caption's date from riding along into this email.
    if (!state.stale){
      state.stale = true;
      clearParsedFields();
      renderAll();
    }
  }
});

$('caption').addEventListener('keydown', e => {
  if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && state.mode === 'smart'){ e.preventDefault(); runSmart(); }
});

function updateCaptionMeta(){
  const n = $('caption').value.length;
  $('caption-count').textContent = n ? n.toLocaleString() + ' characters' : '';
  if (state.mode === 'smart' && (!state.result || $('caption').value === state.caption)) $('read-hint').textContent = '';
}

$('btn-clear').onclick = () => {
  $('caption').value = '';
  $('example-select').value = '';
  updateCaptionMeta();
  if (state.mode === 'simple') applySimple();
  $('caption').focus();
};

(function initExamples(){
  const select = $('example-select');
  (window.EXAMPLES || []).forEach(ex => {
    const option = document.createElement('option');
    option.value = ex.id;
    option.textContent = ex.name;
    select.appendChild(option);
  });
  select.onchange = () => {
    const ex = (window.EXAMPLES || []).find(item => item.id === select.value);
    if (!ex) return;
    $('caption').value = ex.caption;
    updateCaptionMeta();
    if (state.mode === 'simple') applySimple(); else runSmart();
    $('caption').focus();
  };
})();

// ---------------------------------------------------------------------------
// Alerts — only ever about things the volunteer did not choose
// ---------------------------------------------------------------------------

function tierOf(name){
  // Simple mode extracts nothing, so there is nothing to second-guess and
  // every field is legitimately optional.
  if (state.mode === 'simple') return 'sure';
  const filled = String(state.fields[name] || '').trim();
  if (!filled) return REQUIRED.includes(name) ? 'missing' : 'sure';
  if (state.provenance[name] === 'edited' || state.provenance[name] === 'derived') return 'sure';
  const c = state.confidence[name];
  return c == null || c >= 0.8 ? 'sure' : 'check';
}

function reviewItems(){
  const items = [];
  if (state.mode === 'smart' && state.stale){
    items.push({ field: 'read', message: 'The caption changed, so the details read from the old one were cleared. Read the caption again to fill them in.' });
  }
  const pending = state.documents.filter(doc => !doc.title.trim() || !EB.documentUrl(doc.url));
  if (pending.length){
    items.push({ field: 'documents', message: pending.length + (pending.length === 1 ? ' PDF needs' : ' PDFs need') + ' a title and a link before export.' });
  }
  if (state.mode === 'simple') return items;

  REQUIRED.forEach(field => {
    if (!String(state.fields[field] || '').trim()) items.push({ field, message: 'No ' + LABELS[field].toLowerCase() + ' found — add one.' });
  });
  (state.result.warnings || []).forEach(w => {
    if (['NO_TITLE', 'NO_DATE', 'NO_TIME', 'NO_VENUE', 'UNUSED_TEXT'].includes(w.code)) return;
    if (w.code === 'CTA_URL_MISSING' && state.fields.ctaUrl.trim()) return;
    if (w.code === 'QUOTE_UNATTRIBUTED' && (!state.fields.quote.trim() || state.fields.quoteAttr.trim())) return;
    if (w.code === 'NO_BODY' && (state.fields.para1.trim() || state.fields.para2.trim())) return;
    if (['DATE_IN_PAST', 'WEEKDAY_MISMATCH'].includes(w.code) && state.provenance.date === 'edited') return;
    items.push(w);
  });
  if (state.provenance.date === 'edited' && state.fields.date.trim()){
    CP.parseCaption('Event\n📅 ' + state.fields.date, {}).warnings
      .filter(w => ['DATE_IN_PAST', 'WEEKDAY_MISMATCH'].includes(w.code))
      .forEach(w => items.push(w));
  }
  if (state.fields.quote.trim() && !state.fields.quoteAttr.trim() && !items.some(w => w.field === 'quoteAttr')){
    items.push({ field: 'quoteAttr', message: 'This quotation has no attribution.' });
  }
  const omitted = coverageOmissions();
  if (omitted.length) items.push({ field: 'audit', message: omitted.length + ' part(s) of the caption had nowhere to go.' });
  allFieldNames().forEach(field => {
    if (tierOf(field) === 'check' && !items.some(w => w.field === field)){
      items.push({ field, message: 'Check the ' + LABELS[field].toLowerCase() + '.' });
    }
  });
  return items;
}

function renderAlerts(){
  const items = reviewItems();
  const holder = $('alerts');
  holder.replaceChildren();
  holder.hidden = !items.length;
  items.forEach(w => {
    const row = document.createElement('div');
    row.className = 'alert';
    const p = document.createElement('p');
    p.textContent = w.message;
    row.appendChild(p);
    const btn = document.createElement('button');
    btn.className = 'link-btn';
    btn.textContent = w.field === 'audit' ? 'Compare' : w.field === 'read' ? 'Read the caption' : 'Fix';
    btn.onclick = () => focusField(w.field);
    row.appendChild(btn);
    holder.appendChild(row);
  });
}

function focusField(name){
  if (name === 'read'){ runSmart(); return; }
  if (name === 'documents'){ focusDocuments(); return; }
  if (name === 'audit'){
    $('audit-block').open = true;
    $('audit-block').scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    return;
  }
  const input = $('f-' + name);
  if (!input) return;
  for (let p = input.parentElement; p; p = p.parentElement) if (p.tagName === 'DETAILS') p.open = true;
  input.focus();
  input.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}

// ---------------------------------------------------------------------------
// Fields
// ---------------------------------------------------------------------------

function renderFields(){
  const open = new Map(Array.from(document.querySelectorAll('[data-block]')).map(el => [el.dataset.block, el.open]));
  const holder = $('fields');
  holder.replaceChildren();

  fieldLayout().forEach(group => {
    if (group.kind === 'section'){
      const section = document.createElement('div');
      section.className = 'section';
      const head = document.createElement('div');
      head.className = 'section-head';
      const h2 = document.createElement('h2');
      h2.textContent = group.name;
      head.appendChild(h2);
      if (group.note){
        const small = document.createElement('small');
        small.textContent = group.note;
        head.appendChild(small);
      }
      section.appendChild(head);
      group.fields.forEach(f => section.appendChild(renderFieldEntry(f)));
      holder.appendChild(section);
      return;
    }

    const block = document.createElement('details');
    block.className = 'block';
    block.dataset.block = group.id;
    block.open = open.has(group.id) ? open.get(group.id) : !!group.open;
    const summary = document.createElement('summary');
    const name = document.createElement('span');
    name.textContent = group.name;
    summary.append(name, chevron());
    const body = document.createElement('div');
    body.className = 'block-body';
    if (group.kind === 'inbox') body.appendChild(subjectPicker());
    group.fields.forEach(f => body.appendChild(renderFieldEntry(f)));
    block.append(summary, body);
    holder.appendChild(block);
  });

  if (state.mode === 'smart') renderVariantPicker();
}

function renderFieldEntry(entry){
  if (!Array.isArray(entry)) return fieldRow(entry);
  const pair = document.createElement('div');
  pair.className = 'fld-pair';
  entry.forEach(name => pair.appendChild(fieldRow(name)));
  return pair;
}

function chevron(){
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', 'icon chev');
  svg.setAttribute('aria-hidden', 'true');
  const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
  use.setAttribute('href', '#i-chevron');
  svg.appendChild(use);
  return svg;
}

function fieldRow(name){
  const wrap = document.createElement('div');
  wrap.className = 'fld ' + tierOf(name);

  const label = document.createElement('label');
  label.htmlFor = 'f-' + name;
  const fname = document.createElement('span');
  fname.className = 'fname';
  fname.textContent = LABELS[name] || name;
  label.appendChild(fname);
  const chip = document.createElement('span');
  chip.className = 'chip';
  label.appendChild(chip);
  const count = document.createElement('span');
  count.className = 'count';
  label.appendChild(count);
  wrap.appendChild(label);

  const long = LONG.includes(name);
  const input = document.createElement(long ? 'textarea' : 'input');
  if (!long) input.type = /Url$/.test(name) ? 'url' : 'text';
  if (long) input.rows = name === 'para2' ? 6 : name === 'preheader' ? 2 : 4;
  input.id = 'f-' + name;
  input.value = state.fields[name] || '';
  input.placeholder = /Url$/.test(name) ? 'https://' : (PLACEHOLDERS[name] || '');
  wrap.appendChild(input);

  const updateChip = () => {
    const tier = tierOf(name);
    chip.textContent = tier === 'check' ? 'Check' : tier === 'missing' ? 'Needed' : '';
  };
  const updateCount = () => {
    const max = SOFT_MAX[name];
    count.textContent = max ? input.value.length + ' / ' + max : '';
    count.style.color = max && input.value.length > max ? 'var(--red)' : 'var(--muted)';
  };
  updateChip();
  updateCount();

  input.addEventListener('input', () => {
    if (state.mode === 'simple'){
      state.extras[name] = input.value;
      applySimpleQuietly();
    } else {
      state.fields[name] = input.value;
      state.provenance[name] = 'edited';
    }
    wrap.className = 'fld ' + tierOf(name);
    updateChip();
    updateCount();
    if (IMAGE_FIELDS.includes(name)) refreshImageNotes();
    renderAlerts();
    if (state.mode === 'smart') renderCoverage();
    renderOutput();
  });

  if (HINTS[name]){
    const hint = document.createElement('p');
    hint.className = 'hint';
    hint.id = 'hint-' + name;
    hint.textContent = HINTS[name];
    input.setAttribute('aria-describedby', hint.id);
    wrap.appendChild(hint);
  }
  if (name === 'posterUrl') wrap.appendChild(localPosterPicker());
  if (IMAGE_FIELDS.includes(name)) wrap.appendChild(imageNote(name));
  return wrap;
}

// Recompute the passthrough result without rebuilding the inputs, so the field
// being typed into keeps its cursor.
function applySimpleQuietly(){
  const result = PT.passthrough($('caption').value, Object.assign({ variant: state.variant }, state.extras));
  state.result = result;
  state.fields = result.fields;
  state.provenance = result.provenance;
  state.confidence = result.confidence;
}

function renderVariantPicker(){
  const wrap = document.createElement('div');
  wrap.className = 'fld';
  const label = document.createElement('label');
  label.htmlFor = 'f-variant';
  label.innerHTML = '<span class="fname">Email purpose</span>';
  const select = document.createElement('select');
  select.id = 'f-variant';
  ['announcement', 'reminder', 'last-call', 'today', 'thank-you'].forEach(id => {
    const v = CP.VARIANTS.find(item => item.id === id);
    if (!v) return;
    const option = document.createElement('option');
    option.value = v.id;
    option.textContent = v.name;
    option.selected = v.id === state.variant;
    select.appendChild(option);
  });
  select.onchange = () => {
    const result = CP.parseCaption(state.caption, { variant: select.value, utm: false });
    const custom = !state.result.subjects.includes(state.subject);
    state.variant = select.value;
    ['eyebrow', 'ctaLabel'].forEach(field => {
      if (state.provenance[field] !== 'edited'){
        state.fields[field] = result.fields[field];
        state.provenance[field] = result.provenance[field];
      }
    });
    state.result.subjects = result.subjects;
    if (!custom) state.subject = result.subjects[0] || '';
    renderAll();
    showToast('Purpose updated — your own edits are kept.');
  };
  const hint = document.createElement('p');
  hint.className = 'hint';
  hint.textContent = 'Sets the small line above the title, the button text and the suggested subjects.';
  wrap.append(label, select, hint);
  const section = $('fields').querySelector('.section');
  if (section) section.appendChild(wrap);
}

// ---------------------------------------------------------------------------
// Poster
// ---------------------------------------------------------------------------

// Lets the layout be judged before the poster is hosted anywhere. Preview only:
// a local file becomes a data: URI, which Gmail refuses to render and which blew
// past the 102 KB clipping limit once already, so it never reaches the export.
function localPosterPicker(){
  const row = document.createElement('div');
  row.className = 'row';
  row.style.marginTop = '7px';

  const pick = document.createElement('label');
  pick.className = 'image-upload';
  pick.textContent = state.localPoster ? 'Choose a different preview image' : '+ Preview a local image';

  const file = document.createElement('input');
  file.type = 'file';
  file.accept = 'image/*';
  file.className = 'file-input';
  file.setAttribute('aria-label', 'Choose a local poster to preview');
  file.onchange = () => {
    const f = file.files && file.files[0];
    if (!f) return;
    if (!f.type.startsWith('image/')){ showToast('Choose an image file for the poster.'); return; }
    const reader = new FileReader();
    reader.onerror = () => showToast('That image could not be opened. Try another file.');
    reader.onload = () => {
      state.localPoster = String(reader.result);
      state.localPosterName = f.name;
      renderFields();
      renderOutput();
    };
    reader.readAsDataURL(f);
  };
  pick.appendChild(file);
  row.appendChild(pick);

  if (state.localPoster){
    const nm = document.createElement('span');
    nm.style.cssText = 'font-size:11px; color:var(--muted);';
    nm.textContent = state.localPosterName + ' — preview only';
    row.appendChild(nm);
    row.appendChild(tinyBtn('Remove', () => {
      state.localPoster = '';
      state.localPosterName = '';
      renderFields();
      renderOutput();
    }));
  }
  return row;
}

function imageNote(name){
  const el = document.createElement('p');
  el.className = 'notice warn';
  el.dataset.imageNote = name;
  setImageNoteText(el, name);
  return el;
}

function setImageNoteText(el, name){
  if (state.fields[name]){ el.hidden = true; return; }
  el.hidden = false;
  el.className = 'notice ' + (name === 'logoUrl' ? 'good' : 'warn');
  el.textContent = name === 'logoUrl'
    ? 'The Society logo is included automatically.'
    : state.localPoster
      ? 'Preview only. Upload this poster in Mailchimp after copying, or paste its hosted URL above.'
      : 'You can add the poster later in Mailchimp — a placeholder holds its place.';
}

function refreshImageNotes(){
  IMAGE_FIELDS.forEach(name => {
    const el = document.querySelector('[data-image-note="' + name + '"]');
    if (el) setImageNoteText(el, name);
  });
}

// ---------------------------------------------------------------------------
// Subject & preview text
// ---------------------------------------------------------------------------

function subjectPicker(){
  const holder = document.createElement('div');
  holder.style.marginBottom = '12px';
  const options = (state.result && state.result.subjects) || [];

  if (!options.length){
    const note = document.createElement('p');
    note.className = 'hint';
    note.textContent = 'Add an event name and subject suggestions will appear here.';
    holder.appendChild(note);
  }

  options.forEach(s => {
    const lab = document.createElement('label');
    lab.className = 'subj';
    const radio = document.createElement('input');
    radio.type = 'radio';
    radio.name = 'subject';
    radio.checked = state.subject === s;
    radio.onchange = () => { state.subject = s; renderInboxPreview(); };
    lab.appendChild(radio);
    lab.appendChild(document.createTextNode(s));
    const len = document.createElement('span');
    len.className = 'len';
    len.textContent = s.length;
    lab.appendChild(len);
    holder.appendChild(lab);
  });

  const custom = document.createElement('label');
  custom.className = 'subj';
  const radio = document.createElement('input');
  radio.type = 'radio';
  radio.name = 'subject';
  radio.checked = !options.includes(state.subject);
  radio.setAttribute('aria-label', 'Use my own subject');
  const text = document.createElement('input');
  text.type = 'text';
  text.placeholder = 'Write your own subject…';
  text.setAttribute('aria-label', 'Custom subject line');
  text.value = options.includes(state.subject) ? '' : state.subject;
  text.oninput = () => { radio.checked = true; state.subject = text.value; renderInboxPreview(); };
  radio.onchange = () => { state.subject = text.value; text.focus(); renderInboxPreview(); };
  custom.append(radio, text);
  holder.appendChild(custom);

  const row = document.createElement('div');
  row.className = 'row';
  row.appendChild(tinyBtn('Copy subject', () => copyText(state.subject, () => showToast('Subject copied.'))));
  row.appendChild(tinyBtn('Copy preview text', () => copyText(state.fields.preheader || '', () => showToast('Preview text copied.'))));
  holder.appendChild(row);
  return holder;
}

// ---------------------------------------------------------------------------
// PDF documents
// ---------------------------------------------------------------------------

let documentSequence = 0;

function focusDocuments(id){
  $('documents-block').open = true;
  const doc = state.documents.find(item => item.id === id)
    || state.documents.find(item => !item.title.trim() || !EB.documentUrl(item.url))
    || state.documents[0];
  const target = doc ? $('doc-' + (doc.title.trim() ? 'url-' : 'title-') + doc.id) : $('btn-add-document');
  if (!target) return;
  target.focus();
  target.scrollIntoView({ block: 'nearest' });
}

function renderDocumentStatus(){
  const ready = state.documents.filter(doc => doc.title.trim() && EB.documentUrl(doc.url)).length;
  const pending = state.documents.length - ready;
  $('documents-summary').textContent = state.documents.length
    ? state.documents.length + (state.documents.length === 1 ? ' PDF' : ' PDFs') + (pending ? ' · ' + pending + ' to finish' : ' · ready')
    : 'None';
}

function documentChanges(){
  renderDocumentStatus();
  renderAlerts();
  if (state.mode === 'smart') renderCoverage();
  renderOutput();
}

function renderDocuments(){
  const holder = $('documents-list');
  holder.replaceChildren();

  state.documents.forEach((doc, index) => {
    const card = document.createElement('div');
    card.className = 'pdf-card';
    const head = document.createElement('div');
    head.className = 'pdf-head';
    const number = document.createElement('span');
    number.textContent = 'PDF ' + (index + 1);
    head.appendChild(number);

    const actions = document.createElement('div');
    actions.className = 'pdf-actions';
    const move = delta => {
      const next = index + delta;
      [state.documents[index], state.documents[next]] = [state.documents[next], state.documents[index]];
      renderDocuments();
      documentChanges();
      $('doc-title-' + doc.id).focus();
    };
    const up = tinyBtn('↑', () => move(-1));
    up.disabled = index === 0;
    up.setAttribute('aria-label', 'Move PDF ' + (index + 1) + ' up');
    const down = tinyBtn('↓', () => move(1));
    down.disabled = index === state.documents.length - 1;
    down.setAttribute('aria-label', 'Move PDF ' + (index + 1) + ' down');
    const remove = tinyBtn('Remove', () => {
      state.documents = state.documents.filter(item => item.id !== doc.id);
      renderDocuments();
      documentChanges();
      $('btn-add-document').focus();
    });
    remove.setAttribute('aria-label', 'Remove PDF ' + (index + 1));
    actions.append(up, down, remove);
    head.appendChild(actions);
    card.appendChild(head);

    const note = document.createElement('p');
    note.className = 'hint';
    note.id = 'doc-note-' + doc.id;
    let urlInput;
    const updateNote = () => {
      const valid = !!EB.documentUrl(doc.url);
      note.textContent = doc.url.trim() && !valid ? 'Use a full https:// link from Mailchimp or your file host.'
        : !valid ? 'Paste this PDF’s link from Mailchimp’s Content Studio.'
        : !doc.title.trim() ? 'Add a title so readers know what they are opening.'
        : 'Ready to include.';
      note.className = 'hint' + (valid && doc.title.trim() ? ' ready' : '');
      urlInput.setAttribute('aria-invalid', String(!!doc.url.trim() && !valid));
    };

    ['title', 'url'].forEach(field => {
      const wrap = document.createElement('div');
      wrap.className = 'fld';
      const label = document.createElement('label');
      label.htmlFor = 'doc-' + field + '-' + doc.id;
      label.innerHTML = '<span class="fname">' + (field === 'title' ? 'Title' : 'Link') + '</span>';
      const input = document.createElement('input');
      input.type = field === 'url' ? 'url' : 'text';
      input.id = label.htmlFor;
      input.value = doc[field];
      input.placeholder = field === 'title' ? 'Meeting agenda' : 'https://…';
      if (field === 'url'){ urlInput = input; input.setAttribute('aria-describedby', note.id); }
      input.oninput = () => { doc[field] = input.value; updateNote(); documentChanges(); };
      wrap.append(label, input);
      card.appendChild(wrap);
    });

    updateNote();
    card.appendChild(note);
    holder.appendChild(card);
  });

  renderDocumentStatus();
}

$('btn-add-document').onclick = () => {
  const doc = { id: ++documentSequence, title: '', url: '' };
  state.documents.push(doc);
  renderDocuments();
  documentChanges();
  focusDocuments(doc.id);
};

function documentsReadyForExport(){
  if (state.documents.some(doc => !doc.title.trim() || !EB.documentUrl(doc.url))){
    showToast('Finish the PDF titles and links, or remove the unused entries, before exporting.');
    focusDocuments();
    return false;
  }
  return true;
}

// ---------------------------------------------------------------------------
// Caption comparison (smart mode only)
// ---------------------------------------------------------------------------

function coverageOmissions(){
  if (state.mode === 'simple' || !state.result) return [];
  const out = (state.result.unusedText || []).map(text => ({ kind: 'text', text }));
  const linked = new Set(state.documents.map(doc => EB.documentUrl(doc.url)).filter(Boolean));
  (state.result.extraLinks || [])
    .filter(url => !linked.has(EB.documentUrl(url)))
    .forEach(url => out.push({ kind: 'link', text: 'Unused link: ' + url }));
  return out;
}

function renderCoverage(){
  if (state.mode === 'simple') return;
  const omitted = coverageOmissions();
  $('audit-summary').textContent = omitted.length ? omitted.length + ' to place' : 'All placed';

  const holder = $('coverage');
  holder.replaceChildren();

  const head = document.createElement('div');
  head.className = 'coverage-head';
  head.innerHTML = '<span>Caption coverage</span><span>' +
    (omitted.length ? omitted.length + ' item(s) not in the email' : 'Nothing left behind') + '</span>';
  holder.appendChild(head);

  if (omitted.length){
    const box = document.createElement('div');
    box.className = 'coverage-omitted';
    omitted.forEach(item => {
      const p = document.createElement('p');
      p.textContent = item.text;
      box.appendChild(p);
      if (item.kind === 'text'){
        const row = document.createElement('div');
        row.className = 'row';
        row.style.margin = '0 0 9px';
        row.appendChild(tinyBtn('Add to opening', () => appendTo('para1', item.text)));
        row.appendChild(tinyBtn('Add to programme', () => appendTo('para2', item.text)));
        box.appendChild(row);
      }
    });
    holder.appendChild(box);
  }

  const cols = document.createElement('div');
  cols.className = 'coverage-cols';
  cols.appendChild(coverageColumn('Your caption', captionOutline()));
  cols.appendChild(coverageColumn('The email', templateOutline()));
  holder.appendChild(cols);
}

function coverageColumn(title, items){
  const col = document.createElement('div');
  const h = document.createElement('div');
  h.className = 'coverage-title';
  h.textContent = title;
  col.appendChild(h);
  if (!items.length){
    const empty = document.createElement('div');
    empty.className = 'coverage-empty';
    empty.textContent = 'Nothing to show.';
    col.appendChild(empty);
    return col;
  }
  items.forEach(item => {
    const row = document.createElement('div');
    row.className = 'coverage-item' + (item.omitted ? ' omitted' : '');
    const label = document.createElement('b');
    label.textContent = item.label;
    const text = document.createElement('span');
    text.textContent = item.text;
    row.append(label, text);
    col.appendChild(row);
  });
  return col;
}

function captionOutline(){
  const omitted = new Set((state.result.unusedText || []).map(normalizeAuditText));
  return state.caption.replace(/\r\n?/g, '\n').split(/\n\s*\n/).map((block, i) => {
    const text = block.split('\n').map(tidyAuditText).filter(Boolean).join(' ');
    if (!text) return null;
    const norm = normalizeAuditText(text);
    return { label: 'Block ' + (i + 1), text, omitted: Array.from(omitted).some(t => t && (norm.includes(t) || t.includes(norm))) };
  }).filter(Boolean);
}

function templateOutline(){
  return [
    ['preheader', 'Preheader'], ['eyebrow', 'Eyebrow'], ['title', 'Title'], ['greeting', 'Greeting'],
    ['para1', 'Opening'], ['para2', 'Programme'], ['quote', 'Quote'], ['date', 'Date'], ['time', 'Time'],
    ['venue', 'Venue'], ['streamUrl', 'Livestream'], ['ctaLabel', 'Button'], ['ctaNote', 'Fine print'], ['signoff', 'Signoff']
  ]
    .map(([field, label]) => ({ label, text: state.fields[field] || '' }))
    .filter(item => item.text)
    .concat(state.documents
      .filter(doc => doc.title.trim() && EB.documentUrl(doc.url))
      .map(doc => ({ label: 'PDF', text: doc.title + ' — ' + doc.url })));
}

function appendTo(field, text){
  state.fields[field] = (state.fields[field] ? state.fields[field].trimEnd() + '\n' : '') + text;
  state.provenance[field] = 'edited';
  state.result.unusedText = state.result.unusedText.filter(t => t !== text);
  renderAll();
}

function tidyAuditText(s){
  return String(s || '')
    .replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{FE00}-\u{FE0F}\u{200D}\u{20E3}\u{1F1E6}-\u{1F1FF}]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeAuditText(s){
  return tidyAuditText(s).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

// ---------------------------------------------------------------------------
// Layout & palette pickers
// ---------------------------------------------------------------------------

document.querySelectorAll('.picker').forEach(picker => {
  picker.addEventListener('toggle', () => {
    if (picker.open) document.querySelectorAll('.picker').forEach(other => { if (other !== picker) other.open = false; });
  });
});
document.addEventListener('click', e => {
  document.querySelectorAll('.picker[open]').forEach(picker => { if (!picker.contains(e.target)) picker.open = false; });
});
document.addEventListener('keydown', e => {
  if (e.key !== 'Escape') return;
  document.querySelectorAll('.picker[open]').forEach(picker => { picker.open = false; picker.querySelector('summary').focus(); });
});

function closePicker(id){
  $(id).open = false;
  $(id).querySelector('summary').focus();
}

function renderDesigns(){
  $('layout-label').textContent = layoutName(state.templateId);
  const holder = $('design-choices');
  holder.replaceChildren();
  const mini = { event: '', 'event-editorial': 'editorial', 'event-bulletin': 'bulletin', notice: 'notice' };
  EB.LAYOUTS.filter(l => l.id !== 'newsletter').forEach(layout => {
    const button = document.createElement('button');
    button.className = 'choice' + (layout.id === state.templateId ? ' on' : '');
    button.setAttribute('aria-pressed', String(layout.id === state.templateId));
    button.innerHTML = '<div class="layout-mini ' + mini[layout.id] + '" aria-hidden="true">' +
      '<i class="mini-heading"></i><i class="mini-poster"></i><i class="mini-line"></i>' +
      '<i class="mini-line short"></i><i class="mini-button"></i></div>' +
      '<span>' + escapeHtml(layout.name) + '</span><small>' + escapeHtml(layout.use) + '</small>';
    button.onclick = () => {
      state.templateId = layout.id;
      state.autoDesign = false;
      renderDesigns();
      renderOutput();
      closePicker('layout-picker');
    };
    holder.appendChild(button);
  });
}

function paletteMarkup(theme){
  return [theme.ink, theme.accent, theme.pageBg].map(c => '<i style="background:' + c + '"></i>').join('');
}

function renderThemes(){
  const selected = EB.THEMES.find(t => t.id === state.themeId) || EB.THEMES[0];
  $('theme-label').textContent = selected.name;
  $('active-palette').innerHTML = paletteMarkup(selected);
  const holder = $('theme-choices');
  holder.replaceChildren();
  EB.THEMES.forEach(theme => {
    const button = document.createElement('button');
    button.className = 'choice' + (theme.id === state.themeId ? ' on' : '');
    button.setAttribute('aria-pressed', String(theme.id === state.themeId));
    button.title = theme.use;
    button.innerHTML = '<span class="swatch-row" aria-hidden="true">' + paletteMarkup(theme) + '</span>' +
      '<span>' + escapeHtml(theme.name) + '</span>';
    button.onclick = () => {
      state.themeId = theme.id;
      state.autoTheme = false;
      renderThemes();
      renderOutput();
      closePicker('palette-picker');
    };
    holder.appendChild(button);
  });
}

function layoutName(id){
  return (EB.LAYOUTS.find(l => l.id === id) || {}).name || id;
}

// ---------------------------------------------------------------------------
// Preview & export
// ---------------------------------------------------------------------------

function contentForRender(){
  const c = Object.assign({}, state.fields, {
    layout: state.templateId,
    documents: state.documents.map(doc => ({ title: doc.title, url: doc.url }))
  });
  if ($('opt-utm').checked){
    const campaign = CP.campaignSlug(c.title, isoFromDate(c.date));
    c.ctaUrl = CP.addUtm(c.ctaUrl, campaign, state.variant);
    c.streamUrl = CP.addUtm(c.streamUrl, campaign, state.variant + '-livestream');
  }
  return c;
}

function isoFromDate(pretty){
  const d = new Date(String(pretty || '').replace(/^[A-Za-z]+,\s*/, ''));
  if (isNaN(d.getTime())) return '';
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}

// `forPreview` fills in the local poster so the layout can be judged. That
// version is never copied or downloaded.
function buildHtml(forPreview){
  const theme = EB.THEMES.find(t => t.id === state.themeId) || EB.THEMES[0];
  const content = contentForRender();
  if (forPreview && !content.posterUrl && state.localPoster) content.posterUrl = state.localPoster;
  const raw = EB.buildEmail(theme, content);
  return $('opt-prune').checked ? PR.pruneEmptyBlocks(raw, content) : raw;
}

let previewObserver, previewTimer;

function renderOutput(){
  // While customizing, the preview and the export belong to custom-studio.js.
  if (customizing()){ window.CustomStudio.refresh(); return; }
  $('preview').srcdoc = buildHtml(true);
  clearTimeout(previewTimer);
  previewTimer = setTimeout(observePreview, 80);

  // Size is measured on what actually goes to Mailchimp, never on the preview.
  const size = PR.sizeCheck(buildHtml(false));
  const note = $('size-note');
  note.className = 'size-note' + (size.ok ? '' : ' bad');
  note.textContent = size.ok ? size.kb + ' KB' : size.kb + ' KB — over Gmail’s 102 KB limit';
  renderInboxPreview();
}

function renderInboxPreview(){
  $('preview-subject').textContent = state.subject || '';
  $('preview-preheader').textContent = state.fields.preheader || '';
}

function observePreview(){
  clearTimeout(previewTimer);
  const frame = $('preview');
  const doc = frame.contentDocument;
  if (!doc || !doc.body || doc.readyState === 'loading'){
    previewTimer = setTimeout(observePreview, 80);
    return;
  }
  if (previewObserver) previewObserver.disconnect();
  const resize = () => { frame.style.height = Math.ceil(doc.body.getBoundingClientRect().height) + 'px'; };
  resize();
  previewObserver = new ResizeObserver(resize);
  previewObserver.observe(doc.body);
}

$('preview').addEventListener('load', observePreview);
$('opt-prune').onchange = renderOutput;
$('opt-utm').onchange = renderOutput;

$('pv-desktop').onclick = () => setPreviewWidth(false);
$('pv-mobile').onclick = () => setPreviewWidth(true);

function setPreviewWidth(mobile){
  state.mobile = mobile;
  $('frame-holder').classList.toggle('frame-mob', mobile);
  $('pv-desktop').setAttribute('aria-pressed', String(!mobile));
  $('pv-mobile').setAttribute('aria-pressed', String(mobile));
  $('pv-desktop').classList.toggle('on', !mobile);
  $('pv-mobile').classList.toggle('on', mobile);
}

function customizing(){ return !!(window.CustomStudio && window.CustomStudio.active()); }

// Incomplete custom blocks are left out of the export rather than blocking it;
// the toast says so, so nothing goes missing silently.
function leftOutNote(){
  const n = customizing() ? window.CustomStudio.problems().length : 0;
  return n ? ' ' + n + (n === 1 ? ' incomplete item was' : ' incomplete items were') + ' left out — see the panel.' : '';
}

$('btn-copy').onclick = () => {
  if (customizing()){
    copyText(window.CustomStudio.exportHtml(), () => showToast('Copied your custom layout. In Mailchimp: Code your own → Paste in code.' + leftOutNote()));
    return;
  }
  if (!documentsReadyForExport()) return;
  copyText(buildHtml(false), () => showToast('Copied. In Mailchimp: Code your own → Paste in code.'));
};

$('btn-download').onclick = () => {
  const custom = customizing();
  if (!custom && !documentsReadyForExport()) return;
  const slug = custom
    ? CP.slugify(window.CustomStudio.fileSlug() || 'email') + '-custom-' + state.themeId
    : CP.slugify(state.fields.title || 'email') + '-' + state.variant + '-' + state.templateId + '-' + state.themeId;
  const html = custom ? window.CustomStudio.exportHtml() : buildHtml(false);
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([html], { type: 'text/html' }));
  a.download = slug + '.html';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  showToast('Downloaded.' + leftOutNote());
};

function copyText(text, done){
  if (navigator.clipboard && navigator.clipboard.writeText){
    navigator.clipboard.writeText(text).then(done, () => fallbackCopy(text, done));
  } else fallbackCopy(text, done);
}

function fallbackCopy(text, done){
  const active = document.activeElement;
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.style.cssText = 'position:fixed; opacity:0;';
  document.body.appendChild(ta);
  ta.select();
  let copied = false;
  try { copied = document.execCommand('copy'); } catch (e) { /* reported below */ }
  ta.remove();
  if (active) active.focus();
  if (copied) done();
  else showToast('Clipboard unavailable — download the HTML instead.');
}

// ---------------------------------------------------------------------------
// Shared bits
// ---------------------------------------------------------------------------

function tinyBtn(label, fn){
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'tiny';
  b.textContent = label;
  b.onclick = fn;
  return b;
}

let toastTimer;
function showToast(message){
  clearTimeout(toastTimer);
  $('toast').textContent = message;
  $('toast').hidden = false;
  toastTimer = setTimeout(() => { $('toast').hidden = true; }, 4200);
}

function escapeHtml(s){
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function renderAll(){
  renderAlerts();
  renderFields();
  renderDocuments();
  if (state.mode === 'smart') renderCoverage();
  renderDesigns();
  renderThemes();
  renderOutput();
}

// ---------------------------------------------------------------------------
// Bridge for custom-studio.js
// ---------------------------------------------------------------------------

window.Studio = {
  content: () => contentForRender(),
  localPoster: () => state.localPoster,
  layoutName: () => layoutName(state.templateId),
  getThemeId: () => state.themeId,
  setThemeId: id => { if (EB.THEMES.some(t => t.id === id)){ state.themeId = id; state.autoTheme = false; renderThemes(); } },
  getSubject: () => state.subject || '',
  setSubject: s => { state.subject = s; },
  syncMode,
  // For "Create draft" (mailchimp-draft.js). Local images are uploaded first,
  // then their hosted links replace the preview-only copies.
  localImages: () => customizing() ? window.CustomStudio.localImageList()
    : (state.localPoster && !state.fields.posterUrl ? [{ key: 'poster', name: state.localPosterName, data: state.localPoster }] : []),
  applyImageUrl: (key, url) => {
    if (customizing()){ window.CustomStudio.setImageUrl(key, url); return; }
    if (key !== 'poster') return;
    state.fields.posterUrl = url;
    state.localPoster = '';
    state.localPosterName = '';
    renderAll();
  },
  exportForDraft: () => {
    if (customizing()){
      return { html: window.CustomStudio.exportHtml(), subject: state.subject || '', preheader: window.CustomStudio.preheader(),
        title: window.CustomStudio.fileSlug() || '', leftOut: window.CustomStudio.problems().length };
    }
    if (state.documents.some(doc => !doc.title.trim() || !EB.documentUrl(doc.url))){
      return { error: 'Finish the PDF titles and links, or remove the unused entries, first.' };
    }
    return { html: buildHtml(false), subject: state.subject || '', preheader: state.fields.preheader || '', title: state.fields.title || '', leftOut: 0 };
  },
  renderOutput: () => renderAll(),
  showToast, copyText, tinyBtn, escapeHtml
};

// ---------------------------------------------------------------------------
// Start
// ---------------------------------------------------------------------------

state.result = PT.passthrough('', {});
state.fields = state.result.fields;
state.provenance = state.result.provenance;
state.confidence = state.result.confidence;
setMode('smart', { silent: true });
renderAll();
updateCaptionMeta();

})();
