(function(){
'use strict';
// Customize — the design layer on top of the form.
//
// The form (Simple or Smart) makes a first draft. "Customize" copies that draft
// into a list of blocks (custom-builder.js) and from then on the email is edited
// directly: click text in the preview to type, select a block to change its
// settings in the panel, drag blocks to reorder, add new ones.
//
// The copy is a snapshot. Editing the caption or the form afterwards never
// touches the custom layout; only an explicit "Start from this draft" replaces
// it. The layout is saved in this browser so it survives a reload.

const CB = window.CustomBuilder;
const EB = window.EmailBuilder;
const PR = window.EmailPrune;
const S = window.Studio;
const $ = id => document.getElementById(id);

const STORE_KEY = 'emailStudio.custom.v1';

const cs = {
  active: false,
  doc: null,
  selected: null,
  editing: null,        // { bid, field, el, rich, before }
  linking: null,        // saved range while the link box has focus
  history: [],
  future: [],
  lastKey: null,
  lastAt: 0,
  adding: false,
  localImages: {}       // block id → data: URI, preview only, never saved or exported
};

const frame = () => $('preview');
const idoc = () => { try { return frame().contentDocument; } catch (e) { return null; } };
// Where a block lives: the top-level list, or one column of a columns block.
function findLoc(id){
  if (!cs.doc || !id) return null;
  const top = cs.doc.blocks.findIndex(b => b.id === id);
  if (top >= 0) return { list: cs.doc.blocks, index: top, block: cs.doc.blocks[top], parent: null, col: -1 };
  for (const p of cs.doc.blocks){
    if (p.type !== 'columns' || !Array.isArray(p.cols)) continue;
    for (let c = 0; c < p.cols.length; c++){
      const i = (p.cols[c] || []).findIndex(b => b.id === id);
      if (i >= 0) return { list: p.cols[c], index: i, block: p.cols[c][i], parent: p, col: c };
    }
  }
  return null;
}
const blockById = id => { const l = findLoc(id); return l && l.block; };
const indexOf = id => cs.doc.blocks.findIndex(b => b.id === id);
// The top-level block a block belongs to: itself, or its columns row.
const rootId = id => { const l = findLoc(id); return l ? (l.parent ? l.parent.id : l.block.id) : null; };
const COL_NAMES = ['Left column', 'Right column'];
const typeName = b => CB.blockName(b);

// ---------------------------------------------------------------------------
// Saving
// ---------------------------------------------------------------------------

function readSaved(){
  try {
    const raw = JSON.parse(localStorage.getItem(STORE_KEY) || 'null');
    if (!raw) return null;
    const doc = CB.normaliseDoc(raw.doc);
    return doc ? { doc, savedAt: raw.savedAt, themeId: raw.themeId, subject: raw.subject || '' } : null;
  } catch (e) { return null; }
}

let saveTimer;
function scheduleSave(){
  clearTimeout(saveTimer);
  saveTimer = setTimeout(save, 350);
}

function save(){
  clearTimeout(saveTimer);
  if (!cs.doc) return;
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify({
      savedAt: Date.now(), themeId: S.getThemeId(), subject: S.getSubject(), doc: cs.doc
    }));
  } catch (e) {
    showSaveFailure();
  }
}

let warnedSave = false;
function showSaveFailure(){
  if (warnedSave) return;
  warnedSave = true;
  S.showToast('This browser would not save the layout. Download the HTML before closing the tab.');
}

// ---------------------------------------------------------------------------
// History
// ---------------------------------------------------------------------------

// Changes to the same setting within a moment count as one step, so a slider
// drag or a word typed in the panel is undone in one go.
function mutate(fn, key){
  const now = Date.now();
  if (!(key && key === cs.lastKey && now - cs.lastAt < 1200)){
    cs.history.push(JSON.stringify(cs.doc));
    if (cs.history.length > 150) cs.history.shift();
    cs.future = [];
  }
  cs.lastKey = key || null;
  cs.lastAt = now;
  fn(cs.doc);
  scheduleSave();
  renderUndo();
}

function undo(){
  finishEdit();
  if (!cs.history.length) return;
  cs.future.push(JSON.stringify(cs.doc));
  cs.doc = JSON.parse(cs.history.pop());
  afterHistory();
}

function redo(){
  finishEdit();
  if (!cs.future.length) return;
  cs.history.push(JSON.stringify(cs.doc));
  cs.doc = JSON.parse(cs.future.pop());
  afterHistory();
}

function afterHistory(){
  cs.lastKey = null;
  if (cs.selected && !blockById(cs.selected)) cs.selected = null;
  save();
  renderPanel();
  renderPreview();
}

function renderUndo(){
  $('cs-undo').disabled = !cs.history.length;
  $('cs-redo').disabled = !cs.future.length;
}

// ---------------------------------------------------------------------------
// Entering and leaving
// ---------------------------------------------------------------------------

function openDialog(){
  const saved = readSaved();
  const resume = $('cs-start-saved');
  resume.hidden = !saved;
  if (saved){
    const n = saved.doc.blocks.length;
    $('cs-saved-note').textContent = n + (n === 1 ? ' block' : ' blocks') + ' · last edited ' + timeAgo(saved.savedAt);
  }
  $('cs-draft-note').textContent = 'Uses the ' + S.layoutName().toLowerCase() + ' layout as the starting point.' +
    (saved ? ' Replaces your saved custom layout.' : '');
  $('custom-dialog').showModal();
}

