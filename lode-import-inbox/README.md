# Import & Capture

Install and enable **Import & Capture** from Lode's official catalog. It brings together document scanning, Import Inbox, Reading Highlight Sync, Project Importer, and Loose Files in one Plugin API v15 package.

If you already have Import Inbox, update it to keep your inbox rules and import history. Disable or uninstall the standalone Project Importer and Loose Files if you have them installed, so each command appears once. Saved external-folder access is scoped to the plugin release: choose the folders again after switching or updating, and re-pin your Loose Files locations as needed. Existing notes and attachments stay in the project.

## Shared libraries on desktop

Run **Manage shared library** in each project and choose the same trusted folder outside the projects. Grant read-only access. This command requires a Lode build with the optional v15 library API. The folder can contain any of these files.

- **Templates/Agenda.md** and other Markdown files appear in the regular template picker. Local templates at the same path take priority.
- **settings.json** is a copy of a project's `.lode` file. Enable **Use shared project settings** and reload the folder to apply it. A project's own `.lode` takes priority over the entire file. Otherwise, edits to individual settings groups stay local to the project on this device. **Restore shared library settings** clears those overrides.
- **library.json** defines optional command aliases and installable packages. A local named command with the same title takes priority. Change the action to `create` to start a new note.

```json
{
  "commands": [{ "title": "Team agenda", "template": "Agenda.md", "action": "insert" }],
  "packages": { "base": [], "planning": ["base"] }
}
```

