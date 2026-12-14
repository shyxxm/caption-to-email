'use strict';
// Vercel function: POST /api/mailchimp. All the logic, and every safety
// check, lives in src/mailchimp.js so the local server and tests share it.

const { handle } = require('../src/mailchimp.js');

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST'){
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'POST only.' });
  }
  let input = req.body;
  if (typeof input === 'string'){ try { input = JSON.parse(input); } catch (e) { input = null; } }
  const out = await handle(input || {}, process.env);
  return res.status(out.status).json(out.body);
};