function timeAgo(ms){
  const mins = Math.round((Date.now() - (ms || 0)) / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return mins + ' min ago';
  const hours = Math.round(mins / 60);
  if (hours < 24) return hours + (hours === 1 ? ' hour ago' : ' hours ago');
  return new Date(ms).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}

function start(kind){
  $('custom-dialog').close();
  let doc;
  cs.localImages = {};
  if (kind === 'saved'){
    const saved = readSaved();
    if (!saved) return;
    doc = saved.doc;
    if (saved.themeId) S.setThemeId(saved.themeId);
    if (saved.subject) S.setSubject(saved.subject);
  } else if (kind === 'newsletter'){
    doc = CB.newsletterDoc();
    S.setSubject('');      // the event's subject line doesn't describe a newsletter
  } else if (kind === 'blank'){
    doc = { v: 1, kind: 'event', settings: Object.assign(CB.defaultSettings(), { preheader: S.content().preheader || '' }),
      blocks: [CB.createBlock('title'), CB.createBlock('text')] };
  } else {
    const local = S.localPoster();
    const content = S.content();
    doc = CB.fromContent(content, { hasLocalPoster: !!local && !content.posterUrl });
    // An empty form gives an empty email; start with something to click on.
    if (!doc.blocks.length) doc.blocks.push(CB.createBlock('title'), CB.createBlock('text'));
    if (local && !content.posterUrl){
      const img = doc.blocks.find(b => b.type === 'image');
      if (img) cs.localImages[img.id] = local;
    }
  }
  enter(doc);
}

function enter(doc){
  cs.doc = doc;
  cs.active = true;
  cs.selected = null;
  cs.history = [];
  cs.future = [];
  cs.lastKey = null;
  cs.adding = false;
  document.body.classList.add('customizing');
  $('form-panel').hidden = true;
  $('custom-panel').hidden = false;
  save();
  renderPanel();
  renderPreview({ full: true });
  S.syncMode(true);
}

function leave(){
  finishEdit();
  save();
  cs.active = false;
  cs.selected = null;
  hideOverlays();
  document.body.classList.remove('customizing');
  $('custom-panel').hidden = true;
  $('form-panel').hidden = false;
  S.syncMode(false);
  S.renderOutput();
  S.showToast('Back to the form. Your custom layout is saved — choose Customize to continue it.');
}

// ---------------------------------------------------------------------------
// Preview
// ---------------------------------------------------------------------------

function theme(){ return EB.THEMES.find(t => t.id === S.getThemeId()) || EB.THEMES[0]; }

function exportHtml(){
  return CB.buildCustom(theme(), cs.doc, {});
}

let renderQueued = false;
function queueRender(){
  if (renderQueued) return;
  renderQueued = true;
  requestAnimationFrame(() => { renderQueued = false; if (cs.active) renderPreview(); });
}

// The preview is patched in place after the first load: no flash, no lost
// scroll position, and the listeners on the frame's document stay attached.
function renderPreview(opts){
  if (!cs.active) return;
  if (cs.editing) return;   // never pull the text out from under the cursor
  const html = CB.buildCustom(theme(), cs.doc, { editor: true, preview: true, localImages: cs.localImages });
  const doc = idoc();
  const live = doc && doc.getElementById('studio-editor-css');
  if (!live || (opts && opts.full)){
    frame().srcdoc = html;      // attach() runs on load
  } else {
    const parsed = new DOMParser().parseFromString(html, 'text/html');
    if (doc.head.innerHTML !== parsed.head.innerHTML) doc.head.innerHTML = parsed.head.innerHTML;
    doc.body.setAttribute('style', parsed.body.getAttribute('style') || '');
    doc.body.innerHTML = parsed.body.innerHTML;
    markSelected();
  }
  renderMeta();
}

function renderMeta(){
  const size = PR.sizeCheck(exportHtml());
  const note = $('size-note');
  note.className = 'size-note' + (size.ok ? '' : ' bad');
  note.textContent = size.ok ? size.kb + ' KB' : size.kb + ' KB — over Gmail’s 102 KB limit';
  $('preview-subject').textContent = S.getSubject() || '';
  $('preview-preheader').textContent = cs.doc.settings.preheader || '';
  renderProblems();
}

const attached = new WeakSet();
frame().addEventListener('load', () => {
  if (!cs.active) return;
  const doc = idoc();
  if (!doc || attached.has(doc)) { markSelected(); return; }
  attached.add(doc);
  doc.addEventListener('click', onFrameClick);
  doc.addEventListener('input', onEditInput);
  doc.addEventListener('keydown', onFrameKey);
  doc.addEventListener('paste', onPaste);
  doc.addEventListener('selectionchange', updateFormatState);
  markSelected();
});

function markSelected(){
  const doc = idoc();
  if (!doc) return;
  doc.querySelectorAll('.is-selected').forEach(el => el.classList.remove('is-selected'));
  const el = cs.selected && doc.querySelector('[data-bid="' + cssId(cs.selected) + '"]');
  if (el) el.classList.add('is-selected');
  requestAnimationFrame(positionOverlays);
}

function cssId(id){ return String(id).replace(/["\\]/g, ''); }

function blockEl(id){
  const doc = idoc();
  return doc && doc.querySelector('[data-bid="' + cssId(id) + '"]');
}

// ---------------------------------------------------------------------------
// Clicking and typing in the preview
// ---------------------------------------------------------------------------

function onFrameClick(e){
  const target = e.target;
  if (target.closest && target.closest('a')) e.preventDefault();   // links don't navigate while editing
  const editEl = target.closest && target.closest('[data-edit]');
  if (cs.editing && cs.editing.el === editEl) return;               // caret moves inside the field

  const bidEl = target.closest && target.closest('[data-bid]');
  const bid = bidEl ? bidEl.dataset.bid : null;
  const field = editEl ? editEl.dataset.edit : null;

  if (cs.editing) finishEdit({ render: false });
  if (bid !== cs.selected){
    cs.selected = bid;
    cs.adding = false;
    renderPanel();
    if (bid) scrollRowIntoView(bid);
  }
  renderPreview();
  if (bid && field) startEdit(bid, field, { x: e.clientX, y: e.clientY });
}

function fieldEl(bid, field){
  const el = blockEl(bid);
  return el && el.querySelector('[data-edit="' + field + '"]');
}

const MULTILINE_PLAIN = { title: ['text'], heading: ['text'] };

function startEdit(bid, field, point){
  const el = fieldEl(bid, field);
  if (!el) return;
  const doc = idoc();
  const rich = el.dataset.rich === '1';
  try { el.contentEditable = rich ? 'true' : 'plaintext-only'; } catch (err) { el.contentEditable = 'true'; }
  if (el.contentEditable !== 'plaintext-only' && !rich) el.contentEditable = 'true';
  try {
    doc.execCommand('defaultParagraphSeparator', false, 'p');
    doc.execCommand('styleWithCSS', false, false);
  } catch (err) { /* older engines: defaults are fine */ }
  cs.editing = { bid, field, el, rich, before: JSON.stringify(cs.doc) };
  el.focus({ preventScroll: true });
  placeCaret(doc, el, point);
  showFormatBar();
}

function placeCaret(doc, el, point){
  const sel = doc.getSelection();
  let range = null;
  if (point){
    if (doc.caretRangeFromPoint) range = doc.caretRangeFromPoint(point.x, point.y);
    else if (doc.caretPositionFromPoint){
      const p = doc.caretPositionFromPoint(point.x, point.y);
      if (p){ range = doc.createRange(); range.setStart(p.offsetNode, p.offset); range.collapse(true); }
    }
  }
  if (!range || !el.contains(range.startContainer)){
    range = doc.createRange();
    range.selectNodeContents(el);
    range.collapse(false);
  }
  sel.removeAllRanges();
  sel.addRange(range);
}

function readField(ed){
  if (ed.rich) return CB.sanitizeRich(ed.el.innerHTML);
  let text = (ed.el.innerText || '').replace(/\u00a0/g, ' ');
  const block = blockById(ed.bid);
  const multi = block && (MULTILINE_PLAIN[block.type] || []).includes(ed.field);
  text = multi ? text.replace(/[ \t]*\n[ \t]*/g, '\n').replace(/\n{2,}/g, '\n').trim() : text.replace(/\s+/g, ' ').trim();
  return text;
}

function onEditInput(){
  const ed = cs.editing;
  if (!ed) return;
  const block = blockById(ed.bid);
  if (!block) return;
  block[ed.field] = readField(ed);
  updateRowSummary(block);
  syncPanelField(block, ed.field);
  scheduleSave();
  clearTimeout(onEditInput.timer);
  onEditInput.timer = setTimeout(() => { if (cs.active) renderMeta(); }, 300);
}

function finishEdit(opts){
  const ed = cs.editing;
  if (!ed) return;
  const block = blockById(ed.bid);
  if (block) block[ed.field] = readField(ed);
  ed.el.removeAttribute('contenteditable');
  cs.editing = null;
  cs.linking = null;
  hideFormatBar();
  if (JSON.stringify(cs.doc) !== ed.before){
    cs.history.push(ed.before);
    if (cs.history.length > 150) cs.history.shift();
    cs.future = [];
    cs.lastKey = null;
    renderUndo();
  }
  save();
  if (block) updateRowSummary(block);
  if (!opts || opts.render !== false) renderPreview();
}

function onFrameKey(e){
  const mod = e.metaKey || e.ctrlKey;
  if (mod && e.key.toLowerCase() === 'z'){ e.preventDefault(); if (e.shiftKey) redo(); else undo(); return; }
  if (mod && e.key.toLowerCase() === 'y'){ e.preventDefault(); redo(); return; }
  const ed = cs.editing;
  if (!ed) return;
  if (e.key === 'Escape'){ e.preventDefault(); finishEdit(); return; }
  if (!ed.rich){
    if (mod && ['b', 'i', 'u'].includes(e.key.toLowerCase())) e.preventDefault();
    if (e.key === 'Enter'){
      const block = blockById(ed.bid);
      const multi = block && (MULTILINE_PLAIN[block.type] || []).includes(ed.field);
      if (!(multi && e.shiftKey)){ e.preventDefault(); finishEdit(); }
    }
    return;
  }
  if (mod && e.key.toLowerCase() === 'k'){ e.preventDefault(); openLinkBox(); }
}

// Pasted text arrives as plain text: formatting from Word, WhatsApp or a web
// page would otherwise smuggle in fonts and colours the email can't keep.
function onPaste(e){
  if (!cs.editing) return;
  e.preventDefault();
  const text = (e.clipboardData && e.clipboardData.getData('text/plain')) || '';
  const doc = idoc();
  if (!cs.editing.rich){
    doc.execCommand('insertText', false, text.replace(/\s*\n\s*/g, ' '));
    return;
  }
  const paras = text.replace(/\r\n?/g, '\n').split(/\n{2,}/);
  if (paras.length < 2){ doc.execCommand('insertText', false, text); return; }
  const html = paras.map(p => '<p>' + escapeHtml(p).replace(/\n/g, '<br>') + '</p>').join('');
  doc.execCommand('insertHTML', false, html);
}

function escapeHtml(s){ return S.escapeHtml(s); }

// ---------------------------------------------------------------------------
// Formatting bar (bold, italic, underline, link)
// ---------------------------------------------------------------------------

function showFormatBar(){
  const bar = $('format-bar');
  bar.hidden = !(cs.editing && cs.editing.rich);
  $('format-link-row').hidden = true;
  positionOverlays();
  updateFormatState();
}

function hideFormatBar(){
  $('format-bar').hidden = true;
  document.querySelectorAll('[data-pformat][aria-pressed]').forEach(p => p.setAttribute('aria-pressed', 'false'));
  $('format-link-row').hidden = true;
}

function updateFormatState(){
  if (!cs.editing || !cs.editing.rich) return;
  const doc = idoc();
  ['bold', 'italic', 'underline'].forEach(cmd => {
    let on = false;
    try { on = doc.queryCommandState(cmd); } catch (e) { /* unsupported */ }
    const btn = document.querySelector('[data-format="' + cmd + '"]');
    if (btn) btn.setAttribute('aria-pressed', String(on));
    document.querySelectorAll('[data-pformat="' + cmd + '"]').forEach(p => p.setAttribute('aria-pressed', String(on)));
  });
}

document.querySelectorAll('#format-bar [data-format]').forEach(btn => {
  btn.addEventListener('mousedown', e => e.preventDefault());   // keep the caret in the email
  btn.addEventListener('click', () => {
    if (!cs.editing) return;
    const cmd = btn.dataset.format;
    if (cmd === 'link'){ openLinkBox(); return; }
    idoc().execCommand(cmd, false, null);
    onEditInput();
    updateFormatState();
  });
});

function currentLink(doc){
  const sel = doc.getSelection();
  const node = sel && sel.anchorNode;
  const el = node && (node.nodeType === 1 ? node : node.parentElement);
  return el && el.closest ? el.closest('a') : null;
}

function openLinkBox(){
  const doc = idoc();
  const sel = doc.getSelection();
  if (!sel || !sel.rangeCount) return;
  const existing = currentLink(doc);
  if (sel.isCollapsed && !existing){ S.showToast('Select the words to turn into a link first.'); return; }
  if (sel.isCollapsed && existing){
    const r = doc.createRange();
    r.selectNodeContents(existing);
    sel.removeAllRanges();
    sel.addRange(r);
  }
  cs.linking = sel.getRangeAt(0).cloneRange();
  $('format-link-row').hidden = false;
  const input = $('format-link-url');
  input.value = existing ? existing.getAttribute('href') || '' : '';
  $('format-unlink').hidden = !existing;
  positionOverlays();
  input.focus();
  input.select();
}

function restoreSelection(){
  const ed = cs.editing;
  if (!ed || !cs.linking) return false;
  const doc = idoc();
  ed.el.focus({ preventScroll: true });
  const sel = doc.getSelection();
  sel.removeAllRanges();
  sel.addRange(cs.linking);
  cs.linking = null;
  $('format-link-row').hidden = true;
  return true;
}

function normaliseUrl(raw){
  const s = String(raw || '').trim();
  if (!s) return '';
  if (/^(https?:|mailto:|tel:|\*\|)/i.test(s)) return CB.safeHref(s);
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)) return CB.safeHref('mailto:' + s);
  if (/^[\w-]+(\.[\w-]+)+(\/|$)/.test(s)) return CB.safeHref('https://' + s);
  return '';
}

function applyLink(){
  const url = normaliseUrl($('format-link-url').value);
  if (!url){ S.showToast('Use a full web address, such as https://example.org'); $('format-link-url').focus(); return; }
  if (!restoreSelection()) return;
  idoc().execCommand('createLink', false, url);
  onEditInput();
}

$('format-link-apply').addEventListener('click', applyLink);
$('format-unlink').addEventListener('click', () => {
  if (!restoreSelection()) return;
  idoc().execCommand('unlink', false, null);
  onEditInput();
});
$('format-link-url').addEventListener('keydown', e => {
  if (e.key === 'Enter'){ e.preventDefault(); applyLink(); }
  if (e.key === 'Escape'){ e.preventDefault(); restoreSelection(); }
});

// Anywhere outside the email and its formatting bar ends the edit.
document.addEventListener('mousedown', e => {
  if (!cs.active || !cs.editing) return;
  if ($('format-bar').contains(e.target)) return;
  if (e.target.closest && e.target.closest('[data-keep-edit]')) return;
  finishEdit();
}, true);

// ---------------------------------------------------------------------------
// Overlays: block tools, formatting bar, drag
// ---------------------------------------------------------------------------

function hideOverlays(){
  $('block-tools').hidden = true;
  hideFormatBar();
}

function positionOverlays(){
  if (!cs.active){ hideOverlays(); return; }
  const tools = $('block-tools');
  const holder = $('frame-holder');
  const f = frame();
  const base = { top: f.offsetTop, left: f.offsetLeft };
  const el = cs.selected && blockEl(cs.selected);
  if (el && !drag){
    const r = el.getBoundingClientRect();
    tools.hidden = false;
    const loc = findLoc(cs.selected);
    const idx = loc ? loc.index : -1;
    tools.querySelector('[data-tool="up"]').disabled = idx <= 0;
    tools.querySelector('[data-tool="down"]').disabled = !loc || idx >= loc.list.length - 1;
    // Blocks in a column move with the arrows; dragging is for whole rows.
    tools.querySelector('[data-tool="drag"]').hidden = !!(loc && loc.parent);
    // Straddles the block's top edge, so it never sits on the block's own text.
    tools.style.top = Math.max(base.top + 4, base.top + r.top - tools.offsetHeight / 2) + 'px';
    tools.style.left = Math.max(4, Math.min(holder.clientWidth - tools.offsetWidth - 4, base.left + r.right - tools.offsetWidth - 6)) + 'px';
  } else if (!drag) {
    tools.hidden = true;
  }
  const bar = $('format-bar');
  if (cs.editing && !bar.hidden){
    const r = cs.editing.el.getBoundingClientRect();
    let top = base.top + r.top - bar.offsetHeight - 8;
    if (top < base.top + 2) top = base.top + r.bottom + 8;
    bar.style.top = top + 'px';
    bar.style.left = Math.max(4, Math.min(holder.clientWidth - bar.offsetWidth - 4, base.left + r.left)) + 'px';
  }
}

new ResizeObserver(() => positionOverlays()).observe($('frame-holder'));
$('frame-holder').addEventListener('transitionend', positionOverlays);
window.addEventListener('resize', positionOverlays);

$('block-tools').addEventListener('mousedown', e => { if (e.target.closest('button:not([data-tool="drag"])')) e.preventDefault(); });
$('block-tools').addEventListener('click', e => {
  const btn = e.target.closest('[data-tool]');
  if (!btn || !cs.selected) return;
  const tool = btn.dataset.tool;
  if (tool === 'up') moveBlock(cs.selected, -1);
  if (tool === 'down') moveBlock(cs.selected, 1);
  if (tool === 'duplicate') duplicateBlock(cs.selected);
  if (tool === 'delete') deleteBlock(cs.selected);
});

// Dragging in the preview. Pointer capture keeps the events with the handle even
// while the pointer is over the email frame.
let drag = null;
const handle = document.querySelector('#block-tools [data-tool="drag"]');

handle.addEventListener('pointerdown', e => {
  if (!cs.selected || indexOf(cs.selected) < 0) return;
  e.preventDefault();
  finishEdit();
  handle.setPointerCapture(e.pointerId);
  drag = { id: cs.selected, to: null };
  document.body.classList.add('cs-dragging');
  blockEl(cs.selected) && blockEl(cs.selected).style.setProperty('opacity', '.45');
});

handle.addEventListener('pointermove', e => {
  if (!drag) return;
  const fr = frame().getBoundingClientRect();
  const y = e.clientY - fr.top;
  const doc = idoc();
  doc.querySelectorAll('.is-drop-before, .is-drop-after').forEach(el => el.classList.remove('is-drop-before', 'is-drop-after'));
  const els = Array.from(doc.querySelectorAll('[data-bid]:not([data-parent])'));
  let to = els.length;
  for (let i = 0; i < els.length; i++){
    const r = els[i].getBoundingClientRect();
    if (y < r.top + r.height / 2){ to = i; break; }
  }
  drag.to = to;
  if (to < els.length) els[to].classList.add('is-drop-before');
  else if (els.length) els[els.length - 1].classList.add('is-drop-after');
  // Scroll the preview when dragging near its edges.
  const canvas = document.querySelector('.preview-canvas');
  const cr = canvas.getBoundingClientRect();
  if (e.clientY < cr.top + 50) canvas.scrollBy(0, -14);
  else if (e.clientY > cr.bottom - 50) canvas.scrollBy(0, 14);
});

function endDrag(commit){
  if (!drag) return;
  const d = drag;
  drag = null;
  document.body.classList.remove('cs-dragging');
  const doc = idoc();
  if (doc) doc.querySelectorAll('.is-drop-before, .is-drop-after').forEach(el => el.classList.remove('is-drop-before', 'is-drop-after'));
  const el = blockEl(d.id);
  if (el) el.style.removeProperty('opacity');
  if (commit && d.to != null) moveBlockTo(d.id, d.to);
  else positionOverlays();
}

handle.addEventListener('pointerup', () => endDrag(true));
handle.addEventListener('pointercancel', () => endDrag(false));
handle.addEventListener('keydown', e => {
  if (e.key === 'ArrowUp'){ e.preventDefault(); moveBlock(cs.selected, -1); handle.focus(); }
  if (e.key === 'ArrowDown'){ e.preventDefault(); moveBlock(cs.selected, 1); handle.focus(); }
});

// ---------------------------------------------------------------------------
// Block operations
// ---------------------------------------------------------------------------

// `to` is an insertion index in the list as it stood before the move.
function moveBlockTo(id, to){
  const from = indexOf(id);
  if (from < 0) return;
  let target = to > from ? to - 1 : to;
  if (target === from) { positionOverlays(); return; }
  mutate(doc => {
    const [b] = doc.blocks.splice(from, 1);
    doc.blocks.splice(target, 0, b);
  });
  renderPanel();
  renderPreview();
}

function moveBlock(id, delta){
  const loc = findLoc(id);
  if (!loc) return;
  const from = loc.index;
  const to = from + delta;
  if (to < 0 || to >= loc.list.length) return;
  mutate(() => {
    const [b] = loc.list.splice(from, 1);
    loc.list.splice(to, 0, b);
  });
  renderPanel();
  renderPreview();
  scrollPreviewTo(id);
}

function duplicateBlock(id){
  const loc = findLoc(id);
  if (!loc) return;
  const copy = CB.cloneBlock(loc.block);
  if (cs.localImages[id]) cs.localImages[copy.id] = cs.localImages[id];
  mutate(() => loc.list.splice(loc.index + 1, 0, copy));
  cs.selected = copy.id;
  renderPanel();
  renderPreview();
  scrollPreviewTo(copy.id);
}

function deleteBlock(id){
  const loc = findLoc(id);
  if (!loc) return;
  const name = typeName(loc.block);
  mutate(() => loc.list.splice(loc.index, 1));
  const next = loc.list[loc.index] || loc.list[loc.index - 1] || loc.parent;
  cs.selected = next ? next.id : null;
  renderPanel();
  renderPreview();
  S.showToast(name + ' removed. Press Undo to bring it back.');
}

function moveToOtherColumn(id){
  const loc = findLoc(id);
  if (!loc || !loc.parent) return;
  const other = loc.parent.cols[1 - loc.col];
  mutate(() => { const [b] = loc.list.splice(loc.index, 1); other.push(b); });
  renderPanel();
  renderPreview();
}

function swapColumns(id){
  const b = blockById(id);
  if (!b || b.type !== 'columns') return;
  mutate(() => { b.cols.reverse(); if (b.ratio !== '1-1') b.ratio = b.ratio === '2-1' ? '1-2' : '2-1'; });
  renderPanel();
  renderPreview();
}

// Adds a block to the end of one column of a columns row.
function addToColumn(parentId, col, type){
  const p = blockById(parentId);
  if (!p || p.type !== 'columns') return;
  const block = CB.childBlock(type, p.cols[col].length ? { padTop: 14 } : null);
  mutate(() => p.cols[col].push(block));
  afterAdd(block, type);
}

function afterAdd(block, type){
  // New text columns open with the left column ready to type in.
  if (type === 'columns' && block.cols[0][0] && block.cols[0][0].type === 'text'){
    block = block.cols[0][0];
    type = 'text';
  }
  cs.selected = block.id;
  cs.adding = false;
  renderPanel();
  renderPreview();
  scrollPreviewTo(block.id);
  // Text-like blocks open ready to type, so adding one is one click, not two.
  if (EDIT_FIRST[type] && type !== 'button'){
    setTimeout(() => { if (cs.selected === block.id && !cs.editing) startEdit(block.id, EDIT_FIRST[type]); }, 60);
  }
}

const EDIT_FIRST = { title: 'text', heading: 'text', text: 'html', quote: 'html', story: 'headline', button: 'label' };

function addBlock(item){
  const type = item.type;
  // One opening and one closing per email: a second click finds the first.
  const existing = item.role && cs.doc.blocks.find(x => x.type === 'text' && x.role === item.role);
  if (existing){
    cs.adding = false;
    select(existing.id);
    setTimeout(() => { if (cs.selected === existing.id && !cs.editing) startEdit(existing.id, 'html'); }, 60);
    S.showToast('This email already has ' + (item.role === 'opening' ? 'an opening' : 'a closing') + ' — here it is.');
    return;
  }
  // With a block in a column selected, the Add menu adds to that column.
  const loc = findLoc(cs.selected);
  if (loc && loc.parent && CB.CHILD_TYPES.includes(type) && !item.role){
    const block = CB.childBlock(type, { padTop: 14 });
    mutate(() => loc.list.splice(loc.index + 1, 0, block));
    afterAdd(block, type);
    return;
  }
  const block = CB.createBlock(type, Object.assign({}, item.role ? { role: item.role } : null, item.preset ? CB.columnsPreset(item.preset) : null));
  const anchor = rootId(cs.selected);
  let at = anchor ? indexOf(anchor) + 1 : cs.doc.blocks.length;
  // An opening belongs straight after the title; a closing at the very end.
  if (item.role === 'opening'){
    const title = cs.doc.blocks.findIndex(b => b.type === 'title');
    at = title + 1;
  } else if (item.role === 'closing'){
    at = cs.doc.blocks.length;
    block.padTop = 30;
    block.html = closingText();
  }
  mutate(doc => doc.blocks.splice(at, 0, block));
  afterAdd(block, type);
}

// The form's sign-off if it has one, so a new closing already carries the name.
function closingText(){
  const c = S.content() || {};
  const lead = String(c.signoffLead || 'With love,').trim();
  const name = String(c.signoff || '').trim();
  const lines = [lead].concat(name ? name.split(/\n+/) : []).map(escapeHtml).join('<br>');
  return '<p>' + lines + '</p>';
}

// Preview-only images that "Create draft" can upload: an image block keyed by
// its id, a story's picture by id + ':image'. Only those still without a
// hosted link.
function imageTarget(key){
  const [id, part] = String(key).split(':');
  const b = blockById(id);
  if (!b) return null;
  if (part === 'image' && b.type === 'story') return { b, prop: 'imageSrc' };
  if (!part && b.type === 'image') return { b, prop: 'src' };
  return null;
}

function localImageList(){
  return Object.keys(cs.localImages).map(key => {
    const t = imageTarget(key);
    if (!t || CB.imageUrl(t.b[t.prop])) return null;
    const n = CB.allBlocks(cs.doc.blocks).filter(x => x.type === t.b.type).indexOf(t.b) + 1;
    return { key, name: (t.b.type === 'story' ? 'story-' : 'image-') + n, data: cs.localImages[key] };
  }).filter(Boolean);
}

function setImageUrl(key, url){
  const t = imageTarget(key);
  if (!t) return;
  mutate(() => { t.b[t.prop] = url; });
  delete cs.localImages[key];
  save();
  renderPanel();
  renderPreview();
}

function select(id, opts){
  if (cs.editing) finishEdit();
  cs.selected = cs.selected === id && opts && opts.toggle ? null : id;
  cs.adding = false;
  renderPanel();
  markSelected();
  if (cs.selected) scrollPreviewTo(cs.selected);
}

function scrollPreviewTo(id){
  requestAnimationFrame(() => {
    const el = blockEl(id);
    if (!el) return;
    const canvas = document.querySelector('.preview-canvas');
    const cr = canvas.getBoundingClientRect();
    const fr = frame().getBoundingClientRect();
    const r = el.getBoundingClientRect();
    const top = fr.top + r.top;
    const bottom = fr.top + r.bottom;
    if (top < cr.top + 60 || bottom > cr.bottom - 20){
      canvas.scrollBy({ top: top - cr.top - 80, behavior: 'smooth' });
    }
  });
}

function scrollRowIntoView(id){
  requestAnimationFrame(() => {
    const row = document.querySelector('.cb-row[data-id="' + cssId(rootId(id) || id) + '"]');
    if (row) row.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  });
}

// ---------------------------------------------------------------------------
// Panel
// ---------------------------------------------------------------------------

function renderPanel(){
  if (!cs.active) return;
  renderUndo();
  renderProblems();
  renderBlockList();
  renderAddGrid();
  renderSettings();
}

function renderProblems(){
  const holder = $('cs-problems');
  const items = CB.problems(cs.doc, { localImages: cs.localImages });
  holder.replaceChildren();
  holder.hidden = !items.length;
  items.forEach(p => {
    const row = document.createElement('div');
    row.className = 'alert';
    const text = document.createElement('p');
    text.textContent = p.message;
    const btn = document.createElement('button');
    btn.className = 'link-btn';
    btn.type = 'button';
    btn.textContent = 'Show';
    btn.onclick = () => { select(p.id); scrollRowIntoView(p.id); };
    row.append(text, btn);
    holder.appendChild(row);
  });
}

let dragRowId = null;

function renderBlockList(){
  const list = $('cs-blocks');
  list.replaceChildren();
  if (!cs.doc.blocks.length){
    const empty = document.createElement('p');
    empty.className = 'hint';
    empty.textContent = 'No blocks yet. Add one below.';
    list.appendChild(empty);
  }
  cs.doc.blocks.forEach((b, i) => {
    const row = document.createElement('div');
    const open = b.id === rootId(cs.selected);
    row.className = 'cb-row' + (open ? ' on' : '');
    row.dataset.id = b.id;
    row.draggable = true;

    const grip = document.createElement('span');
    grip.className = 'cb-grip';
    grip.setAttribute('aria-hidden', 'true');
    grip.innerHTML = '<svg class="icon"><use href="#i-grip"/></svg>';

    const main = document.createElement('button');
    main.type = 'button';
    main.className = 'cb-main';
    main.setAttribute('aria-expanded', String(open));
    const kind = document.createElement('b');
    kind.textContent = typeName(b);
    const sum = document.createElement('span');
    sum.className = 'cb-sum';
    sum.textContent = CB.summary(b);
    main.append(kind, sum);
    main.onclick = () => select(b.id, { toggle: b.id === cs.selected });

    const actions = document.createElement('span');
    actions.className = 'cb-actions';
    const up = S.tinyBtn('↑', () => moveBlock(b.id, -1));
    up.disabled = i === 0;
    up.setAttribute('aria-label', 'Move ' + typeName(b) + ' up');
    const down = S.tinyBtn('↓', () => moveBlock(b.id, 1));
    down.disabled = i === cs.doc.blocks.length - 1;
    down.setAttribute('aria-label', 'Move ' + typeName(b) + ' down');
    actions.append(up, down);

    row.append(grip, main, actions);

    row.addEventListener('dragstart', e => {
      if (cs.editing) finishEdit();
      dragRowId = b.id;
      row.classList.add('dragging');
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', b.id);
    });
    row.addEventListener('dragend', () => {
      dragRowId = null;
      list.querySelectorAll('.drop-before, .drop-after, .dragging').forEach(el => el.classList.remove('drop-before', 'drop-after', 'dragging'));
    });
    row.addEventListener('dragover', e => {
      if (!dragRowId) return;
      e.preventDefault();
      const r = row.getBoundingClientRect();
      const before = e.clientY < r.top + r.height / 2;
      list.querySelectorAll('.drop-before, .drop-after').forEach(el => el.classList.remove('drop-before', 'drop-after'));
      row.classList.add(before ? 'drop-before' : 'drop-after');
    });
    row.addEventListener('drop', e => {
      e.preventDefault();
      if (!dragRowId) return;
      const r = row.getBoundingClientRect();
      const before = e.clientY < r.top + r.height / 2;
      const to = i + (before ? 0 : 1);
      const id = dragRowId;
      dragRowId = null;
      moveBlockTo(id, to);
    });

    list.appendChild(row);
    if (open){
      const settings = document.createElement('div');
      settings.className = 'cb-settings';
      settings.id = 'cs-settings';
      list.appendChild(settings);
    }
  });
}

function updateRowSummary(b){
  const root = blockById(rootId(b.id)) || b;
  const row = document.querySelector('.cb-row[data-id="' + cssId(root.id) + '"] .cb-sum');
  if (row) row.textContent = CB.summary(root);
}

function renderAddGrid(){
  const btn = $('cs-add');
  btn.setAttribute('aria-expanded', String(cs.adding));
  const loc = findLoc(cs.selected);
  const inColumn = !!(loc && loc.parent);
  btn.textContent = cs.adding ? 'Close' : inColumn ? '+ Add to this column' : (cs.selected ? '+ Add a block below the selected one' : '+ Add a block');
  const grid = $('cs-add-grid');
  grid.hidden = !cs.adding;
  grid.replaceChildren();
  if (!cs.adding) return;
  const fits = t => !inColumn || (CB.CHILD_TYPES.includes(t.type) && !t.role);
  const groups = inColumn
    ? [[COL_NAMES[loc.col], CB.ADD_MENU.common.concat(CB.ADD_MENU.more).filter(fits)]]
    : [['Common', CB.ADD_MENU.common], ['More', CB.ADD_MENU.more]];
  groups.forEach(([label, items]) => {
    const head = document.createElement('p');
    head.className = 'cs-add-label';
    head.textContent = label;
    grid.appendChild(head);
    items.forEach(t => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'choice';
      b.innerHTML = '<span>' + escapeHtml(t.name) + '</span><small>' + escapeHtml(t.note) + '</small>';
      b.onclick = () => addBlock(t);
      grid.appendChild(b);
    });
  });
}

$('cs-add').onclick = () => {
  if (cs.editing) finishEdit();
  cs.adding = !cs.adding;
  renderAddGrid();
  if (cs.adding) $('cs-add-grid').scrollIntoView({ block: 'nearest', behavior: 'smooth' });
};

// ---------------------------------------------------------------------------
// Settings for the selected block
// ---------------------------------------------------------------------------

function setProp(b, prop, value, opts){
  mutate(() => { b[prop] = value; }, b.id + ':' + prop);
  updateRowSummary(b);
  if (opts && opts.rebuild) renderSettings();
  queueRender();
}

function fld(labelText, control, hint){
  const wrap = document.createElement('div');
  wrap.className = 'fld';
  const label = document.createElement('label');
  const id = 'cs-' + Math.random().toString(36).slice(2, 9);
  label.htmlFor = id;
  label.innerHTML = '<span class="fname"></span>';
  label.firstChild.textContent = labelText;
  const focusable = control.matches('input, textarea, select') ? control : control.querySelector('input, textarea, select');
  if (focusable) focusable.id = id;
  wrap.append(label, control);
  if (hint){
    const p = document.createElement('p');
    p.className = 'hint';
    p.textContent = hint;
    wrap.appendChild(p);
  }
  return wrap;
}

function textCtl(b, prop, opts){
  const o = opts || {};
  const input = document.createElement(o.rows ? 'textarea' : 'input');
  if (o.rows) input.rows = o.rows; else input.type = o.type || 'text';
  input.value = b[prop] || '';
  input.placeholder = o.placeholder || '';
  input.dataset.prop = prop;
  input.oninput = () => setProp(b, prop, input.value, o);
  return input;
}

function segCtl(b, prop, options, opts){
  const wrap = document.createElement('div');
  wrap.className = 'seg';
  wrap.setAttribute('role', 'group');
  options.forEach(([value, label]) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = label;
    btn.setAttribute('aria-pressed', String(b[prop] === value));
    btn.onclick = () => {
      setProp(b, prop, value, opts);
      wrap.querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', String(x === btn)));
    };
    wrap.appendChild(btn);
  });
  return wrap;
}

