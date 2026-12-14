(function(root){
'use strict';
// Post-processor for the HTML that EmailBuilder.buildEmail returns.
//
// buildEvent renders every block unconditionally, so an empty field leaves a
// visible hole: a quote box containing nothing but a pair of quotation marks, a
// "Venue" row with no venue, a button linking nowhere. Because captions
// legitimately omit fields — and nothing is ever invented to fill them — those
// blocks have to come out after the fact.
//
// This works on the generated string by walking <tr> boundaries at a known
// indent, so email-builder.js stays untouched and every Outlook/Gmail
// workaround inside it survives intact.

const GMAIL_CLIP_BYTES = 102400;

// Cuts the row containing `needle`, where rows open with `\n` + indent + '<tr>'
// and close with `\n` + indent + '</tr>'. Exact-indent matching is what keeps
// nested rows from being mistaken for the enclosing one.
function cutRow(html, needle, indent){
  const at = html.indexOf(needle);
  if (at < 0) return html;
  const open = '\n' + indent + '<tr>';
  const close = '\n' + indent + '</tr>';
  const start = html.lastIndexOf(open, at);
  const end = html.indexOf(close, at);
  if (start < 0 || end < 0) return html;
  return html.slice(0, start) + html.slice(end + close.length);
}

function has(html, needle){ return html.indexOf(needle) >= 0; }

// Re-space the details table after rows have been removed, so the surviving
// first and last rows keep the 14px breathing room the design asks for.
function respaceDetails(html){
  const anchor = html.indexOf('mc:edit="details"');
  if (anchor < 0) return html;
  const tableStart = html.lastIndexOf('<table', anchor);
  const tableEnd = html.indexOf('</table>', anchor);
  if (tableStart < 0 || tableEnd < 0) return html;

  const before = html.slice(0, tableStart);
  let table = html.slice(tableStart, tableEnd);
  const after = html.slice(tableEnd);

  const rows = table.split('\n          <tr>');
  const head = rows.shift();
  if (!rows.length) return html;

  const fixed = rows.map((row, i) => {
    const top = i === 0 ? 14 : 6;
    const bottom = i === rows.length - 1 ? 14 : 6;
    let n = 0;
    return row.replace(/padding:[^;]*;/g, m => {
      n += 1;
      if (n === 1) return 'padding:' + top + 'px 10px ' + bottom + 'px 0;';
      if (n === 2) return 'padding:' + top + 'px 0 ' + bottom + 'px 0;';
      return m;
    });
  });

  return before + head + '\n          <tr>' + fixed.join('\n          <tr>') + after;
}

// Drops the CTA button but keeps the fine print underneath it.
function cutButtonKeepNote(html){
  const at = html.indexOf('class="btn"');
  if (at < 0) return html;
  const start = html.lastIndexOf('\n        <table', at);
  const closeAt = html.indexOf('\n        </tr></table>', at);
  if (start < 0 || closeAt < 0) return html;
  const out = html.slice(0, start) + html.slice(closeAt + '\n        </tr></table>'.length);
  return out.replace('padding-top:12px;', 'padding-top:0;');
}

// The eyebrow and title are written as complete one-line rows, so cutRow — which
// walks newline-delimited <tr> boundaries — cannot see them. When empty they
// collapse to a recognisable `…mc:edit="title"></td></tr>`, which is safe to
// match exactly: a row with any content left in it cannot produce this shape.
function cutEmptyInlineRows(html){
  return html.replace(/\n[ \t]*<tr><td[^>]*mc:edit="(?:eyebrow|title)"[^>]*><\/td><\/tr>/g, '');
}

function pruneEmptyBlocks(html, content){
  const c = content || {};
  let out = html;

  // A blank eyebrow or title otherwise leaves a silent band of empty space
  // above the body — bypass mode makes both of them genuinely optional.
  if (!c.eyebrow || !c.title) out = cutEmptyInlineRows(out);

  // Quote box — an attribution with no quotation is meaningless, so both go.
  if (!c.quote) out = cutRow(out, 'mc:edit="quote"', '    ');

  // Detail rows. Each is an inner row of the details table.
  const detailsPresent = [c.date, c.time, c.venue, (c.streamUrl && c.streamLabel)];
  if (!c.date) out = cutRow(out, '>Date</td>', '          ');
  if (!c.time) out = cutRow(out, '>Time</td>', '          ');
  if (!c.venue) out = cutRow(out, '>Venue</td>', '          ');
  if (!c.streamUrl || !c.streamLabel) out = cutRow(out, '>Live stream</td>', '          ');

  if (detailsPresent.every(v => !v)){
    out = cutRow(out, 'mc:edit="details"', '    ');
  } else if (detailsPresent.some(v => !v)){
    // Only worth re-spacing when a row actually went; otherwise leave the
    // builder's own markup byte-for-byte intact.
    out = respaceDetails(out);
  }

  // Body paragraphs. buildEvent emits three <p>s: greeting, para1, para2.
  if (!c.greeting) out = out.replace(/\s*<p style="margin:0 0 16px 0;"><\/p>/, '');
  if (!c.para1) out = out.replace(/\s*<p style="margin:0 0 16px 0;"><\/p>/, '');
  if (!c.para2) out = out.replace(/\s*<p style="margin:0;"><\/p>/, '');
  if (!c.greeting && !c.para1 && !c.para2) out = cutRow(out, 'mc:edit="body"', '    ');
  // A surviving final paragraph should not carry a bottom margin.
  if (c.para1 && !c.para2) out = out.replace('<p style="margin:0 0 16px 0;">' + esc(c.para1) + '</p>',
                                             '<p style="margin:0;">' + esc(c.para1) + '</p>');

  // Call to action.
  if (!c.ctaUrl || !c.ctaLabel){
    if (c.ctaNote) out = cutButtonKeepNote(out);
    else out = cutRow(out, 'mc:edit="cta"', '    ');
  } else if (!c.ctaNote){
    out = out.replace(/\s*<div style="font-family:[^"]*font-size:12px[^"]*"><\/div>/, '');
  }

  // Signoff. The template hardcodes "With love," above it, which reads as
  // broken with nothing following, so the row goes rather than dangles.
  if (!c.signoff) out = cutRow(out, 'mc:edit="signoff"', '    ');

  return out;
}

function esc(s){
  return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function byteSize(html){
  if (typeof Blob !== 'undefined') return new Blob([html]).size;
  return Buffer.byteLength(html, 'utf8');
}

// Gmail hides anything past ~102 KB behind "View entire message".
function sizeCheck(html){
  const bytes = byteSize(html);
  return {
    bytes: bytes,
    kb: Math.round(bytes / 1024 * 10) / 10,
    limit: GMAIL_CLIP_BYTES,
    ok: bytes < GMAIL_CLIP_BYTES,
    hasDataUri: /src="data:/i.test(html)
  };
}

const api = { pruneEmptyBlocks, sizeCheck, byteSize, GMAIL_CLIP_BYTES };
if (typeof module !== 'undefined' && module.exports) module.exports = api;
else root.EmailPrune = api;

})(typeof window !== 'undefined' ? window : globalThis);
