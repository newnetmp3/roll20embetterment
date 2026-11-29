# Roll20 → Foundry VTT campaign import

Imports a Roll20 campaign exported with
[r20Exporter](https://github.com/ooshhub/r20Exporter) (the "R20Exporter"
zip: `campaign.json`, `characters/`, `journal/`, `pages/`, `jukebox/`) into a
Foundry VTT v14 world running dnd5e 6.

Everything happens in Foundry's own windows: install the module once from
its manifest URL, then upload the export in the importer window and import.

## 0. Export from Roll20 (recommended: the Campaign Exporter add-on)

Install **Roll20embetterment Campaign Exporter** (a separate Firefox add-on,
see [exporter/](../exporter/README.md)), open the campaign in Roll20 as GM,
click its toolbar button → **Export** (or **Selected characters** →
**Export characters** for just some characters). Keep the tab open until it
says Done. The zips land in `Downloads/Roll20 export/`.

Compared with r20Exporter it:
- downloads every image and audio file through the add-on, so Roll20 can't
  refuse them (r20Exporter misses many, which leaves holes in maps);
- stores each image once (r20Exporter saves a copy per token), so the export
  is much smaller;
- reads characters on the **2024 sheet** by opening each one hidden, so their
  stats, skills, attacks, actions, features, items and spells come across;
- can export just the characters you pick, to bring a few PCs or NPCs into
  an existing Foundry world;
- saves zip files of up to 500 MB each ("… part 1.zip", "… part 2.zip", …).

r20Exporter zips work too.

## 1. Install the module in Foundry (once)

1. In Foundry's Setup screen: **Add-on Modules → Install Module**.
2. Paste this into **Manifest URL** and press **Install**:
   `https://raw.githubusercontent.com/newnetmp3/roll20embetterment/main/importer/module/module.json`

Foundry then offers updates in **Add-on Modules → Update All** like any other
module. If an older copy of *Roll20 Campaign Import* is already installed
(from `r20prep.py`), delete it in **Add-on Modules** first (the trash icon),
then install from the URL so it can update itself.

## 2. Upload and import

1. Launch the world you want to import into (a **Dungeons & Dragons Fifth
   Edition** world; a new one for a whole campaign, any world for a few
   characters).
2. **Game Settings → Manage Modules**: enable *Roll20 Campaign Import*.
3. **Game Settings → Configure Settings → Roll20 Campaign Import → Open importer**.
4. Under **Add a Roll20 export**, choose the zip file(s): every part of a
   multi-part export at once, plus the files in the "… - audio" folder if the
   exporter made one. Press **Upload**. It's copied into the server's
   `Data/r20import/<campaign>/` folder (a characters-only export gets its own
   `…-characters` folder) and chosen for import.
5. Match Roll20 players to Foundry users, pick what to import, press **Import**.

Uploading needs the "Upload New Files" permission, which GMs have. Big
campaigns take a few minutes to upload and import. It is safe to run again:
things already imported are skipped. Uploaded exports stay listed in the
importer, so you can import the same one into other worlds.

### Server-side alternative

`r20prep.py` does the same unpacking from a shell on the Foundry server
(`sudo python3 r20prep.py "<export> part 1.zip"`, see `--help`), and also
downloads images an export is missing. You never need it with the
Campaign Exporter.

## What comes across

| Roll20 | Foundry |
| --- | --- |
| Pages | Scenes: map images as tiles, tokens (linked to their actors), GM-layer items hidden, dynamic-lighting walls, drawings, text, grid and scale, vision and fog settings |
| Characters (Classic 5e OGL sheet) | dnd5e actors: abilities, HP, AC, speeds, senses, CR, type, saves and skills, NPC actions as working attacks (to-hit, damage, saves, recharge, uses), traits, inventory, spells, class, currency, spell slots, bio and GM notes (as a secret section), art and token settings, lights and vision |
| Spells, items, classes, species, backgrounds | Taken from the dnd5e compendiums (2024 first) when the name matches, else built from the sheet |
| Custom species (homebrew races), subclasses, backgrounds | Built from the sheet's traits (2024 sheet: by their source label; Classic: "Racial" traits), put on the character and saved once to the Items sidebar (*Campaign › Species / Subclasses / Backgrounds*, each species with its traits) for reuse |
| Handouts | Journal entries: image, notes, GM notes (GM-only page) |
| Journal folders | Actor and Journal folders |
| `controlledby` / `inplayerjournals` | Ownership for the mapped users |
| Roll tables, macros, jukebox | Roll tables; macros (Roll20 text, kept for reference); playlists |
| Roll20 journal links | Foundry links between entries and actors |

Not imported: chat archive, card decks, turn order, character ability macros
(kept on the actor as a flag), doors and windows (not in the export).
Characters on the **2024 sheet** need Roll20embetterment's exporter (see step
0); from an r20Exporter zip they keep only name, art, bio and basics. Either
way, add their class from the dnd5e compendium afterwards (the 2024 sheet's
reading shows the level, not the class).
