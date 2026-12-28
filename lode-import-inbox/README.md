# Import Inbox

Install and enable **Import Inbox** from Lode's official catalog. On desktop and mobile, it requires a Lode build with the trusted project file and document conversion APIs.

Run **Open Import Inbox** and choose a folder inside the project. Copy files into it, use **Choose files**, or drop files into the inbox on desktop. The plugin watches while the project is open. A file must have a stable size and timestamp across two scans before preparation.

On a compatible desktop build, choose **Watch external folder…** and select Downloads, your scanner’s output folder, or another folder outside the project. The folder must not contain the project. Import Inbox watches files directly in that folder and uses the same rules, duplicate detection, and review queue. The read-only folder choice is saved for this project and plugin release; select it again after a plugin update or if access is revoked. **Stop watching external folder** clears the source. To revoke the saved grant itself, use Lode’s plugin settings.

External originals stay where they are. Imported notes can record the source filename in their metadata, but cannot link to the external original. Enable OCR to import external images. External PDFs and images are limited to 16 MiB; text, HTML, Markdown, and tables are limited to 8 MiB. Mobile continues to support project folders and **Choose files**.

Use **Conversion rules** to match PDFs, HTML, Markdown, text, CSV, TSV, or raster images. The first matching rule sets the destination and controls OCR, source links, and YAML metadata. **Prepare matching files automatically** sends files to review. You can edit the Markdown and metadata before saving. Imports keep the original file and recognize previously imported content after a rename. PDF extraction and image OCR use Lode's shared conversion engines.

## Retry-safe Markdown imports

An external tool can deliver a UTF-8 `.md` file to a watched folder with a stable `import_record` in its YAML frontmatter:

```markdown
---
import_record: "crm:ticket-42"
---

# Customer requested a callback
```

Use a case-sensitive `source:id` value. Start the source with a letter or digit and use up to 64 letters, digits, dots, dashes, or underscores. The ID can be up to 192 characters from the same set plus colons, and must start with a letter, digit, or underscore. Use ASCII characters and reuse the same pair on every delivery of the same record. To avoid picking up a partial write, write to a temporary name ending in `.part` and rename it to `.md` once complete.

Review and save the first delivery as usual. Further deliveries with the same key in the same project offer **Open imported note**, even if the source filename or Markdown changed. The existing note keeps its edits. Keep the `lode_import_record` property on the saved note so retries can still find it after a move or rename. Files without a record key continue to use content-based duplicate detection.

## Build and test

Run `npm ci`, `npm test`, and `npm run build` from this folder. The build writes the package and its catalog metadata to `dist/`. Run `npm run test:browser` against a Lode checkout with its dependencies installed. Set `LODE_APP_DIR` if that checkout is elsewhere, and `LODE_TEST_BROWSER` for a Chromium executable other than Edge.