function rangeCtl(b, prop, min, max, unit){
  const wrap = document.createElement('div');
  wrap.className = 'range';
  const input = document.createElement('input');
  input.type = 'range';
  input.min = min;
  input.max = max;
  input.value = b[prop];
  const out = document.createElement('output');
  out.textContent = b[prop] + (unit || '');
  input.oninput = () => {
    out.textContent = input.value + (unit || '');
    setProp(b, prop, Number(input.value));
  };
  wrap.append(input, out);
  return wrap;
}

function toggleCtl(b, prop, label, opts){
  const wrap = document.createElement('label');
  wrap.className = 'toggle';
  const input = document.createElement('input');
  input.type = 'checkbox';
  input.checked = b[prop] !== false && !!b[prop];
  input.onchange = () => setProp(b, prop, input.checked, opts);
  const span = document.createElement('span');
  span.textContent = label;
  wrap.append(input, span);
  return wrap;
}

function fontCtl(b, prop, defaultLabel){
  const select = document.createElement('select');
  const def = document.createElement('option');
  def.value = '';
  def.textContent = defaultLabel || 'Email default';
  select.appendChild(def);
  CB.FONTS.forEach(f => {
    const o = document.createElement('option');
    o.value = f.id;
    o.textContent = f.name;
    o.style.fontFamily = f.stack;
    select.appendChild(o);
  });
  select.value = b[prop] || '';
  select.onchange = () => setProp(b, prop, select.value);
  return select;
}

