# Import Inbox

Install and enable **Import Inbox** from Lode's official catalog. On desktop and mobile, it requires a Lode build with the trusted project file and document conversion APIs.

Run **Open Import Inbox** and choose a folder inside the project. Copy files into it, use **Choose files**, or drop files into the inbox on desktop. The plugin watches while the project is open. A file must have a stable size and timestamp across two scans before preparation.

Use **Conversion rules** to match PDFs, HTML, Markdown, text, CSV, TSV, or raster images. The first matching rule sets the destination and controls OCR, source links, and YAML metadata. **Prepare matching files automatically** sends files to review. You can edit the Markdown and metadata before saving. Imports keep the original file and recognize previously imported content after a rename. PDF extraction and image OCR use Lode's shared conversion engines.

## Build and test

Run `npm ci`, `npm test`, and `npm run build` from this folder. The build writes the package and its catalog metadata to `dist/`. Run `npm run test:browser` against a Lode checkout with its dependencies installed. Set `LODE_APP_DIR` if that checkout is elsewhere, and `LODE_TEST_BROWSER` for a Chromium executable other than Edge.
