# Roll20embetterment Campaign Exporter

A separate Firefox add-on that saves a whole Roll20 campaign as zip files for
the Foundry VTT importer in [importer/](../importer/README.md). It doesn't
need the Roll20embetterment action bar, and the two can be installed together.

## Use

1. Install the signed `.xpi` from the
   [releases](https://github.com/newnetmp3/roll20embetterment/releases)
   ("Roll20embetterment Campaign Exporter"). It updates itself afterwards.
2. Open your campaign in Roll20 **as the GM** (the game itself, not the
   campaign's details page).
3. Click the exporter's toolbar button → **Export**. Keep the tab open until
   it says Done. Firefox may ask where to save each zip.
   To export only some characters, pick **Selected characters** first, tick
   them (filter by name or Journal folder) and press **Export characters**.
4. In Foundry, open **Roll20 Campaign Import** (Game Settings → Configure
   Settings), choose the zip(s) under **Add a Roll20 export**, press
   **Upload**, then **Import**. See [importer/](../importer/README.md).

## What it saves

- Pages with every graphic, text and path (walls included), plus anything else
  Roll20 keeps on a page (such as doors and windows); archived pages too.
- Characters with all sheet attributes, abilities (macros), bios, GM notes and
  default tokens. Characters on the **2024 sheet** are opened hidden one at a
  time and read with the same sheet reader as the action bar, because their
  data isn't in Roll20's attributes.
- Handouts with notes and GM notes, roll tables, card decks, players' macros,
  the jukebox, Journal and jukebox folders, the turn order.
- Every image (maps, tokens, token sides, portraits, handout art, images
  inside bios and notes) and jukebox track ("My Audio", Tabletop Audio,
  Incompetech), each downloaded once and stored under `assets/`.
  `campaign.json` records which Roll20 link each file came from.

Zips are at most about 500 MB each; `campaign.json` is in the last one.

### Selected characters

**Selected characters** saves just the ticked characters: their sheet
attributes, abilities, bios, GM notes, default tokens, art and (2024 sheet)
sheet readings, the Journal folders they sit in, and the players list (so the
importer can still give owners their characters). Pages, handouts, tables,
decks, macros and the jukebox are left out, and only those characters' sheets
are opened, so it's quick even in a big campaign.

The export is named `<Campaign> - characters <date>`, and the importer stores
it as its own campaign (`<campaign>-characters`), so it never replaces a
whole-campaign upload. Import it into any dnd5e world the same way;
characters already in the world are skipped.

## Permissions

It downloads images and audio from Roll20 (`*.roll20.net`) and its file
storage (`s3.amazonaws.com`, `files.d20.io`). Requests from the add-on itself
aren't refused the way a web page's are, which is why nothing goes missing.
Files go only to your own downloads folder; nothing is sent anywhere else.

## Build and release

- Build: `node scripts/build-exporter.mjs` → `dist/exporter/`.
- Release: raise `version` in `exporter/release-request.json` and push to
  `main`; the "Campaign Exporter signed release" workflow signs it with
  Mozilla (unlisted), publishes the release and updates
  `exporter/updates.json`.