Put Markdown in **Libraries/base/** and **Libraries/planning/**. Select **Install or update with dependencies · planning** to copy both folders into the project's Libraries folder. Package IDs use lowercase letters, digits and hyphens. Missing dependencies and cycles stop the import before it writes notes. The combined read limit is 8 MiB.

Run the same action to update. The plugin skips locally edited copies, stops on unrelated existing files and leaves removed files in place. Files are saved individually, so a failure can leave a partial import. Reconnect the original folder after plugin upgrades if prompted.

Use **Reload** after editing the source or changing settings. The folder loads on project open by default. You can disable startup loading or shared commands in plugin settings. **Disconnect folder** removes shared defaults and templates from the session. Installed notes remain. Revoke folder access separately in Project access.

## Reading Highlight Sync

From 0.5.0, disable the standalone Reading Highlight Sync before enabling Import & Capture to avoid two watchers. The same project on the same device keeps its watched folder and settings. Under **Project access**, allow **Make project changes from event hooks** for background sync.

On desktop or mobile, run **Open Reading Highlight Sync** and choose a project folder. Copy single-book or multi-book KOReader JSON exports up to 8 MiB into it. While the project is open, files must be stable across two scans. Choose a scan interval of 6, 15, 30, or 60 seconds. Use **Export filename starts with** to filter filenames regardless of case.

New notes go into **Reading Highlights** by default. Change **Highlight destination folder** in settings. Subsequent exports add highlights to existing notes even after a move. Keep the hidden Markdown markers to prevent duplicates. **Sync now** retries exports, **Pause watching** keeps the configuration, and **Stop watching** clears the watched folder.

## Document scanner

Scanning requires 0.4.0. Direct camera capture also requires a compatible mobile app build.

1. Open a Markdown note for editing and run **Scan into current note** from the command palette or editor menu.
2. Tap **Take photo** on mobile, or use **Choose photos…** on mobile or desktop. If the system camera is unavailable, use the picker to import an existing photo.
3. Drag the four corners to straighten each page. Rotate the result, choose color, grayscale, or high contrast, and use **Preview cleaned page** to check it. Add up to 16 pages and use **Move earlier** and **Move later** to set their order.
4. Select **Attach PDF to note**. Lode saves an image-only PDF beside the note and adds a Markdown link at the end.

For a business card, choose **Business card** before adding a photo. Select **Recognize card text** to suggest contact details, then review and edit them. You can also enter them by hand. **Create contact note** saves a separate Markdown note with contact properties and the cleaned card image, then links it from the current note. The first use of a recognition language may download OCR files; recognition runs on the device. Photos are not uploaded for processing.

Under the plugin's settings, set **Default scan cleanup**, **Scan resolution (long edge, pixels)**, and **Business card recognition language**. The plugin requests editor access to add links to the current note. Photos can be up to 25 MiB each and 96 MiB in total. If a file saves but Lode can't insert its link, it stays in the note's folder; use **Retry save** in the open scanner to try again without duplicating it.

## Import Inbox

On desktop and mobile, the inbox requires a compatible Lode build with the trusted project file and document conversion APIs.

Run **Open Import Inbox** and choose a folder inside the project. Copy files into it, use **Choose files**, or drop files into the inbox on desktop. The plugin watches while the project is open. A file must have a stable size and timestamp across two scans before preparation.

On a compatible desktop build, choose **Watch external folder…** and select Downloads, your scanner’s output folder, or another folder outside the project. The folder must not contain the project. Import Inbox watches files directly in that folder and uses the same rules, duplicate detection, and review queue. The read-only folder choice is saved for this project and plugin release; select it again after a plugin update or if access is revoked. **Stop watching external folder** clears the source. To revoke the saved grant itself, use Lode’s plugin settings.

External originals stay where they are. Imported notes can record the source filename in their metadata, but cannot link to the external original. Enable OCR to import external images. External PDFs and images are limited to 16 MiB; text, HTML, Markdown, and tables are limited to 8 MiB. Mobile continues to support project folders and **Choose files**.

Use **Conversion rules** to match PDFs, HTML, Markdown, text, CSV, TSV, or raster images. The first matching rule sets the destination and controls OCR, source links, and YAML metadata. **Prepare matching files automatically** sends files to review. You can edit the Markdown and metadata before saving. Imports keep the original file and recognize previously imported content after a rename. PDF extraction and image OCR use Lode's shared conversion engines.

In **Import Inbox settings**, choose the default queue filter and sort the queue by file modification time. **Unfinished files** hides files already saved as notes, along with duplicates that link to those notes. You can still switch to **All files** in the inbox. Queue order only changes the display.

### Retry-safe Markdown imports

An external tool can deliver a UTF-8 `.md` file to a watched folder with a stable `import_record` in its YAML frontmatter:

```markdown
---
import_record: "crm:ticket-42"
---

# Customer requested a callback
```

Use a case-sensitive `source:id` value. Start the source with a letter or digit and use up to 64 letters, digits, dots, dashes, or underscores. The ID can be up to 192 characters from the same set plus colons, and must start with a letter, digit, or underscore. Use ASCII characters and reuse the same pair on every delivery of the same record. To avoid picking up a partial write, write to a temporary name ending in `.part` and rename it to `.md` once complete.

Review and save the first delivery as usual. Further deliveries with the same key in the same project offer **Open imported note**, even if the source filename or Markdown changed. The existing note keeps its edits. Keep the `lode_import_record` property on the saved note so retries can still find it after a move or rename. Files without a record key continue to use content-based duplicate detection.

## Project Importer

1. Copy your export into the project and refresh the file explorer.
2. Right-click the export and choose **Open Project Importer**, or run the command and enter the project-relative path.
3. Choose a separate destination folder and select **Preview import**. Review the output paths and the first available note excerpt.
4. Select **Import first batch**, then **Import next batch** until the panel reports completion. If you start again with the same destination, identical outputs are skipped and conflicts stop the batch.

| Input | What the importer carries over |
| --- | --- |
| Evernote ENEX | Titles, Markdown formatting, tasks, tags, timestamps, attachments, and inline media links |
| Google Keep JSON, Takeout ZIP, or extracted Keep folder | Text, checklists, labels, timestamps, pin and archive status, and available attachments |
| Markdown ZIP or TextPack | Folder structure, Markdown, and local media. Relative Markdown links follow renamed files included in the archive. |
| Extracted folder | Direct Markdown, text, HTML, and Keep JSON files plus common image, audio, video, and PDF attachments. Select nested subfolders separately. |
| CSV or TSV | One note per row. The first column names the note; headers become frontmatter properties with text values. |
| HTML | A Markdown note with common formatting, links, headings, and lists |

Limits are 2 MiB per input file, 3 MiB expanded per archive, 1,000 items, and 240 KiB per generated note.

## Loose Files

On desktop, run **Browse folder beside editor**, choose a folder outside the project, and approve read access. Use **Back**, **Forward**, and **Up** to navigate, **Pin location** to save a shortcut, and **Load more** or **Refresh** to update the listing. The pane remembers pins, its last location, and whether it was left open on this device.

**Open** previews text and common raster images. **Import a Copy** copies any readable file into the project root under an unused filename. External files are never modified. Saved-mount reads are limited to 16 MiB per file. Manage grants under **Settings → Installed → Project access → Saved external folders**.

## Build and test

Run `npm ci`, `npm test`, and `npm run build` from this folder. The build writes one package and its catalog metadata to `dist/`. The Project Importer runs in the sandbox; its MIT license and bundled dependency licenses are included in the package. Run `npm run test:browser` against a Lode checkout with its dependencies installed. Set `LODE_APP_DIR` if that checkout is elsewhere, and `LODE_TEST_BROWSER` for a Chromium executable other than Edge.