// Theme colours first, so a choice stays in key with the palette; then any colour.
function colorCtl(b, prop, keys, defaultKey){
  const t = theme();
  const wrap = document.createElement('div');
  wrap.className = 'colors';
  const mark = () => wrap.querySelectorAll('[data-color]').forEach(el =>
    el.setAttribute('aria-pressed', String((b[prop] || '') === el.dataset.color)));
  const swatch = (value, color, label) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'swatch' + (value ? '' : ' auto');
    btn.dataset.color = value;
    btn.title = label;
    btn.setAttribute('aria-label', label);
    btn.style.background = color;
    btn.onclick = () => { setProp(b, prop, value); custom.value = value || color; mark(); };
    wrap.appendChild(btn);
  };
  swatch('', t[defaultKey], 'Palette default');
  keys.filter(k => t[k] && t[k].toLowerCase() !== String(t[defaultKey]).toLowerCase())
    .forEach(k => swatch(t[k], t[k], k));
  const custom = document.createElement('input');
  custom.type = 'color';
  custom.value = /^#[0-9a-f]{6}$/i.test(b[prop] || '') ? b[prop] : t[defaultKey];
  custom.title = 'Any colour';
  custom.setAttribute('aria-label', 'Any colour');
  custom.oninput = () => { setProp(b, prop, custom.value); mark(); };
  wrap.appendChild(custom);
  mark();
  return wrap;
}

