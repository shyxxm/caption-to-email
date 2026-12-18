# Caption → Mailchimp email

Paste the Instagram or WhatsApp caption for an event. Get a Mailchimp-ready email back.

**Live studio:** [ammasg-emailstudio.vercel.app](https://ammasg-emailstudio.vercel.app/) · **Project overview and live demo:** [ammasg-emailstudio.vercel.app/about](https://ammasg-emailstudio.vercel.app/about)
· **User guide:** [How to use](https://ammasg-emailstudio.vercel.app/help.html)

The production site is deployed to the `caption-to-email` project in the `shyam-dev`
Vercel account. It is publicly accessible without a Vercel login. This folder is
linked locally; changes require a new deployment until a Git repository is connected.

Two ways to get there: **Simple**, where your caption becomes the email word for word
and every detail is optional, and **Smart**, where the parser reads the caption and
fills in the date, time, venue and body copy it recognises.

**Using the studio?** Open [How to use](public/help.html), also available from the
app’s top bar. On a running site, the guide is at `/help.html` and opens in a new
tab so your draft stays open. It covers the full caption-to-Mailchimp workflow.

This README covers local setup, deployment and maintenance. The app is self-contained;
the original design handoff is not needed to run or deploy it.

## Running it

Use Node.js 18 or newer. From this project directory:

```sh
npm start
```

Then open <http://localhost:4321>. There is nothing to install — no dependencies,
no build step, no API key.

```
npm test          # 178 tests, the handoff captions plus real regression captions
```

## Deploying to Vercel

The studio is a static site: parsing, preview and HTML export all run in the browser.
The included `vercel.json` serves `public/`, with no build step. The one server
piece is `api/mailchimp.js`, the optional "Create draft" function (see below).
`.vercelignore` limits CLI uploads to `public/`, `api/`, `src/`, `package.json` and
the Vercel configuration. The local `server.js` and the optional reshaping API are
not part of this deployment. Without environment variables everything works except
Create draft, which then says the Mailchimp connection is private.

### From a Git repository

1. Put this project in a GitHub, GitLab or Bitbucket repository. The included
   `.gitignore` excludes local environment files and Vercel account metadata.
2. In Vercel, choose **Add New → Project** and import the repository.
3. Set **Root Directory** to the folder containing `vercel.json`. If this project
   is the repository root, leave the root setting as-is.
4. Confirm these settings (the configuration file supplies them):

   | Setting | Value |
   |---|---|
   | Framework Preset | Other |
   | Build Command | Empty — override any automatic build command |
   | Output Directory | `public` |
   | Environment Variables | Optional: the three Create draft settings below |

5. Deploy and open the resulting HTTPS URL. Subsequent pushes to the connected
   production branch deploy updates automatically.

### From this folder, without a Git repository

With Node.js and a Vercel account, run:

```sh
npx vercel login
npx vercel --prod
```

Follow the prompts to select your account and create or link a project. Use this
folder as the project directory and keep the static settings above. This creates
a production deployment; later local changes need another deployment.

See Vercel’s [build configuration](https://vercel.com/docs/builds/configure-a-build)
and [CLI deployment guide](https://vercel.com/docs/cli/deploying-from-cli).

### Before sharing the link

- Open the production URL in a private browser window. If Vercel shows a sign-in
  screen, check the project’s Deployment Protection settings and give your friend
  access or use a production URL they can open.
- Load an example, read the caption and check desktop and mobile previews.
- Open **How to use** and verify the studio draft stays open in its original tab.
- Copy or download an email and check it in Mailchimp.

Share the main site URL for the studio, or append `/help.html` for the guide.
Each visitor starts with a separate workspace. There is no shared draft or saved
session: refreshing or closing a tab loses that draft. Download saves the generated
HTML, not a project file that can be re-imported into the studio.

## How it works

One screen. The caption and its fields sit on the left, the live email on the right.
There is no welcome page, no step counter and no tabs — everything is on the one
surface, and the preview updates as you type.

Layout thumbnails and palette swatches sit above the preview, alongside desktop and
mobile controls. **Copy for Mailchimp** and **Download** stay in the top bar, with the
running export size beside them. On a narrow screen the editor stacks above the
preview. The UI has no external font, icon or framework dependency.

### Two modes

The mode switch at the top of the editor decides how much the tool is allowed to do.

**Simple** — the bypass. Your caption becomes the body of the email exactly as
written, line for line. Nothing is extracted, nothing is reworded, nothing is moved.

The one thing it does remove is messaging-app emphasis: captions written in WhatsApp
arrive carrying `*bold*`, `_italic_`, `~strike~` and `` `mono` `` as literal characters,
along with the markdown doubles `**` and `__`. The marks come off and the words they
wrapped are kept. A marker has to sit against a non-space character — WhatsApp's own
rule — so `2 * 3 * 4` stays arithmetic and a `* item` bullet list still becomes real
bullets. Links are set aside before the pass, because `_` and `~` are ordinary
characters inside a URL.
Underneath it sit the optional details — event name, date, time, venue, registration
link — and every one of them is genuinely optional: anything left blank is simply
not rendered, rather than left as an empty band in the email. Typing anywhere updates
the preview immediately; there is no button to press.

Use this when the caption is an unusual shape, when the parser gets it wrong, or when
it is simply faster to paste and type four fields than to correct someone's guesses.

**Smart** — the parser. Paste, then choose **Read the caption**. It fills what it
recognises and shows a short list of things worth checking, each linking to the field
in question. **Compare with the caption** shows the original beside the finished email
and flags any part of the caption that had nowhere to go. Changing the email purpose
keeps your own edits; reading the caption again asks first, and keeps your images,
PDFs and chosen design.

`Cmd/Ctrl + Enter` in the caption box reads the caption in Smart mode.

### Nothing stale reaches the email

A value that came from a caption you have since replaced is not allowed to sit quietly
in a field looking authoritative. This mattered in practice: a date read from one
caption stayed on screen after a different caption was pasted, and went into the
email — a date the new caption never contained.

In **Smart** mode, the moment the caption in the box stops matching the one that was
read, everything the parser filled is cleared and an alert offers to read it again.
Anything you typed yourself is yours and survives untouched.

In **Simple** mode, typed details survive while you edit the caption you already had,
and clear when you replace it outright. The two cases are told apart by how much of
the old text survives at the head and the tail — fixing a typo keeps nearly all of it,
pasting something new keeps almost none — so it measures how much changed and never
what the words mean.

### In Smart mode, the parse is deterministic

There is no model call in the normal path. Every value is one of:

| Source | Meaning |
|---|---|
| `from caption` | lifted out of the caption unchanged |
| `normalised` | the caption's value in house format — `7pm` → `7.00 p.m. (SGT)` |
| `known venue` | matched against the venues table and expanded to the canonical address |
| `assembled` | built only from facts found in the caption (the preheader, subject lines) |
| `not in caption` | **left empty** |

Nothing is invented. If the caption gives no venue, `venue` is empty and flagged —
never a plausible-looking address. Body copy is the caption's own wording, split
into an opening paragraph and a programme paragraph.

**Quotations are extracted, never generated.** A quotation comes from inside the
caption (`As Amma reminds us, "…"`) or the field stays empty. Attribution is only
filled when the caption says who is being quoted. There is no code path anywhere in
this tool that can produce a quotation that was not in the caption you pasted.

### What it handles

Verified against the handoff captions and real regression captions (`test/fixtures.js`):

- Emoji-marked detail lines (📅 🕖 📍 💻 🔗) and unmarked ones (`29 July, 7pm, MA Centre`)
- Prose captions with no structure at all — `this Sunday the 16th at 6pm` resolves
  against today's date, cross-checked against the ordinal
- WhatsApp `*bold*`, ALL-CAPS titles, `LAST CALL!` prefixes, curly apostrophes
- Registration links told apart from livestream links, social links ignored
- Singapore phone numbers → the fine print, never the button
- Hashtag blocks, `@mentions` and "link in bio" stripped
- Diacritics normalised after extraction: `Karthika Puja` → `Kārtikā Pūjā`,
  `prasad` → `prasād`, `Ashtottaram` → `Aṣṭōttaram`
- Timed programmes kept in order, including meals, cultural performances and welfare
  activities; an explicit event time such as `7am onwards` takes precedence over
  individual programme times
- Quote credits such as `~ Amma` on the following line, and postal codes in marked
  venue lines

### Poster and crest

The studio’s **Poster & logo** section contains the event poster and Society logo fields.

- **Poster hosted URL** — upload the poster inside Mailchimp (Content → Content
  Studio), paste the URL it gives you. This is what goes into the copied HTML.
- **Preview a local file** (poster only) — pick a file off your Mac to judge the layout
  before anything is uploaded. This is **preview only**: the file becomes a `data:`
  URI, which Gmail refuses to render and which pushed an earlier send past the 102 KB
  clipping threshold, so it is never allowed into the copied or downloaded HTML.
- **Crest / logo** — the Society logo URL is hardcoded in `public/email-builder.js`
  as `SOCIETY_CREST_URL`, so the copied HTML includes it automatically. The form
  field is only an override in case that hosted URL ever needs to change.
- **Leave the poster empty** and the export carries the grey poster placeholder you
  click and replace inside Mailchimp.

The size readout is always measured on the export, never the preview, so it tells
you the truth about what Mailchimp will receive.

### PDF documents

For several PDFs in one email, open **PDF documents** and choose
**Add a PDF** for each file. Enter a readable title (for example, AGM notice,
Meeting agenda, or Annual report) and its hosted URL from Mailchimp’s Content
Studio. Use the arrows to reorder files or Remove to delete an entry.

Mailchimp shares files as hosted links rather than traditional attachments. See
[Mailchimp’s file-sharing guide](https://mailchimp.com/help/share-files-with-contacts/).
The studio does not upload files or embed PDF data in email HTML.

Completed documents appear together before the sign-off in every layout, including
Notice, and are included in both clipboard and downloaded HTML. A registration
button can still appear separately. Empty document lists add no section. Copy and
download ask you to complete or remove unfinished entries, so a PDF is not silently
omitted. Links must be full HTTP(S) URLs; signed query strings are preserved.

Documents stay with the current draft when you change its purpose, layout, colors,
or reset the caption text. Creating an email from a different caption clears them.

### Guardrails

- Never sends. There is no send path — the Mailchimp API is not wired.
- Warns when the date has already passed.
- Warns when the caption's weekday disagrees with its date, and uses the date.
- Warns when the copy asks people to register but carries no link.
- Warns when a quotation has no attribution.
- Shows the original caption structure beside the formatted email outline, and
  highlights caption paragraphs or links that had nowhere to go.
- Reports the HTML size against Gmail's 102 KB clipping threshold.

### The email roles

One event generates about ten emails a month, so the role picker reframes the same
parsed facts: **Announcement · Reminder · Last call · Today/live · Thank you**. The
role sets the eyebrow, the button label and the leading subject line. It is detected
from the caption's own wording where possible ("LAST CALL" → Last call) and can be
overridden.

### The event designs

The design selector changes the structure of the email, separate from colour theme:

- **Poster first** — the original poster-led announcement.
- **Editorial invite** — title and event details lead, then the poster and body copy.
- **Bulletin** — compact title/details first, body copy next, poster lower down.
- **Notice** — a formal layout for notices and document-led announcements.

## Customize: the block editor

**Customize** (the third option in the Simple / Smart switch) turns the email into an ordered list of blocks
that can be edited freely: text is typed directly in the preview, each block has
its own settings (alignment, size, email-safe font, palette or custom colour,
button shape and width, image width, spacing, background), blocks can be
dragged, duplicated, deleted and added, and every change can be undone. The
Add menu leads with the common blocks, including **Opening** (a text block that
always goes straight after the title) and **Closing** (the sign-off, always at
the end, prefilled from the form); there is at most one of each. Paragraph
blocks have Style buttons (bold, italic, underline, link, clear) in their
settings, which style the selected words or, with nothing selected, the whole block.
Newsletters are built here too, from a sample with stories and a "Dates ahead"
box; the Newsletter layout is not offered in the form's layout picker.

Design decisions:

- **A snapshot, not a link.** Starting from the draft copies the form's content
  into blocks, in the order of the chosen layout. Later caption or form edits
  never touch it; only **Start over → Start from this draft** rebuilds it.
- **Saved locally.** The custom layout (and its palette and subject) is saved in
  `localStorage` (`emailStudio.custom.v1`) as you work and offered again on
  the next visit. Local preview images are deliberately not saved.
- **Same shell.** Blocks render between the builder's own masthead and footer
  (`shellHead`/`shellFooter`, exported from `email-builder.js`), with the same
  table layout, `mso` line-height rules and bulletproof button. There are no
  `mc:edit` regions in block content, because the email is not edited further
  inside Mailchimp.
- **Left out, never broken.** An image without a hosted `https://` URL, a
  button without a link or an incomplete PDF row is left out of the export and
  listed in the panel. The export never blocks.
- **A tiny rich-text subset.** Text keeps paragraphs, line breaks, bold, italic,
  underline and `http(s)`/`mailto`/`tel`/merge-tag links. `sanitizeRich` is a
  tokenizer, not a DOM walk, so it runs under `node --test`; pasted text arrives
  as plain text. Every value read from storage is re-validated at render time
  (hex colours, clamped sizes, known fonts and alignments only).

**Columns.** A `columns` block holds two lists of blocks (`cols`), limited to
`CHILD_TYPES` (text, heading, button, image, list, divider, spacer), so rows
never nest. It renders as two percentage-width cells with a gap cell; on phones
the shell's `.stack` rule stacks them, and a small extra style (added only when
a row has columns) puts space between them. A row can opt out of stacking.
Blocks inside columns are selected, edited and moved like any other, except that
dragging is for whole rows; the arrows and "Move to … column" move them within
and between columns.

Not built yet: saved reusable templates with file import/export, per-block
"hide on mobile", and a suggested subject line written from the custom
layout's content. "Track campaign links"
applies to the form email only.

## Create draft: Mailchimp drafts from the studio

**Create draft** (top bar) sends the finished email, from the form or from
Customize, to Mailchimp as a draft campaign:

1. Any local preview image is scaled to at most 1200 px wide, uploaded to
   Mailchimp's file manager, and its hosted link written into the email.
2. The most recently sent regular campaign is replicated, so the audience,
   sender and tracking settings carry over, exactly as replicating by hand did.
3. The copy gets the studio's subject line, preview text and HTML.
4. The dialog links to the draft in Mailchimp and offers **Send me a test**.

It never sends or schedules a campaign: `src/mailchimp.js` has no code path to
those endpoints. Every action except `status` needs the studio password,
compared in constant time, with a pause after each wrong attempt. Test emails
go only to `MAILCHIMP_TEST_EMAIL`, whatever the browser asks for. Uploads must be
real JPEG, PNG or GIF images of at most 3 MB.

Settings, in Vercel → Settings → Environment Variables (Production), then redeploy:

| Variable | Value |
|---|---|
| `MAILCHIMP_API_KEY` | A key from Mailchimp → Profile → Extras → API keys, ending in `-us21` or similar. Make one just for the studio so it can be revoked alone. |
| `STUDIO_PASSWORD` | At least 12 characters. Asked for once per browser. |
| `MAILCHIMP_TEST_EMAIL` | Where "Send me a test" goes: one address, or several separated by commas (up to 10). |

Without them, the button explains that the connection is private and points to
Copy for Mailchimp, so the public site stays a safe demo. Locally, put the same
three lines in `.env` (never committed) and run `npm start`.

## Files

| File | What it is |
|---|---|
| `public/caption-parser.js` | The parser, used by Smart mode. All reference data is in one editable block at the top. |
| `public/passthrough.js` | Simple mode. Extracts nothing; returns the same shape the parser does. |
| `public/email-prune.js` | Removes blocks with no content from the generated HTML. |
| `public/email-builder.js` | The rendering engine, themes, and hardcoded Society logo URL. |
| `public/app.js`, `index.html`, `studio.css` | The single-screen studio UI. |
| `public/custom-builder.js` | Customize's block model and renderer: block types, starting points, rich-text sanitizer, export problems. |
| `public/custom-studio.js` | Customize's editor: in-place text editing, block panel, drag and drop, undo, local saving. |
| `public/help.html`, `help.css` | The user guide, linked from the studio. |
| `public/about.html`, `public/about/` | The project's landing page at `/about`, with a live demo that runs the real parser and renderer. |
| `vercel.json` | Static Vercel deployment: no build, serves `public/`. |
| `public/examples.js` | Generated from `test/fixtures.js` by `npm run sync-examples`. |
| `public/mailchimp-draft.js` | The Create draft dialog: image preparation, password, progress, result. |
| `src/mailchimp.js`, `api/mailchimp.js` | Create draft's server side: the password check and the only Mailchimp calls allowed. `api/` is the Vercel function; `server.js` serves the same route locally. |
| `src/llm-refine.js` | Optional, dormant. See below. |
| `server.js` | Static server, zero dependencies. |
| `test/` | 178 tests. The handoff captions and real-world misses are the regression suite; `custom.test.js` covers Customize and `mailchimp.test.js` covers Create draft against a fake Mailchimp. |

### Editing the reference data

Top of `public/caption-parser.js`:

- `VENUES` — add satellite venues as they appear
- `GLOSSARY` — add terms as you meet new misspellings
- `THEME_MAP` — occasion keyword → theme id
- `VARIANTS` — the five email roles
- `TIMEZONE` — set to `''` to print times exactly as written instead of adding `(SGT)`

`test/fixtures.js` is the place to add a caption that parsed badly — add it, assert
what it should produce, and the behaviour stays fixed.

## Pruning empty blocks

`email-builder.js` renders every block unconditionally, so an empty field would
otherwise leave a visible hole: a quote box containing only `""`, a labelled but
blank `Venue` row, a button linking nowhere. `email-prune.js` removes those blocks
from the generated string afterwards, by walking `<tr>` boundaries at a known
indent. The builder itself is untouched, so every Outlook and Gmail workaround
inside it survives — tests assert that all twelve `mc:edit` regions, the
`mso-line-height-rule` declarations, the table layout and the bulletproof button
all come through intact, and that tag counts stay balanced.

**Options → Hide empty sections** turns it off if you ever want the raw builder output.

## Optional: the reshaping step

Off by default and not needed. Copy `.env.example` to `.env` and set
`ANTHROPIC_API_KEY` to enable one thing: for a caption that is unbroken prose or
very thin, a model rearranges the wording the caption *already contains* into two
paragraphs. It is prompted never to add a fact, it never touches the quotation, and
`src/llm-refine.js` checks every returned word against the caption and flags
anything that was not there.

The deterministic parser already handles the prose case (Example B) sentence by
sentence, so this is a refinement, not a dependency.

## Known limitations

- **A weekday alone does not set the date.** "this Thursday", "next Monday" and
  "Sunday the 16th" resolve against today. A weekday sitting in ordinary prose does
  not, and the date is left empty and flagged instead. `WEEKDAY_RE` leaves the "day"
  suffix optional, so `sat`, `sun`, `wed` and `mon` match as bare words — without
  this rule, "as we sat together in prayer" set the date to the next Saturday, and
  "the sun of wisdom" to the next Sunday. A date invented from a passing word is
  worse than no date: it looks authoritative and it is wrong.
- **Event parsing only.** Newsletter parsing is a harder problem and is not built,
  per the handoff's advice to ship event-only first. The event output has four
  selectable designs.
- **The default logo is hosted on the Society website.** To change it, replace
  `SOCIETY_CREST_URL` in `public/email-builder.js`. Its header stays white across
  palettes so the transparent Society logo remains readable when Smart mode
  selects a different colour theme.
- **Only the custom layout is persisted.** Closing the tab loses the caption and
  form draft; a Customize layout is kept in this browser's `localStorage`.
- **The Mailchimp API is not wired.** Copy-paste only.

## Using the output

Follow the [export steps in the user guide](public/help.html#export). The subject
and preview text must be set separately in Mailchimp. The Society logo is already
included; a local poster preview must be replaced with a hosted image for export.
Custom HTML template access depends on the Mailchimp plan; the guide links to
Mailchimp’s current requirements and import instructions. Send a test email before
sending to the list.
