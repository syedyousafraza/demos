# Demo site — public hosting (ready to publish, not yet live)

**Prepared:** 8 December 2026.
**Status:** ready to push. Nothing here has been published — publishing needs Yousaf's GitHub.

## What this folder is

A small static site that is the public home for the free demos and free samples. It is the key backlink + SEO asset: one public URL that Google can index and that every post can link to, instead of six separate Gumroad links with nothing pointing at them.

## Contents

| Path | What it is |
|---|---|
| `index.html` | Landing hub — all six products, each with a demo/free-sample link and a Gumroad buy link. SEO title + description included. |
| `531/demo.html` + `531/app.js` | 5/3/1 Strength Tracker demo (sample lifter preloaded). A buy banner linking to the $39 Gumroad listing was added at the top of the copy — the original in `../531-strength-tracker/` is untouched. |
| `manuscript/demo.html` + `manuscript/app.js` | Manuscript Formatter demo (sample chapter preloaded). Same buy banner added to the copy; original untouched. |
| `rent/demo.html` + `rent/app.js` | Rent Tracker demo (2 sample tenants, one late payment). Same buy banner added to the copy; original untouched. |
| `qa-prompts-free-sample.html` | The 6 free QA prompts as a linkable web page (converted from `../qa-prompt-pack/free-sample-6-prompts.md`), with a buy link to the $19 pack. |
| `README.md` | This file. |

**Important:** each demo is `demo.html` + `app.js` in the same folder. The demo.html files reference `src="app.js"` relatively — do not move one without the other, and do not rename `app.js`.

## How to publish (Yousaf's GitHub — single push)

Option A — a new public repo (cleanest, keeps products separate from code):
1. On GitHub, create a new **public** repo, e.g. `syedyousafraza/demos` (any name works).
2. Clone it, copy this whole `demo-site/` folder's contents into the repo root, commit and push to `main`.
3. Repo → Settings → Pages → Source: "Deploy from a branch", Branch: `main`, Folder: `/ (root)` → Save.
4. The site goes live at `https://syedyousafraza.github.io/demos/` (replace `demos` with the repo name).
5. Put that URL on each Gumroad listing as "Try the live demo" and use it as the link in posts.

Option B — reuse the existing prompt-guard Pages setup:
- prompt-guard already publishes from `syedyousafraza/prompt-guard` via GitHub Pages. Do **not** mix the demos into that repo — it would confuse buyers. Use Option A.

## After it is live — the backlinks it creates

Once the Pages URL exists, it should be linked from:
- All six Gumroad listings ("Try the live demo" — the URL, not a sandbox link).
- Yousaf's GitHub profile README (a "My products / try the demos" line).
- His X bio and LinkedIn profile (one link to the hub, not six product links).
- The marketplace listings (PromptBase, Skillzy, Etsy) as the demo link, once those go live.
- Every future post in the distribution schedule (link the demo page, not just the Gumroad page — a free demo converts better than a paywall).

## Keeping it in sync

If a demo is fixed or improved in its product folder (`../531-strength-tracker/`, `../manuscript-formatter/`, `../rent-tracker-landlords/`), re-copy `demo.html` + `app.js` into the matching folder here, re-add the buy banner (see the `Get it on Gumroad` div at the top of each demo copy), and push again. The originals are the source of truth; this folder is the published copy.