function bgCtl(b){
  const t = theme();
  const wrap = document.createElement('div');
  wrap.className = 'colors';
  const opts = [['', '#ffffff', 'None'], ['soft', t.quoteBg, 'Soft tint'], ['accent', t.accent, 'Accent']];
  const mark = () => wrap.querySelectorAll('[data-color]').forEach(el =>
    el.setAttribute('aria-pressed', String((b.bg || '') === el.dataset.color)));
  opts.forEach(([value, color, label]) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'swatch' + (value ? '' : ' none');
    btn.dataset.color = value;
    btn.title = label;
    btn.setAttribute('aria-label', 'Background: ' + label);
    btn.style.background = color;
    btn.onclick = () => { setProp(b, 'bg', value); mark(); };
    wrap.appendChild(btn);
  });
  const custom = document.createElement('input');
  custom.type = 'color';
  custom.value = /^#[0-9a-f]{6}$/i.test(b.bg || '') ? b.bg : '#ffffff';
  custom.setAttribute('aria-label', 'Any background colour');
  custom.oninput = () => { setProp(b, 'bg', custom.value); mark(); };
  wrap.appendChild(custom);
  mark();
  return wrap;
}

function imageCtl(b, prop, key){
  const wrap = document.createElement('div');
  const input = textCtl(b, prop, { type: 'url', placeholder: 'https://' });
  const oldInput = input.oninput;
  input.oninput = () => { oldInput(); renderProblems(); };
  wrap.appendChild(input);
  const row = document.createElement('div');
  row.className = 'row';
  row.style.marginTop = '7px';
  const pick = document.createElement('label');
  pick.className = 'image-upload';
  pick.textContent = cs.localImages[key] ? 'Choose a different preview image' : '+ Preview a local image';
  const file = document.createElement('input');
  file.type = 'file';
  file.accept = 'image/*';
  file.className = 'file-input';
  file.onchange = () => {
    const f = file.files && file.files[0];
    if (!f || !f.type.startsWith('image/')) return;
    const reader = new FileReader();
    reader.onload = () => { cs.localImages[key] = String(reader.result); renderSettings(); renderPreview(); };
    reader.readAsDataURL(f);
  };
  pick.appendChild(file);
  row.appendChild(pick);
  if (cs.localImages[key]){
    row.appendChild(S.tinyBtn('Remove preview', () => { delete cs.localImages[key]; renderSettings(); renderPreview(); }));
  }
  wrap.appendChild(row);
  return wrap;
}

