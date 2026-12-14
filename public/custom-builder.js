(function(root){
'use strict';
// Customize: the email as an ordered list of blocks.
//
// The form-driven layouts in email-builder.js are fixed templates with named
// slots. Here the email is a document — { settings, blocks[] } — that can be
// reordered, extended and restyled freely. Each block renders to one table row
// using the same email-safe patterns the builder uses (table layout, inline
// styles, mso line-height rules, the bulletproof button), between the builder's
// own masthead and footer, so the Society header and the unsubscribe footer are
// always there and always the same.
//
// Nothing in a custom email is meant to be edited inside Mailchimp, so blocks
// carry no mc:edit regions. Incomplete blocks (an image with no hosted URL, a
// button with no link) are left out of the export and reported by problems().

const EB = root.EmailBuilder || (typeof window !== 'undefined' && window.EmailBuilder);
if (!EB) throw new Error('custom-builder.js needs email-builder.js loaded first');

const esc = EB.esc;
const SANS = EB.SANS;

// Email-safe stacks only: these render in Gmail, Outlook and Apple Mail alike.
const FONTS = [
  { id:'georgia',   name:'Georgia',          stack:"Georgia,'Times New Roman',serif" },
  { id:'times',     name:'Times New Roman',  stack:"'Times New Roman',Times,serif" },
  { id:'palatino',  name:'Palatino',         stack:"'Palatino Linotype',Palatino,'Book Antiqua',serif" },
  { id:'arial',     name:'Arial',            stack:"Arial,Helvetica,sans-serif" },
  { id:'helvetica', name:'Helvetica',        stack:"'Helvetica Neue',Helvetica,Arial,sans-serif" },
  { id:'verdana',   name:'Verdana',          stack:"Verdana,Geneva,sans-serif" },
  { id:'tahoma',    name:'Tahoma',           stack:"Tahoma,Verdana,Segoe,sans-serif" },
  { id:'trebuchet', name:'Trebuchet MS',     stack:"'Trebuchet MS',Helvetica,sans-serif" },
  { id:'courier',   name:'Courier New',      stack:"'Courier New',Courier,monospace" }
];

const BLOCK_TYPES = [
  { type:'title',     name:'Title',          note:'Event name with a small line above' },
  { type:'heading',   name:'Heading',        note:'A section heading' },
  { type:'text',      name:'Text',           note:'Paragraphs with bold, italic and links' },
  { type:'button',    name:'Button',         note:'A link people tap' },
  { type:'image',     name:'Image',          note:'Poster, banner or photo' },
  { type:'details',   name:'Details',        note:'Date, time, venue — any label and value' },
  { type:'list',      name:'List',           note:'Bulleted or numbered items' },
  { type:'quote',     name:'Quotation',      note:'A quote with attribution' },
  { type:'story',     name:'Story',          note:'Newsletter item: image, headline, text, link' },
  { type:'documents', name:'PDF documents',  note:'Links to hosted PDFs' },
  { type:'divider',   name:'Divider',        note:'A line between sections' },
  { type:'spacer',    name:'Space',          note:'Empty vertical space' },
  { type:'columns',   name:'Columns',        note:'Two columns side by side' }
];

// What a column can hold. Wide or structural blocks (titles, details, stories,
// PDFs, other columns) stay full width.
const CHILD_TYPES = ['text', 'heading', 'button', 'image', 'list', 'divider', 'spacer'];

// The Add menu. Opening and closing are text blocks with a fixed place: the
// opening goes straight after the title, the closing at the very end.
const ADD_MENU = {
  common: [
    { key:'opening', type:'text', role:'opening', name:'Opening', note:'First lines after the title' },
    { key:'text',    type:'text',    name:'Text',    note:'Paragraphs' },
    { key:'heading', type:'heading', name:'Heading', note:'A section heading' },
    { key:'button',  type:'button',  name:'Button',  note:'A link people tap' },
    { key:'image',   type:'image',   name:'Image',   note:'Poster or photo' },
    { key:'columns', type:'columns', name:'Columns', note:'Two texts side by side' },
    { key:'buttons', type:'columns', preset:'buttons', name:'Two buttons', note:'Side by side' },
    { key:'closing', type:'text', role:'closing', name:'Closing', note:'Sign-off at the end' }
  ],
  more: ['title', 'details', 'list', 'quote', 'story', 'documents', 'divider', 'spacer']
    .map(type => Object.assign({ key: type }, BLOCK_TYPES.find(t => t.type === type)))
};

const ROLE_NAMES = { opening: 'Opening', closing: 'Closing' };
function blockName(b){
  if (b && b.type === 'text' && ROLE_NAMES[b.role]) return ROLE_NAMES[b.role];
  return (BLOCK_TYPES.find(t => t.type === (b && b.type)) || {}).name || (b && b.type) || '';
}

const DEFAULTS = {
  title:     () => ({ eyebrow:'', text:'', rule:true, align:'center', size:32, color:'', padTop:34, padBottom:0 }),
  heading:   () => ({ text:'', variant:'heading', size:22, align:'left', color:'', padTop:28, padBottom:0 }),
  text:      () => ({ html:'', role:'', size:16, align:'left', color:'', font:'', padTop:20, padBottom:0 }),
  button:    () => ({ label:'Register now', url:'', note:'', align:'center', width:'fit', shape:'rounded', color:'', textColor:'', size:14, caps:true, padTop:28, padBottom:0 }),
  image:     () => ({ src:'', alt:'', link:'', width:100, align:'center', bleed:false, padTop:24, padBottom:0 }),
  details:   () => ({ title:'', rows:[{ label:'Date', value:'', url:'' }, { label:'Time', value:'', url:'' }, { label:'Venue', value:'', url:'' }], boxed:false, padTop:28, padBottom:0 }),
  list:      () => ({ items:'', variant:'bullet', size:16, color:'', padTop:16, padBottom:0 }),
  quote:     () => ({ html:'', attr:'', padTop:26, padBottom:0 }),
  story:     () => ({ headline:'', html:'', imageSrc:'', linkLabel:'', linkUrl:'', numbered:true, rule:true, padTop:26, padBottom:26 }),
  documents: () => ({ title:'Documents', items:[{ title:'', url:'' }], padTop:28, padBottom:0 }),
  divider:   () => ({ variant:'full', thickness:1, color:'', padTop:24, padBottom:0 }),
  spacer:    () => ({ height:24 }),
  columns:   () => ({ ratio:'1-1', gap:24, valign:'top', stack:true, cols:[[childBlock('text')], [childBlock('text')]], padTop:24, padBottom:0 })
};

// A block made to sit in a column: no space above the first one, and no
// background of its own (the row has one).
function childBlock(type, props){
  // A button fills its column: a fitted one can be wider than a narrow column.
  const fit = type === 'button' ? { width:'full' } : {};
  return createBlock(type, Object.assign({ padTop:0, padBottom:0 }, fit, props || {}));
}

// Every block in reading order, column contents included.
function allBlocks(blocks){
  const out = [];
  (blocks || []).forEach(b => {
    if (!b) return;
    out.push(b);
    if (b.type === 'columns' && Array.isArray(b.cols)) b.cols.forEach(col => (col || []).forEach(c => c && out.push(c)));
  });
  return out;
}

function columnsPreset(preset){
  if (preset === 'buttons'){
    return { stack:false, cols:[[childBlock('button', { label:'Register', align:'center', width:'full' })], [childBlock('button', { label:'Watch live', align:'center', width:'full' })]] };
  }
  return null;
}

let idCounter = 0;
function newId(){
  idCounter += 1;
  return 'b' + Date.now().toString(36) + idCounter.toString(36) + Math.random().toString(36).slice(2, 6);
}

function createBlock(type, props){
  if (!DEFAULTS[type]) throw new Error('Unknown block type: ' + type);
  return Object.assign({ id:newId(), type, bg:'' }, DEFAULTS[type](), props || {});
}

function defaultSettings(){
  return { preheader:'', logoUrl:'', bodyFont:'georgia', headingFont:'georgia' };
}

// ---------------------------------------------------------------------------
// Rich text: a deliberately tiny HTML subset
// ---------------------------------------------------------------------------
//
// Text blocks keep paragraphs, line breaks, bold, italic, underline and links —
// the formatting that survives every email client. Everything else (spans,
// styles, classes, pasted Word markup, scripts) is reduced to its text. This is
// a tokenizer rather than a DOM walk so the same function runs in the browser
// and under node --test.

const RICH_TAGS = { p:1, br:1, b:1, i:1, u:1, a:1 };
const TAG_ALIAS = { strong:'b', em:'i', div:'p', h1:'p', h2:'p', h3:'p', h4:'p', li:'p' };
const DROP_WITH_CONTENT = { script:1, style:1, title:1, head:1, template:1, noscript:1, iframe:1, object:1, svg:1 };

function safeHref(raw){
  const url = String(raw || '').trim()
    .replace(/&amp;/gi, '&').replace(/&quot;/gi, '"').replace(/&#39;/g, "'");
  if (/^\*\|[A-Z0-9_:]+\|\*$/.test(url)) return url;                 // Mailchimp merge tag
  if (/^mailto:[^\s<>"]+$/i.test(url) || /^tel:[+\d\s().-]+$/i.test(url)) return url;
  if (!/^https?:\/\//i.test(url)) return '';
  try {
    const u = new URL(url);
    if (!u.hostname || u.username || u.password) return '';
    return u.href;
  } catch (e) { return ''; }
}

function attrEsc(s){ return esc(s).replace(/"/g, '&quot;'); }

function cleanText(t){
  return String(t)
    .replace(/&(?!(?:#\d+|#x[0-9a-f]+|[a-z][a-z0-9]*);)/gi, '&amp;')
    .replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function sanitizeRich(input){
  const html = String(input == null ? '' : input);
  const re = /<!--[\s\S]*?-->|<\/?([a-zA-Z][a-zA-Z0-9-]*)\b((?:[^>"']|"[^"]*"|'[^']*')*)>/g;
  const stack = [];
  let out = '';
  let last = 0;
  let m;

  const closeTo = tag => {
    const at = stack.lastIndexOf(tag);
    if (at < 0) return;
    while (stack.length > at) out += '</' + stack.pop() + '>';
  };

  while ((m = re.exec(html))){
    out += cleanText(html.slice(last, m.index));
    last = re.lastIndex;
    if (!m[1]) continue;                                  // comment
    const raw = m[1].toLowerCase();
    const closing = m[0][1] === '/';

    if (DROP_WITH_CONTENT[raw]){
      if (!closing){
        const end = new RegExp('</' + raw + '\\s*>', 'i');
        end.lastIndex = 0;
        const rest = html.slice(last);
        const hit = end.exec(rest);
        last = hit ? last + hit.index + hit[0].length : html.length;
        re.lastIndex = last;
      }
      continue;
    }

    const tag = TAG_ALIAS[raw] || raw;
    if (!RICH_TAGS[tag]) continue;

    if (tag === 'br'){ out += '<br>'; continue; }
    if (closing){ closeTo(tag); continue; }

    if (tag === 'p'){
      // Paragraphs never nest: a new one closes whatever is still open.
      while (stack.length) out += '</' + stack.pop() + '>';
      out += '<p>';
      stack.push('p');
      continue;
    }
    if (tag === 'a'){
      const hm = /\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(m[2] || '');
      const href = hm ? safeHref(hm[1] != null ? hm[1] : hm[2] != null ? hm[2] : hm[3]) : '';
      if (!href || stack.includes('a')) continue;
      out += '<a href="' + attrEsc(href) + '">';
      stack.push('a');
      continue;
    }
    if (stack.includes(tag)) continue;                     // <b><b> adds nothing
    out += '<' + tag + '>';
    stack.push(tag);
  }
  out += cleanText(html.slice(last));
  while (stack.length) out += '</' + stack.pop() + '>';

  // Inline content outside any paragraph is gathered into one.
  return normaliseParagraphs(out);
}

function normaliseParagraphs(html){
  const parts = [];
  let loose = '';
  const re = /<p>([\s\S]*?)<\/p>/g;
  let last = 0;
  let m;
  while ((m = re.exec(html))){
    loose += html.slice(last, m.index);
    if (loose.trim()){ parts.push(loose.trim()); }
    loose = '';
    parts.push(m[1]);
    last = re.lastIndex;
  }
  loose += html.slice(last);
  if (loose.trim()) parts.push(loose.trim());
  return parts
    .map(p => p.replace(/^(?:\s|<br>|&nbsp;)+|(?:\s|<br>|&nbsp;)+$/g, ''))
    .map(p => '<p>' + p + '</p>')
    .join('');
}

function richIsEmpty(html){
  return !String(html || '').replace(/<[^>]*>/g, '').replace(/&nbsp;|\s/g, '');
}

function plainToRich(text){
  return String(text || '').split(/\n+/).map(s => s.trim()).filter(Boolean)
    .map(s => '<p>' + esc(s) + '</p>').join('');
}

function richToPlain(html){
  return String(html || '')
    .replace(/<br>/g, '\n').replace(/<\/p>/g, '\n').replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&')
    .trim();
}

// Paragraphs get their spacing and links their colour inline, because email
// clients ignore most <style> rules.
function richToEmail(html, o){
  const paras = String(html || '').match(/<p>[\s\S]*?<\/p>/g) || [];
  const kept = paras.filter(p => !richIsEmpty(p));
  return kept.map((p, i) => {
    const inner = p.slice(3, -4)
      .replace(/<a href="([^"]*)">/g, (_, href) => '<a href="' + mapLink(href, o) + '" target="_blank" style="color:' + o.link + '; text-decoration:underline;">');
    return '<p style="margin:0 0 ' + (i === kept.length - 1 ? 0 : o.gap) + 'px 0;">' + inner + '</p>';
  }).join('');
}

function mapLink(href, o){
  return o.mapUrl ? attrEsc(o.mapUrl(href.replace(/&amp;/g, '&').replace(/&quot;/g, '"'))) : href;
}

// ---------------------------------------------------------------------------
// Value guards — the document comes from localStorage too, so nothing is trusted
// ---------------------------------------------------------------------------

function hex(v, fallback){ return /^#[0-9a-f]{6}$/i.test(String(v || '')) ? v : fallback; }
function num(v, min, max, fallback){
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : fallback;
}
function pick(v, allowed, fallback){ return allowed.includes(v) ? v : fallback; }
function fontStack(id, fallbackId){
  const f = FONTS.find(x => x.id === id) || FONTS.find(x => x.id === fallbackId) || FONTS[0];
  return f.stack.replace(/"/g, "'");
}
function lineHeight(size, ratio){ return Math.round(size * ratio); }

function imageUrl(v){
  const s = String(v || '').trim();
  return /^https?:\/\//i.test(s) ? safeHref(s) : '';
}

// ---------------------------------------------------------------------------
// Block renderers
// ---------------------------------------------------------------------------
//
// Each returns the inner markup of the block's cell, or '' when the block has
// nothing to show (in export) — the wrapper is added by renderBlock.

// Optional lines (the line above a title, a note under a button) are left out
// of the export when empty; in the editor their placeholder shows only on the
// selected block, so the preview matches the export everywhere else.
const OPTIONAL_FIELDS = { eyebrow:1, note:1, attr:1 };

function editAttr(ctx, field, placeholder, rich){
  if (!ctx.editor) return '';
  return ' data-edit="' + field + '"' + (rich ? ' data-rich="1"' : '') + (OPTIONAL_FIELDS[field] ? ' data-optional="1"' : '') + ' data-ph="' + attrEsc(placeholder) + '"';
}

function textOrBreaks(s){ return esc(String(s || '').trim()).replace(/\n/g, '<br />'); }

const RENDER = {

  title(b, t, ctx){
    if (!ctx.editor && !String(b.text || '').trim() && !String(b.eyebrow || '').trim()) return '';
    const align = pick(b.align, ['left', 'center', 'right'], 'center');
    const size = num(b.size, 18, 56, 32);
    const rows = [];
    if (String(b.eyebrow || '').trim() || ctx.editor){
      rows.push(`          <tr><td align="${align}" style="font-family:${SANS}; font-size:11px; line-height:16px; mso-line-height-rule:exactly; letter-spacing:3px; text-transform:uppercase; color:${t.quoteAttr};"${editAttr(ctx, 'eyebrow', 'Small line above the title')}>${textOrBreaks(b.eyebrow)}</td></tr>`);
    }
    if (String(b.text || '').trim() || ctx.editor){
      rows.push(`          <tr><td align="${align}" class="h1" style="font-family:${fontStack(b.font, ctx.settings.headingFont)}; font-size:${size}px; line-height:${lineHeight(size, 1.25)}px; mso-line-height-rule:exactly; color:${hex(b.color, t.ink)};${rows.length ? ' padding-top:10px;' : ''}"${editAttr(ctx, 'text', 'Title')}>${textOrBreaks(b.text)}</td></tr>`);
    }
    if (b.rule !== false){
      rows.push(`          <tr><td align="${align}" style="padding-top:16px;">
            <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="56"${align === 'center' ? ' align="center"' : align === 'right' ? ' align="right"' : ''}><tr>
              <td bgcolor="${t.rule}" height="2" style="background-color:${t.rule}; font-size:0; line-height:0; height:2px; width:56px;">&nbsp;</td>
            </tr></table>
          </td></tr>`);
    }
    return `        <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%">
${rows.join('\n')}
        </table>`;
  },

  heading(b, t, ctx){
    if (!ctx.editor && !String(b.text || '').trim()) return '';
    const align = pick(b.align, ['left', 'center', 'right'], 'left');
    if (b.variant === 'label'){
      return `        <p style="margin:0; text-align:${align}; font-family:${SANS}; font-size:13px; line-height:18px; mso-line-height-rule:exactly; letter-spacing:1.5px; text-transform:uppercase; font-weight:bold; color:${hex(b.color, t.accent)};"${editAttr(ctx, 'text', 'Heading')}>${textOrBreaks(b.text)}</p>`;
    }
    const size = num(b.size, 14, 48, 22);
    return `        <p style="margin:0; text-align:${align}; font-family:${fontStack(b.font, ctx.settings.headingFont)}; font-size:${size}px; line-height:${lineHeight(size, 1.3)}px; mso-line-height-rule:exactly; color:${hex(b.color, t.ink)};"${editAttr(ctx, 'text', 'Heading')}>${textOrBreaks(b.text)}</p>`;
  },

  text(b, t, ctx){
    const TEXT_PLACEHOLDER = { opening: 'Dear friends, …', closing: 'With love, and your name' };
    const html = sanitizeRich(b.html);
    if (!ctx.editor && richIsEmpty(html)) return '';
    const size = num(b.size, 11, 28, 16);
    const align = pick(b.align, ['left', 'center', 'right', 'justify'], 'left');
    const body = richToEmail(html, { gap: Math.round(size), link: t.link, mapUrl: ctx.mapUrl });
    const style = `font-family:${fontStack(b.font, ctx.settings.bodyFont)}; font-size:${size}px; line-height:${lineHeight(size, 1.625)}px; mso-line-height-rule:exactly; color:${hex(b.color, t.body)}; text-align:${align};`;
    return ctx.editor
      ? `        <div style="${style}"${editAttr(ctx, 'html', TEXT_PLACEHOLDER[b.role] || 'Write something…', true)}>${body}</div>`
      : `        <div style="${style}">${body}</div>`;
  },

  button(b, t, ctx){
    const url = safeHref(b.url);
    const label = String(b.label || '').trim();
    if (!ctx.editor && (!url || !label)) return ctx.editor ? '' : noteOnly(b, t);
    const align = pick(b.align, ['left', 'center', 'right'], 'center');
    const size = num(b.size, 11, 22, 14);
    const radius = { square:0, rounded:4, pill:30 }[b.shape] != null ? { square:0, rounded:4, pill:30 }[b.shape] : 4;
    const bg = hex(b.color, t.accent);
    const fg = hex(b.textColor, t.accentText);
    const full = b.width === 'full';
    const caps = b.caps !== false;
    const href = url ? attrEsc(ctx.mapUrl ? ctx.mapUrl(url) : url) : '#';
    const note = String(b.note || '').trim();
    return `        <table role="presentation" cellpadding="0" cellspacing="0" border="0" class="btn"${full ? ' width="100%"' : ''}${align !== 'left' && !full ? ` align="${align}"` : ''}><tr>
          <td align="center" bgcolor="${bg}" style="background-color:${bg}; border-radius:${radius}px;">
            <a href="${href}" target="_blank" style="display:${full ? 'block' : 'inline-block'}; padding:${Math.round(size * 1.15)}px ${full ? 20 : Math.round(size * 2.85)}px; font-family:${SANS}; font-size:${size}px; line-height:${size + 4}px; mso-line-height-rule:exactly;${caps ? ' letter-spacing:2px; text-transform:uppercase;' : ''} color:${fg}; text-decoration:none; border-radius:${radius}px; font-weight:bold;"${editAttr(ctx, 'label', 'Button text')}>${esc(label)}</a>
          </td>
        </tr></table>${note || ctx.editor ? `
        <div style="clear:both; font-family:${SANS}; font-size:12px; line-height:18px; color:${t.muted}; padding-top:12px; text-align:${align};"${editAttr(ctx, 'note', 'Note below the button (optional)')}>${esc(note)}</div>` : ''}`;
  },

  image(b, t, ctx){
    const url = imageUrl(b.src);
    const preview = ctx.editor || ctx.preview ? (url || (ctx.localImages && ctx.localImages[b.id]) || '') : url;
    const align = pick(b.align, ['left', 'center', 'right'], 'center');
    const pct = b.bleed && !ctx.inColumn ? 100 : num(b.width, 20, 100, 100);
    const bleed = b.bleed && !ctx.inColumn;
    const px = bleed ? 600 : Math.round((ctx.width || 512) * pct / 100);
    if (!preview){
      if (!ctx.editor) return '';
      return `        <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%"><tr>
          <td align="center" valign="middle" height="220" style="height:220px; background-color:${t.posterBg}; border:1px dashed ${t.posterLine}; font-family:'Courier New',Courier,monospace; font-size:13px; line-height:22px; letter-spacing:2px; color:${t.posterInk};">
            IMAGE<br /><span style="color:${t.label};">Paste a hosted image URL in the panel</span>
          </td>
        </tr></table>`;
    }
    const img = `<img src="${attrEsc(preview)}" width="${px}" alt="${attrEsc(b.alt || '')}" style="display:block; width:100%; max-width:${px}px; height:auto;${align === 'center' ? ' margin:0 auto;' : align === 'right' ? ' margin-left:auto;' : ''}" />`;
    const link = safeHref(b.link);
    const linked = link ? `<a href="${attrEsc(ctx.mapUrl ? ctx.mapUrl(link) : link)}" target="_blank">${img}</a>` : img;
    if (pct === 100) return '        ' + linked;
    return `        <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="${px}"${align !== 'left' ? ` align="${align}"` : ''} style="width:${pct}%; max-width:${px}px;"><tr><td>${linked}</td></tr></table>`;
  },

  details(b, t, ctx){
    const rows = (Array.isArray(b.rows) ? b.rows : []).filter(r => r && String(r.value || '').trim());
    if (!rows.length) return ctx.editor ? editorHint(t, 'Details — add rows in the panel') : '';
    const body = rows.map((r, i) => {
      const top = i === 0 ? 14 : 6;
      const bottom = i === rows.length - 1 ? 14 : 6;
      const url = safeHref(r.url);
      const value = url
        ? `<a href="${attrEsc(ctx.mapUrl ? ctx.mapUrl(url) : url)}" target="_blank" style="color:${t.link}; text-decoration:underline;">${textOrBreaks(r.value)}</a>`
        : textOrBreaks(r.value);
      return `          <tr>
            <td width="34%" valign="top" style="padding:${top}px 10px ${bottom}px ${b.boxed ? 18 : 0}px; font-family:${SANS}; font-size:11px; line-height:16px; letter-spacing:2px; text-transform:uppercase; color:${t.label};">${esc(r.label)}</td>
            <td width="66%" valign="top" style="padding:${top}px ${b.boxed ? 18 : 0}px ${bottom}px 0; font-family:${fontStack('', ctx.settings.bodyFont)}; font-size:16px; line-height:22px; mso-line-height-rule:exactly; color:${t.ink};">${value}</td>
          </tr>`;
    }).join('\n');
    const title = String(b.title || '').trim()
      ? `        <div style="font-family:${SANS}; font-size:10px; line-height:14px; letter-spacing:2.5px; text-transform:uppercase; color:${t.quoteAttr}; padding-bottom:10px;">${esc(b.title)}</div>\n`
      : '';
    return `${title}        <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%"${b.boxed ? ` bgcolor="${t.quoteBg}"` : ''} style="${b.boxed ? `background-color:${t.quoteBg}; ` : ''}border-top:1px solid ${t.border}; border-bottom:1px solid ${t.border};">
${body}
        </table>`;
  },

  list(b, t, ctx){
    const items = String(b.items || '').split('\n').map(s => s.trim()).filter(Boolean);
    if (!items.length) return ctx.editor ? editorHint(t, 'List — add items in the panel') : '';
    const size = num(b.size, 11, 24, 16);
    const numbered = b.variant === 'number';
    const rows = items.map((item, i) => `          <tr>
            <td valign="top" width="${numbered ? 26 : 18}" style="width:${numbered ? 26 : 18}px; padding:${i ? 7 : 0}px 0 0 0; font-family:${SANS}; font-size:${numbered ? size - 2 : size}px; line-height:${lineHeight(size, 1.4)}px; color:${t.accent};${numbered ? ' font-weight:bold;' : ''}">${numbered ? (i + 1) + '.' : '&bull;'}</td>
            <td valign="top" style="padding:${i ? 7 : 0}px 0 0 0; font-family:${fontStack(b.font, ctx.settings.bodyFont)}; font-size:${size}px; line-height:${lineHeight(size, 1.4)}px; mso-line-height-rule:exactly; color:${hex(b.color, t.body)};">${esc(item)}</td>
          </tr>`).join('\n');
    return `        <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%">
${rows}
        </table>`;
  },

  quote(b, t, ctx){
    const html = sanitizeRich(b.html);
    if (!ctx.editor && richIsEmpty(html)) return '';
    const body = richToEmail(html, { gap: 12, link: t.link, mapUrl: ctx.mapUrl });
    const attr = String(b.attr || '').trim();
    return `        <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" bgcolor="${t.quoteBg}" style="background-color:${t.quoteBg};"><tr>
          <td align="center" style="padding:22px 26px; font-family:${fontStack('', ctx.settings.bodyFont)}; font-style:italic; font-size:16px; line-height:26px; mso-line-height-rule:exactly; color:${t.quoteInk};">
            <div${editAttr(ctx, 'html', 'The quotation', true)}>${body}</div>${attr || ctx.editor ? `
            <span style="display:block; font-style:normal; font-family:${SANS}; font-size:11px; letter-spacing:2px; text-transform:uppercase; color:${t.quoteAttr}; padding-top:12px;"${editAttr(ctx, 'attr', 'Attribution')}>${esc(attr)}</span>` : ''}
          </td>
        </tr></table>`;
  },

  story(b, t, ctx){
    const html = sanitizeRich(b.html);
    const headline = String(b.headline || '').trim();
    if (!ctx.editor && !headline && richIsEmpty(html)) return '';
    const src = imageUrl(b.imageSrc) || ((ctx.editor || ctx.preview) && ctx.localImages && ctx.localImages[b.id + ':image']) || '';
    const link = safeHref(b.linkUrl);
    const linkLabel = String(b.linkLabel || '').trim();
    const linkHref = link ? attrEsc(ctx.mapUrl ? ctx.mapUrl(link) : link) : '';
    const rows = [];
    if (src){
      const img = `<img src="${attrEsc(src)}" width="512" alt="${attrEsc(headline)}" style="display:block; width:100%; max-width:512px; height:auto;" />`;
      rows.push(`          <tr><td style="padding-bottom:16px;">${linkHref ? `<a href="${linkHref}" target="_blank">${img}</a>` : img}</td></tr>`);
    }
    if (b.numbered !== false){
      rows.push(`          <tr><td style="font-family:${SANS}; font-size:10px; line-height:14px; letter-spacing:2px; text-transform:uppercase; color:${t.label}; padding-bottom:8px;">${String(ctx.storyIndex).padStart(2, '0')}</td></tr>`);
    }
    rows.push(`          <tr><td style="font-family:${fontStack('', ctx.settings.headingFont)}; font-size:21px; line-height:28px; mso-line-height-rule:exactly; color:${t.ink};"${editAttr(ctx, 'headline', 'Headline')}>${textOrBreaks(headline)}</td></tr>`);
    if (!richIsEmpty(html) || ctx.editor){
      rows.push(`          <tr><td style="padding-top:9px; font-family:${fontStack('', ctx.settings.bodyFont)}; font-size:15px; line-height:25px; mso-line-height-rule:exactly; color:${t.body};"><div${editAttr(ctx, 'html', 'What happened, or what is coming…', true)}>${richToEmail(html, { gap: 12, link: t.link, mapUrl: ctx.mapUrl })}</div></td></tr>`);
    }
    if (linkLabel && (link || ctx.editor)){
      rows.push(`          <tr><td style="padding-top:10px; font-family:${SANS}; font-size:12px; line-height:18px; letter-spacing:1.5px; text-transform:uppercase;"><a href="${linkHref || '#'}" target="_blank" style="color:${t.link}; text-decoration:none; font-weight:bold;"${editAttr(ctx, 'linkLabel', 'Link text')}>${esc(linkLabel)} &rarr;</a></td></tr>`);
    }
    return `        <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%">
${rows.join('\n')}
        </table>`;
  },

  documents(b, t, ctx){
    const docs = (Array.isArray(b.items) ? b.items : [])
      .filter(d => d && String(d.title || '').trim() && EB.documentUrl(d.url));
    if (!docs.length) return ctx.editor ? editorHint(t, 'PDF documents — add titles and links in the panel') : '';
    const rows = docs.map(d => `          <tr>
            <td width="42" valign="top" style="width:42px; padding:16px 0; border-top:1px solid ${t.border}; font-family:${SANS}; font-size:10px; line-height:22px; color:${t.muted};">PDF</td>
            <td valign="top" style="padding:16px 0; border-top:1px solid ${t.border}; font-family:${SANS}; font-size:14px; line-height:22px; mso-line-height-rule:exactly; word-break:break-word;"><a href="${attrEsc(EB.documentUrl(d.url))}" target="_blank" style="color:${t.link}; text-decoration:underline; font-weight:bold;">${esc(d.title)}</a></td>
          </tr>`).join('\n');
    const title = String(b.title || '').trim();
    return `${title ? `        <p style="margin:0 0 12px; font-family:${SANS}; font-size:11px; line-height:18px; letter-spacing:2px; text-transform:uppercase; color:${t.label};">${esc(title)}</p>\n` : ''}        <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%">
${rows}
        </table>`;
  },

  divider(b, t){
    const h = num(b.thickness, 1, 4, 1);
    const color = hex(b.color, b.variant === 'short' ? t.rule : t.border);
    const width = b.variant === 'short' ? 56 : null;
    return `        <table role="presentation" cellpadding="0" cellspacing="0" border="0" ${width ? `width="${width}" align="center"` : 'width="100%"'}><tr>
          <td bgcolor="${color}" height="${h}" style="background-color:${color}; font-size:0; line-height:0; height:${h}px;">&nbsp;</td>
        </tr></table>`;
  },

  spacer(b){
    const h = num(b.height, 4, 120, 24);
    return `        <div style="height:${h}px; line-height:${h}px; font-size:0;">&nbsp;</div>`;
  },

  // Two table cells side by side; on phones they stack (the shell's .stack
  // rule) unless the row says to keep them side by side. Widths are
  // percentages so the row also fits the narrower phone padding.
  columns(b, t, ctx){
    const cols = (Array.isArray(b.cols) ? b.cols : []).slice(0, 2);
    while (cols.length < 2) cols.push([]);
    const gap = num(b.gap, 0, 60, 24);
    const ratio = pick(b.ratio, ['1-1', '2-1', '1-2'], '1-1');
    const share = { '1-1': [1, 1], '2-1': [2, 1], '1-2': [1, 2] }[ratio];
    const inner = 512 - gap;
    const px = share.map(n => Math.round(inner * n / (share[0] + share[1])));
    const pct = px.map(w => +(w / 512 * 100).toFixed(2));
    const gapPct = +(100 - pct[0] - pct[1]).toFixed(2);
    const valign = pick(b.valign, ['top', 'middle'], 'top');
    const stack = b.stack !== false;
    const cells = cols.map((col, i) => {
      const cctx = Object.assign({}, ctx, { inColumn: true, width: px[i] });
      const rows = (col || []).filter(c => c && CHILD_TYPES.includes(c.type)).map(c => renderBlock(c, t, cctx)).join('');
      if (!rows && !ctx.editor) return '';
      return rows || `    <tr><td>${editorHint(t, 'Empty column — add a block in the panel')}</td></tr>\n`;
    });
    if (!ctx.editor && !cells[0] && !cells[1]) return '';
    const cell = (i) => `          <td${stack ? ' class="stack"' : ''} width="${pct[i]}%" valign="${valign}" style="width:${pct[i]}%; vertical-align:${valign};">
            <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%">
${cells[i] || '    <tr><td>&nbsp;</td></tr>\n'}            </table>
          </td>`;
    return `        <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%"><tr>
${cell(0)}
          <td${stack ? ' class="stack colgap"' : ''} width="${gapPct}%" style="width:${gapPct}%; font-size:0; line-height:0;">&nbsp;</td>
${cell(1)}
        </tr></table>`;
  }
};

// Space between stacked columns on phones; only added when a row has columns.
const COLUMNS_CSS = `<style type="text/css">
  @media only screen and (max-width:620px) {
    .colgap { height:18px !important; line-height:18px !important; }
  }
</style>
`;

function noteOnly(b, t){
  const note = String(b.note || '').trim();
  if (!note) return '';
  const align = pick(b.align, ['left', 'center', 'right'], 'center');
  return `        <div style="font-family:${SANS}; font-size:12px; line-height:18px; color:${t.muted}; text-align:${align};">${esc(note)}</div>`;
}

function editorHint(t, text){
  return `        <div style="padding:18px; border:1px dashed ${t.border}; font-family:${SANS}; font-size:12px; color:${t.muted}; text-align:center;">${esc(text)}</div>`;
}

function blockBg(b, t){
  if (b.bg === 'soft') return t.quoteBg;
  if (b.bg === 'accent') return t.accent;
  return hex(b.bg, '');
}

function renderBlock(b, t, ctx){
  const fn = RENDER[b.type];
  if (!fn) return '';
  const inner = fn(b, t, ctx);
  if (!inner) return '';
  const top = b.type === 'spacer' ? 0 : num(b.padTop, 0, 120, 0);
  const bottom = b.type === 'spacer' ? 0 : num(b.padBottom, 0, 120, 0);
  const child = !!ctx.inColumn;
  const bg = child ? '' : blockBg(b, t);
  const bleed = b.type === 'image' && b.bleed && !child;
  const x = bleed || child ? 0 : 44;
  const align = b.type === 'image' || b.type === 'button' || b.type === 'title'
    ? ` align="${pick(b.align, ['left', 'center', 'right'], 'center')}"` : '';
  const ruleBelow = b.type === 'story' && b.rule !== false ? ` border-bottom:1px solid ${t.border};` : '';
  return `    <tr>
      <td${bleed || child ? '' : ' class="px"'}${align}${bg ? ` bgcolor="${bg}"` : ''} style="padding:${top}px ${x}px ${bottom}px ${x}px;${bg ? ` background-color:${bg};` : ''}${ruleBelow}"${ctx.editor ? ` data-bid="${attrEsc(b.id)}" data-type="${b.type}"${child ? ' data-parent="1"' : ''}` : ''}>
${inner}
      </td>
    </tr>
`;
}

// Editor-only affordances: outlines and placeholders. Never in the export.
const EDITOR_CSS = `<style type="text/css" id="studio-editor-css">
  [data-bid] { position:relative; cursor:pointer; outline:1px solid transparent; outline-offset:-1px; transition:outline-color .12s; }
  [data-bid]:hover { outline:1px dashed rgba(173,83,51,.55); }
  [data-bid].is-selected { outline:2px solid #ad5333; outline-offset:-2px; }
  [data-bid].is-drop-before { box-shadow:inset 0 3px 0 #ad5333; }
  [data-bid].is-drop-after { box-shadow:inset 0 -3px 0 #ad5333; }
  [data-edit] { cursor:text; border-radius:2px; }
  [data-edit]:hover { background:rgba(173,83,51,.06); }
  [data-edit][contenteditable] { outline:none; background:rgba(173,83,51,.08); }
  [data-edit]:empty::before { content:attr(data-ph); opacity:.45; font-style:italic; }
  [data-bid]:not(.is-selected) [data-optional]:empty:not([contenteditable]) { display:none; }
  [data-rich] p:empty::before { content:'\\00a0'; }
  a { cursor:text; }
</style>
`;

function buildCustom(theme, doc, opts){
  const o = opts || {};
  const t = theme;
  const settings = Object.assign(defaultSettings(), (doc && doc.settings) || {});
  const blocks = (doc && Array.isArray(doc.blocks)) ? doc.blocks : [];
  const ctx = {
    editor: !!o.editor,
    preview: !!o.preview,
    localImages: o.localImages || {},
    mapUrl: o.mapUrl || null,
    settings,
    storyIndex: 0
  };
  let body = '';
  blocks.forEach(b => {
    if (b && b.type === 'story') ctx.storyIndex += 1;
    body += renderBlock(b, t, ctx);
  });
  if (ctx.editor && !blocks.length){
    body += `    <tr><td class="px" style="padding:48px 44px;">${editorHint(t, 'This email is empty — add a block from the panel')}</td></tr>\n`;
  }
  // Breathing room above the footer rule, as the sign-off had in the templates.
  body += `    <tr><td style="font-size:0; line-height:0; height:36px;" height="36">&nbsp;</td></tr>\n\n`;

  let html = EB.shellHead(t, { logoUrl: settings.logoUrl, preheader: settings.preheader }) + body + EB.shellFooter(t);
  if (blocks.some(b => b && b.type === 'columns')) html = html.replace('</head>', COLUMNS_CSS + '</head>');
  if (ctx.editor) html = html.replace('</head>', EDITOR_CSS + '</head>');
  return html;
}

// ---------------------------------------------------------------------------
// Problems: what will be left out of the export, said plainly
// ---------------------------------------------------------------------------

function problems(doc, opts){
  const local = (opts && opts.localImages) || {};
  const out = [];
  let imageNo = 0;
  allBlocks(doc && doc.blocks).forEach(b => {
    const story = '“' + (summary(b) || 'Story') + '”';
    if (b.type === 'image') imageNo += 1;
    if (b.type === 'image' && !imageUrl(b.src)){
      out.push({ id: b.id, message: local[b.id]
        ? 'Image ' + imageNo + ' is a local preview only — paste its hosted URL or it will be left out.'
        : 'Image ' + imageNo + ' has no hosted URL and will be left out.' });
    }
    if (b.type === 'image' && String(b.link || '').trim() && !safeHref(b.link)){
      out.push({ id: b.id, message: 'Image ' + imageNo + '’s link is not a full https:// address.' });
    }
    if (b.type === 'button'){
      if (!String(b.label || '').trim()) out.push({ id: b.id, message: 'A button has no text and will be left out.' });
      else if (!safeHref(b.url)) out.push({ id: b.id, message: '“' + String(b.label).trim() + '” has no valid link and will be left out.' });
    }
    if (b.type === 'documents'){
      const pending = (b.items || []).filter(d => d && (String(d.title || '').trim() || String(d.url || '').trim()) && !(String(d.title || '').trim() && EB.documentUrl(d.url)));
      if (pending.length) out.push({ id: b.id, message: pending.length + (pending.length === 1 ? ' PDF needs' : ' PDFs need') + ' a title and a full link, or it is left out.' });
    }
    if (b.type === 'story'){
      if (String(b.linkLabel || '').trim() && !safeHref(b.linkUrl)) out.push({ id: b.id, message: story + ': its “' + String(b.linkLabel).trim() + '” link has no address, so the link is left out.' });
      if (String(b.imageSrc || '').trim() && !imageUrl(b.imageSrc)) out.push({ id: b.id, message: story + ': its image needs a hosted https:// URL.' });
      else if (!String(b.imageSrc || '').trim() && local[b.id + ':image']) out.push({ id: b.id, message: story + ': its image is a local preview only and will be left out.' });
    }
    if (b.type === 'details'){
      const bad = (b.rows || []).filter(r => r && String(r.url || '').trim() && !safeHref(r.url));
      if (bad.length) out.push({ id: b.id, message: 'A details link is not a full https:// address.' });
    }
  });
  return out;
}

// ---------------------------------------------------------------------------
// Starting points
// ---------------------------------------------------------------------------

// The current form draft, as blocks, in the order its layout shows them.
function fromContent(content, opts){
  const c = content || {};
  const o = opts || {};
  const layout = c.layout || 'event';
  const has = k => String(c[k] || '').trim() !== '';

  const poster = () => (has('posterUrl') || o.hasLocalPoster)
    ? createBlock('image', { src: c.posterUrl || '', alt: (c.title ? c.title + ' poster' : ''), link: c.ctaUrl || '', bleed: true, padTop: 0, padBottom: 0 })
    : null;

  const title = (padTop, extra) => (has('title') || has('eyebrow'))
    ? createBlock('title', Object.assign({ eyebrow: c.eyebrow || '', text: c.title || '', padTop }, extra || {}))
    : null;

  const details = (padTop, boxed) => {
    const rows = [
      { label: 'Date', value: c.date || '', url: '' },
      { label: 'Time', value: c.time || '', url: '' },
      { label: 'Venue', value: c.venue || '', url: '' }
    ];
    if (has('streamUrl') && has('streamLabel')) rows.push({ label: 'Live stream', value: c.streamLabel, url: c.streamUrl });
    const kept = rows.filter(r => r.value.trim());
    return kept.length ? createBlock('details', { rows: kept, boxed, padTop }) : null;
  };

  const body = padTop => {
    const out = [];
    let paras = [];
    let items = [];
    let first = true;
    const pad = fallback => { const p = first ? padTop : fallback; first = false; return p; };
    const flushParas = () => {
      if (!paras.length) return;
      out.push(createBlock('text', { html: paras.map(p => '<p>' + esc(p) + '</p>').join(''), padTop: pad(16) }));
      paras = [];
    };
    const flushItems = () => {
      if (!items.length) return;
      out.push(createBlock('list', { items: items.join('\n'), padTop: pad(10) }));
      items = [];
    };
    let inProgramme = false;
    [c.greeting, c.para1, c.para2].forEach(part => {
      EB.splitBodyParagraphs(part).forEach(line => {
        if (EB.isProgrammeHeading(line)){
          flushParas(); flushItems();
          out.push(createBlock('heading', { text: line, variant: 'label', padTop: pad(22) }));
          inProgramme = true;
          return;
        }
        if (inProgramme && !EB.isBodyClosing(line) && line.length <= 120){ items.push(line); return; }
        flushItems();
        inProgramme = false;
        paras.push(line);
      });
      inProgramme = false;
      flushItems();
    });
    flushParas();
    return out;
  };

  const quote = () => has('quote') ? createBlock('quote', { html: plainToRich(c.quote), attr: c.quoteAttr || '' }) : null;

  const cta = () => {
    if (has('ctaUrl') && has('ctaLabel')) return createBlock('button', { label: c.ctaLabel, url: c.ctaUrl, note: c.ctaNote || '', padTop: 30 });
    if (has('ctaNote')) return createBlock('text', { html: plainToRich(c.ctaNote), size: 12, align: 'center', color: '', font: 'arial', padTop: 24 });
    return null;
  };

  const docs = () => {
    const items = (c.documents || []).filter(d => d && String(d.title || '').trim() && EB.documentUrl(d.url))
      .map(d => ({ title: d.title, url: d.url }));
    return items.length ? createBlock('documents', { items, padTop: 30 }) : null;
  };

  const signoff = () => {
    if (!has('signoff')) return null;
    const lines = EB.splitBodyParagraphs(c.signoff).map(esc).join('<br>');
    return createBlock('text', { role: 'closing', html: '<p>' + esc(c.signoffLead || 'With love,') + '<br>' + lines + '</p>', padTop: 30 });
  };

  let order;
  if (layout === 'event-editorial') order = [title(38), details(26, true), poster(), ...body(30), quote(), cta(), docs(), signoff()];
  else if (layout === 'event-bulletin') order = [title(30, { align: 'left', size: 34, rule: false, bg: 'soft', padBottom: 28 }), details(0, false), ...body(28), poster(), quote(), cta(), docs(), signoff()];
  else if (layout === 'notice') order = [title(38), details(26, true), ...body(30), cta(), docs(), signoff()];
  else order = [poster(), title(34), ...body(24), quote(), details(30, false), cta(), docs(), signoff()];

  // The image that follows a title-first layout sits inside the card margins.
  const blocks = order.filter(Boolean);
  blocks.forEach((b, i) => {
    if (b.type === 'image' && i > 0){ b.bleed = false; b.padTop = 30; }
  });

  return {
    v: 1,
    kind: 'event',
    settings: Object.assign(defaultSettings(), { preheader: c.preheader || '', logoUrl: c.logoUrl || '' }),
    blocks
  };
}

// A newsletter to start from: the sample from email-builder.js, as blocks.
function newsletterDoc(){
  const n = EB.DEFAULT_NEWSLETTER;
  const blocks = [
    createBlock('title', { eyebrow: n.eyebrow, text: n.title, padTop: 36 }),
    createBlock('text', { html: '<p>' + esc(n.greeting) + '</p><p>' + esc(n.intro) + '</p>', padTop: 24 })
  ];
  n.stories.forEach((s, i, arr) => blocks.push(createBlock('story', {
    headline: s.headline, html: plainToRich(s.text), linkLabel: s.linkLabel, linkUrl: s.linkUrl, imageSrc: s.imageUrl || '',
    padTop: i === 0 ? 30 : 26, padBottom: 26, rule: i !== arr.length - 1
  })));
  blocks.push(createBlock('details', {
    title: n.datesTitle, boxed: true, padTop: 30,
    rows: n.dates.map(d => ({ label: d.when, value: d.what, url: '' }))
  }));
  blocks.push(createBlock('button', { label: n.ctaLabel, url: n.ctaUrl, note: n.ctaNote, padTop: 30 }));
  blocks.push(createBlock('text', { role: 'closing', html: '<p>With love,<br>' + esc(n.signoff) + '</p>', padTop: 30 }));
  return {
    v: 1,
    kind: 'newsletter',
    settings: Object.assign(defaultSettings(), { preheader: n.preheader }),
    blocks
  };
}

// Duplicates keep every setting but get a fresh id.
function cloneBlock(b){
  const copy = Object.assign(JSON.parse(JSON.stringify(b)), { id: newId() });
  if (copy.type === 'columns' && Array.isArray(copy.cols)){
    copy.cols = copy.cols.map(col => (col || []).map(c => Object.assign(c, { id: newId() })));
  }
  return copy;
}

// Repairs a document loaded from storage: unknown blocks go, missing props are
// filled from the defaults, so an older save never breaks the renderer.
function normaliseDoc(raw){
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.blocks)) return null;
  const fix = (b, allowed) => {
    if (!b || !DEFAULTS[b.type] || (allowed && !allowed.includes(b.type))) return null;
    const out = Object.assign({ bg:'' }, DEFAULTS[b.type](), b, { id: typeof b.id === 'string' && b.id ? b.id : newId() });
    if (out.type === 'text' && !ROLE_NAMES[out.role]) out.role = '';
    if (out.type === 'columns'){
      const cols = Array.isArray(b.cols) ? b.cols : [];
      out.cols = [0, 1].map(i => (Array.isArray(cols[i]) ? cols[i] : []).map(c => fix(c, CHILD_TYPES)).filter(Boolean).map(c => Object.assign(c, { bg:'' })));
    }
    return out;
  };
  const blocks = raw.blocks.map(b => fix(b)).filter(Boolean);
  return {
    v: 1,
    kind: raw.kind === 'newsletter' ? 'newsletter' : 'event',
    settings: Object.assign(defaultSettings(), raw.settings || {}),
    blocks
  };
}

// One line per block for the panel's block list.
function summary(b){
  const clip = s => { const x = String(s || '').replace(/\s+/g, ' ').trim(); return x.length > 46 ? x.slice(0, 45) + '…' : x; };
  switch (b.type){
    case 'title': return clip(b.text || b.eyebrow) || 'Untitled';
    case 'heading': return clip(b.text) || 'Empty heading';
    case 'text': return clip(richToPlain(b.html)) || (b.role ? 'Empty — click to write' : 'Empty text');
    case 'button': return clip(b.label) || 'Button';
    case 'image': return b.src ? clip(String(b.src).split('/').pop()) : 'No image yet';
    case 'details': return clip((b.title ? b.title + ': ' : '') + (b.rows || []).map(r => r.value).filter(Boolean).join(' · ')) || 'No details yet';
    case 'list': return clip(String(b.items || '').split('\n').filter(Boolean).join(' · ')) || 'No items yet';
    case 'quote': return clip(richToPlain(b.html)) || 'Empty quotation';
    case 'story': return clip(b.headline) || 'Untitled story';
    case 'documents': { const n = (b.items || []).filter(d => d && d.title).length; return n ? n + (n === 1 ? ' document' : ' documents') : 'No documents yet'; }
    case 'divider': return b.variant === 'short' ? 'Short rule' : 'Full-width line';
    case 'spacer': return num(b.height, 4, 120, 24) + ' px';
    case 'columns': return (b.cols || []).map(col => (col || []).map(c => blockName(c)).join(', ') || 'empty').join('  |  ');
    default: return '';
  }
}

const api = {
  FONTS, BLOCK_TYPES, CHILD_TYPES, ADD_MENU, blockName, createBlock, childBlock, columnsPreset, allBlocks, cloneBlock, defaultSettings, buildCustom, problems,
  fromContent, newsletterDoc, normaliseDoc, summary,
  sanitizeRich, richToPlain, plainToRich, richIsEmpty, safeHref, imageUrl
};
if (typeof module !== 'undefined' && module.exports) module.exports = api;
root.CustomBuilder = api;

})(typeof window !== 'undefined' ? window : globalThis);
