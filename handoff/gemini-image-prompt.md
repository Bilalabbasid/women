# Prompt for Gemini: create and add article images to MenoVerdict

Copy everything below the line into Gemini (a Gemini agent that can edit files and run commands in this repo).

---

You are adding illustrations to articles on MenoVerdict, an evidence-based menopause information site (Next.js, content in Markdown). Work in the repository at `C:\Users\bilal.abbasi\Desktop\Redit`, on the branch `site-rebuild`. Only add images and the one Markdown line that shows each image. Do not change any other text, facts, citations, titles or frontmatter.

## 1. Pages to illustrate (1 or 2 images each)

| Markdown file (under `content/pages/`) | Image folder (under `public/images/articles/`) | Image ideas |
|---|---|---|
| `treatments/hormone-therapy/index.md` | `hormone-therapy/` | A calm woman in her 50s reading at a kitchen table; abstract shapes for a patch, a gel and a pill side by side (no brand names) |
| `treatments/hormone-therapy/prempro.md` | `prempro/` | A weekly pill organiser on a bedside table with a glass of water (plain tablets, no text or imprints) |
| `treatments/hormone-therapy/premarin.md` | `premarin/` | A woman in her 60s talking with a clinician across a desk; a simple daily-routine scene (morning light, a mug, a plain pill bottle with no label) |
| `treatments/hormone-therapy/starting-and-stopping.md` | `starting-and-stopping/` | A calendar with a gentle downward step pattern suggesting tapering, no numbers or words |
| `symptoms/joint-pain.md` | `joint-pain/` | A woman in her 50s rubbing a stiff shoulder after waking; a woman doing light strength exercise with dumbbells |
| `perimenopause/irregular-periods.md` | `irregular-periods/` | An abstract cycle calendar with uneven gaps between marked days, no words or numbers |
| `groups/surgical-menopause.md` | `surgical-menopause/` | A woman resting at home after surgery, a supportive partner or friend nearby, calm and hopeful |
| `care/insurance.md` | `insurance/` | A woman at a laptop with a folder of paperwork, relaxed not stressed |
| `care/hrt-cost.md` | `hrt-cost/` | A pharmacy counter scene with a plain paper bag, no prices, logos or text |
| `symptoms/cramps.md` | `cramps/` | A woman resting on a sofa with a heat pad on her lower abdomen |

## 2. Image style (every image)

- Calm, warm, editorial flat illustration with soft texture. Not photorealistic, not cartoonish, not stock-photo glossy.
- Palette: deep green `#1F5A4C`, cream `#F5F0E8`, muted sage `#A9C0B4`, warm terracotta accent `#C8775A`, soft charcoal `#2B2B2B` for lines.
- People: women aged roughly 45 to 65, diverse in skin tone and body shape, shown with dignity. Never a recognisable real person, celebrity or real clinician.
- **No text, letters, numbers, logos, brand names or pill imprints anywhere in the image.** No product packaging that looks like a real brand (Prempro, Premarin and others must never appear as product shots).
- No blood, surgery wounds, nudity, needles close-up, or anything frightening or sexualised.
- No charts or graphs: they would look like data, and every number on this site must come from a cited source.
- Nothing that implies a medical result, a cure, a diagnosis or a before-and-after.

## 3. File rules

- Format **WebP**, exactly **1600 × 900 px** (16:9), under **200 KB** each.
- Save to `public/images/articles/<image folder>/<short-name>.webp`, using lowercase words and hyphens, for example `public/images/articles/joint-pain/morning-shoulder-stiffness.webp`.
- Never link to an image on another website. Every image must be a file in `public/images/articles/`. (The site's privacy check fails on any outside image.)

## 4. How to add an image to a page

Put the image on its own line, with a blank line before and after, in this exact format:

```markdown
![Alt text describing what the image shows](/images/articles/joint-pain/morning-shoulder-stiffness.webp "Short caption")
```

- **Alt text**: required, 8 to 20 words, plainly describes what is in the picture (for someone who can't see it). No keyword stuffing, no "image of".
- **Caption** (the part in quotes): optional, under 12 words, must not state any medical fact or number. Something like "Stiffness after waking is common" is NOT allowed (that's a claim). Something like "Morning stretches" is fine.
- **Where**: the first image goes right after the opening paragraph(s), before the first `## ` heading. A second image, if any, goes after the first paragraph of a relevant `## ` section.
- **Never** put an image inside the frontmatter (between the `---` lines), inside a table, a bullet list, or a `:::urgent` / `:::questions` block.
- Do not edit any other line of the file, including `updated_at` and `change_log`.

## 5. Check your work, then commit

Run these in the repo, in order. All must finish with **0 errors** before you commit:

```bash
npm run validate:source
npm run build
npm run validate:build
```

`validate:source` checks that every image file exists, sits under `/images/articles/`, is a .webp, and has alt text. If anything fails, fix it and run the checks again.

Then commit only the new images and the Markdown files you changed (do not stage `storage/`, `reports/`, `content/_plan/site-graph.json` or `content/_review/`):

```bash
git add public/images/articles content/pages
git commit -m "Article images: <list the pages>"
git push origin site-rebuild
```

Finish by listing every image you added: its file path, the page it is on, and its alt text.