// Repeating rows (details, PDF documents): add, edit, reorder, remove.
function rowsCtl(b, prop, columns, blank){
  const wrap = document.createElement('div');
  wrap.className = 'rows-ctl';
  const items = () => b[prop] || (b[prop] = []);
  const draw = () => {
    wrap.replaceChildren();
    items().forEach((item, i) => {
      const card = document.createElement('div');
      card.className = 'pdf-card';
      const head = document.createElement('div');
      head.className = 'pdf-head';
      const n = document.createElement('span');
      n.textContent = 'Row ' + (i + 1);
      const acts = document.createElement('div');
      acts.className = 'pdf-actions';
      const swap = d => { mutate(() => { const a = items(); [a[i], a[i + d]] = [a[i + d], a[i]]; }); draw(); queueRender(); updateRowSummary(b); };
      const up = S.tinyBtn('↑', () => swap(-1)); up.disabled = i === 0;
      const down = S.tinyBtn('↓', () => swap(1)); down.disabled = i === items().length - 1;
      const rm = S.tinyBtn('Remove', () => { mutate(() => items().splice(i, 1)); draw(); queueRender(); updateRowSummary(b); renderProblems(); });
      acts.append(up, down, rm);
      head.append(n, acts);
      card.appendChild(head);
      columns.forEach(([key, label, placeholder, type]) => {
        const input = document.createElement('input');
        input.type = type || 'text';
        input.value = item[key] || '';
        input.placeholder = placeholder || '';
        input.oninput = () => {
          mutate(() => { item[key] = input.value; }, b.id + ':' + prop + ':' + i + ':' + key);
          updateRowSummary(b);
          renderProblems();
          queueRender();
        };
        card.appendChild(fld(label, input));
      });
      wrap.appendChild(card);
    });
    const add = document.createElement('button');
    add.type = 'button';
    add.className = 'btn ghost small';
    add.textContent = '+ Add a row';
    add.onclick = () => { mutate(() => items().push(Object.assign({}, blank))); draw(); queueRender(); };
    wrap.appendChild(add);
  };
  draw();
  return wrap;
}

function pair(a, b){
  const d = document.createElement('div');
  d.className = 'fld-pair';
  d.append(a, b);
  return d;
}

function note(text){
  const p = document.createElement('p');
  p.className = 'notice good';
  p.textContent = text;
  return p;
}

// Bold, italic, underline and link, in the panel where they can be seen. With
// words selected in the preview they style those words; with nothing
// selected they style the whole block.
const STYLE_BUTTONS = [['bold', 'B', 'Bold (⌘B)'], ['italic', 'I', 'Italic (⌘I)'], ['underline', 'U', 'Underline (⌘U)'], ['link', 'Link', 'Link (⌘K)'], ['removeFormat', 'Clear', 'Remove bold, italic and underline']];

function styleCtl(b, field){
  const row = document.createElement('div');
  row.className = 'cs-style';
  row.dataset.keepEdit = '1';
  STYLE_BUTTONS.forEach(([cmd, label, title]) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'cs-style-' + cmd;
    btn.dataset.pformat = cmd;
    btn.textContent = label;
    btn.title = title;
    btn.setAttribute('aria-label', title);
    if (cmd !== 'link' && cmd !== 'removeFormat') btn.setAttribute('aria-pressed', 'false');
    btn.addEventListener('mousedown', e => e.preventDefault());   // keep the selection in the email
    btn.onclick = () => applyStyle(b.id, field, cmd);
    row.appendChild(btn);
  });
  return row;
}

