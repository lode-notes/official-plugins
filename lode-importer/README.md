# Project Importer

Bring existing notes into Lode as Markdown on Windows, Linux, and macOS. Project Importer runs offline using Plugin API v15.

1. Copy an export into your project and refresh the file explorer.
2. Right-click the export and choose **Open Project Importer**, or run that command from the Command palette and enter the project-relative path.
3. Choose a separate destination folder and select **Preview import**. Review the output paths and the first available note excerpt.
4. Select **Import first batch**, then **Import next batch** until the panel reports completion. You can close the panel and start again with the same destination. The importer skips identical outputs and stops at the first conflicting file.

| Input | What the importer carries over |
| --- | --- |
| Evernote ENEX | Note titles, Markdown formatting, tasks, tags, timestamps, file attachments, and inline media links |
| Google Keep JSON, Takeout ZIP, or an extracted Keep folder | Text, checklists, labels, timestamps, pin and archive status, and available attachments in the archive or folder |
| Markdown ZIP or TextPack | Folder structure, Markdown and local media. Relative Markdown links follow renamed files when their destination is part of the archive. Use Markdown exports from tools such as Notion or Logseq. |
| Extracted folder | Direct Markdown, text, HTML, and Keep JSON files plus common image, audio, video, and PDF attachments. Select each subfolder separately for nested exports. |
| CSV or TSV | One note per row. The first column names each note and the headers become frontmatter properties. Values are preserved as text. |
| HTML | A Markdown note with common formatting, links, headings, and lists |

Export files can be up to 2 MiB, with up to 3 MiB expanded per archive and 1,000 items. Each generated note can be up to 240 KiB. Split larger exports into smaller files, or use an extracted folder for supported formats. Export sources and existing project files are preserved.

## Package and test

Run `npm ci` and `npm test` with Node.js 22.13 or newer. Tests build the package, exercise format conversion and retry behavior, and load the package in a sandbox without browser or Node globals. Run `npm run build` to regenerate the package and catalog entry in `dist/`.

The plugin requests project read and write access for notes and attachments and permission to create folders for the chosen destination. Dependency licenses are included in the package.
