# Loose Files

Open a UTF-8 `.md`, `.markdown`, or `.txt` file up to 2 MiB alongside your current Lode Desktop project. You don't have to open the loose file's folder as a project.

1. In Lode Desktop with Plugin API 15, choose **Settings → Community plugins → Install from file** to install a local `.lode-plugin` package. Enable **Loose Files** for your project and allow it to run with Lode’s app-window privileges. To import Markdown copies, also grant **Create notes** and **Create, replace, and move attachments**.
2. Run **Open loose file** from the command palette. Choose a file or drop it onto the viewer. Markdown is rendered without loading remote images or linked files.
3. Files start read-only. To edit, choose **Edit original**, then confirm. If the file picker or drop only grants read access, choose **Choose containing folder**, select the file, and open it. Use **Save original** to write your changes. The viewer checks for outside edits just before saving. The edit prompt can be remembered and restored.
4. To import the version you opened or last saved in the viewer, enter an existing project-relative destination folder (or leave it blank for the project root), then choose **Import into project**. Lode adds a numbered suffix if the name is taken. `.markdown` files become `.md` notes. The loose original stays in its own folder.

The current plugin API runs this viewer inside an open project. It does not register an operating-system **Open with** entry or start the viewer without a project. The file's containing folder remains independent of the open project.

## Develop

Run `npm ci`, `npm test`, and `npm run build`. The package is written to `dist/`. Install that file in a desktop Lode test profile to try the command.