function applyStyle(bid, field, cmd){
  const ed = cs.editing;
  const here = ed && ed.bid === bid && ed.field === field;
  const doc = idoc();
  const sel = doc && doc.getSelection();
  const hasWords = here && sel && sel.rangeCount && !sel.isCollapsed && ed.el.contains(sel.anchorNode);
  if (cmd === 'link'){
    if (hasWords || (here && currentLink(doc))) openLinkBox();
    else S.showToast('Select the words to link in the preview, then choose Link.');
    return;
  }
  if (!here){
    if (ed) finishEdit({ render: false });
    startEdit(bid, field);
  }
  const el = cs.editing && cs.editing.el;
  if (!el) return;
  if (!hasWords){
    const r = doc.createRange();
    r.selectNodeContents(el);
    sel.removeAllRanges();
    sel.addRange(r);
  }
  doc.execCommand(cmd, false, null);
  if (!hasWords){
    const r = doc.createRange();
    r.selectNodeContents(el);
    r.collapse(false);
    sel.removeAllRanges();
    sel.addRange(r);
  }
  onEditInput();
  updateFormatState();
}

const STYLE_HINT = 'Select words in the preview to style just those; with nothing selected, the whole block changes.';

const ALIGN3 = [['left', 'Left'], ['center', 'Centre'], ['right', 'Right']];
const INK_KEYS = ['ink', 'body', 'accent', 'link', 'muted', 'quoteAttr'];

// A column's contents as small rows: click one to edit it, or add another.
function columnCtl(b, col){
  const wrap = document.createElement('div');
  wrap.className = 'cs-col';
  (b.cols[col] || []).forEach(c => {
    const item = document.createElement('button');
    item.type = 'button';
    item.className = 'cs-col-item';
    const kind = document.createElement('b');
    kind.textContent = typeName(c);
    const sum = document.createElement('span');
    sum.textContent = CB.summary(c);
    item.append(kind, sum);
    item.onclick = () => select(c.id);
    wrap.appendChild(item);
  });
  if (!(b.cols[col] || []).length){
    const empty = document.createElement('p');
    empty.className = 'hint';
    empty.textContent = 'Empty.';
    wrap.appendChild(empty);
  }
  const addRow = document.createElement('div');
  addRow.className = 'cs-col-add';
  const label = document.createElement('span');
  label.textContent = 'Add:';
  addRow.appendChild(label);
  [['text', 'Text'], ['heading', 'Heading'], ['button', 'Button'], ['image', 'Image'], ['list', 'List'], ['divider', 'Line'], ['spacer', 'Space']].forEach(([type, name]) => {
    const a = document.createElement('button');
    a.type = 'button';
    a.className = 'link-btn';
    a.textContent = name;
    a.onclick = () => addToColumn(b.id, col, type);
    addRow.appendChild(a);
  });
  wrap.appendChild(addRow);
  return wrap;
}

const SETTINGS = {
  columns(b, add){
    add(note('Click anything in a column, in the preview or below, to edit it.'));
    add(fld('Widths', segCtl(b, 'ratio', [['1-1', 'Equal'], ['2-1', 'Wide left'], ['1-2', 'Wide right']])));
    add(pair(fld('Line up', segCtl(b, 'valign', [['top', 'Top'], ['middle', 'Middle']])), fld('Gap', rangeCtl(b, 'gap', 0, 60, ' px'))));
    add(fld('On phones', segCtl(b, 'stack', [[true, 'Stack'], [false, 'Side by side']]), 'Stacking puts the right column under the left on narrow screens.'));
    add(fld(COL_NAMES[0], columnCtl(b, 0)));
    add(fld(COL_NAMES[1], columnCtl(b, 1)));
  },
  title(b, add){
    add(note('Click the title in the preview to edit it in place.'));
    add(fld('Small line above', textCtl(b, 'eyebrow', { placeholder: 'Announcement · All welcome' })));
    add(fld('Title', textCtl(b, 'text', { rows: 2 })));
    add(fld('Alignment', segCtl(b, 'align', ALIGN3)));
    add(fld('Size', rangeCtl(b, 'size', 20, 48, ' px')));
    add(pair(fld('Font', fontCtl(b, 'font', 'Heading font')), fld('Rule', toggleCtl(b, 'rule', 'Short line below'))));
    add(fld('Colour', colorCtl(b, 'color', INK_KEYS, 'ink')));
  },
  heading(b, add){
    add(fld('Text', textCtl(b, 'text')));
    add(fld('Style', segCtl(b, 'variant', [['heading', 'Heading'], ['label', 'Small caps label']], { rebuild: true })));
    add(fld('Alignment', segCtl(b, 'align', ALIGN3)));
    if (b.variant !== 'label'){
      add(fld('Size', rangeCtl(b, 'size', 14, 40, ' px')));
      add(fld('Font', fontCtl(b, 'font', 'Heading font')));
    }
    add(fld('Colour', colorCtl(b, 'color', INK_KEYS, b.variant === 'label' ? 'accent' : 'ink')));
  },
  text(b, add){
    add(note(b.role === 'opening' ? 'Click the opening in the preview to type. It sits straight after the title.'
      : b.role === 'closing' ? 'Click the closing in the preview to type. Press Shift+Enter for a new line, such as your name.'
      : 'Click the text in the preview to type.'));
    add(fld('Style', styleCtl(b, 'html'), STYLE_HINT));
    add(fld('Alignment', segCtl(b, 'align', ALIGN3.concat([['justify', 'Justify']]))));
    add(fld('Size', rangeCtl(b, 'size', 12, 24, ' px')));
    add(fld('Font', fontCtl(b, 'font', 'Text font')));
    add(fld('Colour', colorCtl(b, 'color', INK_KEYS, 'body')));
  },
  button(b, add){
    add(fld('Button text', textCtl(b, 'label', { placeholder: 'Register now' })));
    const url = textCtl(b, 'url', { type: 'url', placeholder: 'https://' });
    const old = url.oninput; url.oninput = () => { old(); renderProblems(); };
    add(fld('Link', url, 'Where the button goes. Without a link the button is left out.'));
    add(fld('Note below (optional)', textCtl(b, 'note', { placeholder: 'Open to all · No charge' })));
    add(fld('Alignment', segCtl(b, 'align', ALIGN3)));
    add(pair(fld('Width', segCtl(b, 'width', [['fit', 'Fit text'], ['full', 'Full']])), fld('Shape', segCtl(b, 'shape', [['square', '▭'], ['rounded', '▢'], ['pill', '⬭']]))));
    add(fld('Text size', rangeCtl(b, 'size', 11, 20, ' px')));
    add(fld('Capitals', toggleCtl(b, 'caps', 'Spaced capitals')));
    add(fld('Button colour', colorCtl(b, 'color', ['accent', 'ink', 'link', 'quoteAttr', 'footerBg'], 'accent')));
    add(fld('Text colour', colorCtl(b, 'textColor', ['accentText', 'ink', 'cardBg'], 'accentText')));
  },
  image(b, add, o){
    add(fld('Image URL', imageCtl(b, 'src', b.id), 'Upload in Mailchimp’s Content Studio and paste the hosted link. Local previews are never exported.'));
    add(fld('Description (alt text)', textCtl(b, 'alt', { placeholder: 'Kārtikā Pūjā poster' })));
    const link = textCtl(b, 'link', { type: 'url', placeholder: 'https:// (optional)' });
    const old = link.oninput; link.oninput = () => { old(); renderProblems(); };
    add(fld('Link when tapped', link));
    if (!(o && o.child)) add(fld('Edge to edge', toggleCtl(b, 'bleed', 'Fill the full email width', { rebuild: true })));
    if (!b.bleed || (o && o.child)){
      add(fld('Width', rangeCtl(b, 'width', 20, 100, '%')));
      add(fld('Alignment', segCtl(b, 'align', ALIGN3)));
    }
  },
  details(b, add){
    add(fld('Heading above (optional)', textCtl(b, 'title', { placeholder: 'Dates ahead' })));
    add(fld('Boxed', toggleCtl(b, 'boxed', 'Tinted box')));
    add(fld('Rows', rowsCtl(b, 'rows', [['label', 'Label', 'Date'], ['value', 'Value', 'Thursday, 6 August'], ['url', 'Link (optional)', 'https://', 'url']], { label: '', value: '', url: '' })));
  },
  list(b, add){
    add(fld('Items', textCtl(b, 'items', { rows: 6, placeholder: 'One item per line' }), 'One item per line.'));
    add(fld('Style', segCtl(b, 'variant', [['bullet', '• Bullets'], ['number', '1. Numbers']])));
    add(fld('Size', rangeCtl(b, 'size', 12, 22, ' px')));
    add(fld('Font', fontCtl(b, 'font', 'Text font')));
    add(fld('Colour', colorCtl(b, 'color', INK_KEYS, 'body')));
  },
  quote(b, add){
    add(note('Click the quotation in the preview to edit it.'));
    add(fld('Style', styleCtl(b, 'html'), STYLE_HINT));
    add(fld('Attribution', textCtl(b, 'attr', { placeholder: 'Amma' })));
  },
  story(b, add){
    add(note('Click the headline or text in the preview to edit them.'));
    add(fld('Headline', textCtl(b, 'headline')));
    add(fld('Text style', styleCtl(b, 'html'), STYLE_HINT));
    add(fld('Image URL (optional)', imageCtl(b, 'imageSrc', b.id + ':image')));
    add(pair(fld('Link text', textCtl(b, 'linkLabel', { placeholder: 'Read more' })), fld('Link', (() => {
      const i = textCtl(b, 'linkUrl', { type: 'url', placeholder: 'https://' });
      const old = i.oninput; i.oninput = () => { old(); renderProblems(); };
      return i;
    })())));
    add(pair(fld('Number', toggleCtl(b, 'numbered', '01, 02…')), fld('Line below', toggleCtl(b, 'rule', 'Separator'))));
  },
  documents(b, add){
    add(fld('Heading', textCtl(b, 'title', { placeholder: 'Documents' })));
    add(fld('Files', rowsCtl(b, 'items', [['title', 'Title', 'Meeting agenda'], ['url', 'Link', 'https://…', 'url']], { title: '', url: '' }), 'Upload each PDF in Mailchimp’s Content Studio and paste its link.'));
  },
  divider(b, add){
    add(fld('Style', segCtl(b, 'variant', [['full', 'Full width'], ['short', 'Short rule']])));
    add(fld('Thickness', rangeCtl(b, 'thickness', 1, 4, ' px')));
    add(fld('Colour', colorCtl(b, 'color', ['border', 'rule', 'accent', 'ink'], b.variant === 'short' ? 'rule' : 'border')));
  },
  spacer(b, add){
    add(fld('Height', rangeCtl(b, 'height', 4, 120, ' px')));
  }
};

