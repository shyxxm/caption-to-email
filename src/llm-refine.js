'use strict';
// Optional Stage 2. Dormant until ANTHROPIC_API_KEY is set.
//
// The deterministic parser already fills every field it can from the caption's
// own words, so this stage has exactly one job: when a caption is thin or is
// unbroken prose, reshape the text it already contains into an opening
// paragraph and a programme paragraph. It is not allowed to add a fact, and it
// never touches the quote — a quotation attributed to a living teacher comes
// out of the caption or not at all.
//
// Every returned string is checked against the caption before being accepted.

const CaptionParser = require('../public/caption-parser.js');

const ENDPOINT = 'https://api.anthropic.com/v1/messages';
const DEFAULT_MODEL = 'claude-sonnet-5';

function isConfigured(){ return !!process.env.ANTHROPIC_API_KEY; }

function configNote(){
  return isConfigured()
    ? 'ready'
    : 'set ANTHROPIC_API_KEY in caption-to-email/.env to enable reshaping (the parser works without it)';
}

const SYSTEM = `You reshape text that a volunteer has already written, for the Amriteswari Society Singapore's event emails.

You are given a caption and the paragraphs a deterministic parser pulled out of it. Your only task is to arrange the caption's existing wording into two paragraphs:

para1 — why this occasion matters. 2-3 sentences.
para2 — what will happen, naming the rituals the caption actually names.

Hard rules:
- Use only information present in the caption. Never add a date, time, venue, name, ritual, price or claim that is not there.
- Prefer the caption's own words and phrases. Reordering, trimming and joining are allowed. Inventing imagery is not.
- If the caption gives you nothing for a paragraph, return an empty string for it. An empty field is correct; a fabricated one is not.
- Never produce a quotation, and never attribute anything to Amma.

Voice: warm, unhurried, devotional but plain. British spelling. No exclamation marks. No marketing language — nothing like "don't miss out", "amazing", "act now".

Diacritics matter: Kārtikā Pūjā, Aṣṭōttaram, Śrī Lalitā Triśatī, Ārati, prasād, Pūrṇimā, Guru Stotram, Navarātri, satsang, archana, bhajan, seva, darśan, Amrita Kuteeram.`;

const TOOL = {
  name: 'return_paragraphs',
  description: 'Return the reshaped body paragraphs.',
  input_schema: {
    type: 'object',
    properties: {
      para1: { type: 'string', description: 'Opening paragraph, or "" if the caption supports none.' },
      para2: { type: 'string', description: 'Programme paragraph, or "" if the caption supports none.' },
      notes: { type: 'array', items: { type: 'string' },
               description: 'Anything the volunteer should check. Empty array if nothing.' }
    },
    required: ['para1', 'para2', 'notes']
  }
};

// Guards against a model quietly introducing a fact: every content word in the
// output has to appear in the caption.
function unsupportedWords(text, caption){
  const bag = new Set(caption.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').match(/[a-z]{4,}/g) || []);
  const STOP = new Set(['this','that','with','from','will','have','been','they','their','there','which',
    'when','were','your','ours','also','into','more','than','then','them','some','such','only','over',
    'come','together','join','offer','through','after','before','about','being','those','these','other',
    'because','while','where','would','could','should','shall','again','here','many','much','most','both']);
  const out = [];
  for (const w of (text.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').match(/[a-z]{4,}/g) || [])){
    if (!bag.has(w) && !STOP.has(w) && !out.includes(w)) out.push(w);
  }
  return out;
}

async function refine(payload){
  const caption = String(payload && payload.caption || '');
  const current = (payload && payload.fields) || {};
  if (!caption.trim()) throw new Error('no caption supplied');

  const model = process.env.LLM_MODEL || DEFAULT_MODEL;

  const res = await fetch(ENDPOINT, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-api-key': process.env.ANTHROPIC_API_KEY,
      'anthropic-version': '2023-06-01'
    },
    body: JSON.stringify({
      model,
      max_tokens: 1024,
      temperature: 0,
      system: SYSTEM,
      tools: [TOOL],
      tool_choice: { type: 'tool', name: TOOL.name },
      messages: [{
        role: 'user',
        content: 'CAPTION:\n' + caption +
                 '\n\nWhat the parser already extracted:\n' +
                 JSON.stringify({ title: current.title, para1: current.para1, para2: current.para2 }, null, 2) +
                 '\n\nReshape para1 and para2 using only this caption.'
      }]
    })
  });

  if (!res.ok) throw new Error('Anthropic API ' + res.status + ': ' + (await res.text()).slice(0, 400));

  const body = await res.json();
  const block = (body.content || []).find(b => b.type === 'tool_use');
  if (!block) throw new Error('model returned no structured output');

  const para1 = CaptionParser.applyGlossary(String(block.input.para1 || '').trim());
  const para2 = CaptionParser.applyGlossary(String(block.input.para2 || '').trim());
  const notes = Array.isArray(block.input.notes) ? block.input.notes : [];

  // Reject rather than ship anything the caption does not support.
  const flagged = [];
  for (const [name, text] of [['para1', para1], ['para2', para2]]){
    const extra = unsupportedWords(text, caption);
    if (extra.length) flagged.push(name + ' introduced words not in the caption: ' + extra.join(', '));
  }

  return {
    model,
    fields: { para1, para2 },
    notes,
    flagged,
    provenance: { para1: 'llm-reshaped', para2: 'llm-reshaped' }
  };
}

module.exports = { refine, isConfigured, configNote, unsupportedWords, SYSTEM };