function renderSettings(){
  const holder = $('cs-settings');
  if (!holder) return;
  const b = blockById(cs.selected);
  holder.replaceChildren();
  if (!b) return;
  const add = el => holder.appendChild(el);
  const loc = findLoc(b.id);
  const child = !!(loc && loc.parent);
  if (child){
    const crumb = document.createElement('div');
    crumb.className = 'cs-crumb';
    const back = document.createElement('button');
    back.type = 'button';
    back.className = 'link-btn';
    back.textContent = '← Columns';
    back.onclick = () => select(loc.parent.id);
    const where = document.createElement('span');
    where.textContent = COL_NAMES[loc.col] + ' · ' + typeName(b);
    crumb.append(back, where);
    add(crumb);
  }
  SETTINGS[b.type](b, add, { child });

  if (b.type !== 'spacer'){
    const spacing = document.createElement('div');
    spacing.className = 'cb-group';
    spacing.appendChild(pair(fld('Space above', rangeCtl(b, 'padTop', 0, 80, ' px')), fld('Space below', rangeCtl(b, 'padBottom', 0, 80, ' px'))));
    if (!child) spacing.appendChild(fld('Background', bgCtl(b)));
    add(spacing);
  }

  const actions = document.createElement('div');
  actions.className = 'row cb-block-actions';
  if (child) actions.append(S.tinyBtn(loc.col === 0 ? 'Move to right column' : 'Move to left column', () => moveToOtherColumn(b.id)));
  if (b.type === 'columns') actions.append(S.tinyBtn('Swap columns', () => swapColumns(b.id)));
  actions.append(
    S.tinyBtn('Duplicate', () => duplicateBlock(b.id)),
    S.tinyBtn('Delete', () => deleteBlock(b.id))
  );
  add(actions);
}

// Inline typing updates the matching panel field, unless that field has focus.
function syncPanelField(b, prop){
  if (b.id !== cs.selected) return;
  const input = document.querySelector('#cs-settings [data-prop="' + prop + '"]');
  if (input && document.activeElement !== input) input.value = b[prop] || '';
}

// ---------------------------------------------------------------------------
// Email settings (fonts, preview text, subject, logo)
// ---------------------------------------------------------------------------

function renderEmailSettings(){
  const holder = $('cs-email-settings');
  holder.replaceChildren();
  const s = cs.doc.settings;
  const setting = (key, value) => {
    mutate(() => { s[key] = value; }, 'settings:' + key);
    queueRender();
  };
  const fontSel = (key, label) => {
    const select = document.createElement('select');
    CB.FONTS.forEach(f => {
      const o = document.createElement('option');
      o.value = f.id;
      o.textContent = f.name;
      select.appendChild(o);
    });
    select.value = s[key];
    select.onchange = () => setting(key, select.value);
    return fld(label, select);
  };
  holder.appendChild(pair(fontSel('headingFont', 'Heading font'), fontSel('bodyFont', 'Text font')));
  const subject = document.createElement('input');
  subject.type = 'text';
  subject.value = S.getSubject();
  subject.placeholder = 'Subject line';
  subject.oninput = () => { S.setSubject(subject.value); $('preview-subject').textContent = subject.value; scheduleSave(); };
  holder.appendChild(fld('Subject', subject, 'Set this in Mailchimp too — it is not part of the HTML.'));
  const pre = document.createElement('textarea');
  pre.rows = 2;
  pre.value = s.preheader || '';
  pre.oninput = () => { setting('preheader', pre.value); $('preview-preheader').textContent = pre.value; };
  holder.appendChild(fld('Preview text', pre, 'The short line shown beside the subject in the inbox.'));
  const logo = document.createElement('input');
  logo.type = 'url';
  logo.value = s.logoUrl || '';
  logo.placeholder = 'Leave blank for the Society logo';
  logo.oninput = () => setting('logoUrl', logo.value.trim());
  holder.appendChild(fld('Logo URL', logo));
  const row = document.createElement('div');
  row.className = 'row';
  row.appendChild(S.tinyBtn('Copy subject', () => S.copyText(S.getSubject(), () => S.showToast('Subject copied.'))));
  row.appendChild(S.tinyBtn('Copy preview text', () => S.copyText(s.preheader || '', () => S.showToast('Preview text copied.'))));
  holder.appendChild(row);
}

$('cs-email-block').addEventListener('toggle', () => { if ($('cs-email-block').open) renderEmailSettings(); });

// ---------------------------------------------------------------------------
// Wiring
// ---------------------------------------------------------------------------

$('cs-start-saved').onclick = () => start('saved');
$('cs-start-draft').onclick = () => start('draft');
$('cs-start-newsletter').onclick = () => start('newsletter');
$('cs-start-blank').onclick = () => start('blank');
$('cs-cancel').onclick = () => $('custom-dialog').close();
$('cs-undo').onclick = undo;
$('cs-redo').onclick = redo;
$('cs-restart').onclick = () => { finishEdit(); openDialog(); };

document.addEventListener('keydown', e => {
  if (!cs.active) return;
  const t = e.target;
  if (t && t.matches && t.matches('input, textarea, select')) return;   // native undo inside fields
  const mod = e.metaKey || e.ctrlKey;
  if (mod && e.key.toLowerCase() === 'z'){ e.preventDefault(); if (e.shiftKey) redo(); else undo(); }
  else if (mod && e.key.toLowerCase() === 'y'){ e.preventDefault(); redo(); }
});

// Saved before the tab closes, so the last few keystrokes are never lost.
window.addEventListener('pagehide', () => { if (cs.active){ if (cs.editing) finishEdit({ render: false }); save(); } });

window.CustomStudio = {
  active: () => cs.active,
  open: openDialog,
  leave: () => { if (cs.active) leave(); },
  refresh: () => { if (cs.active){ renderPreview(); if ($('cs-email-block').open) renderEmailSettings(); renderSettings(); } },
  exportHtml: () => { if (cs.editing) finishEdit(); return exportHtml(); },
  problems: () => CB.problems(cs.doc, { localImages: cs.localImages }),
  preheader: () => (cs.doc && cs.doc.settings.preheader) || '',
  localImageList,
  setImageUrl,
  fileSlug: () => {
    const title = (cs.doc.blocks.find(b => b.type === 'title' && b.text) || {}).text || cs.doc.kind;
    return title;
  }
};

})();
