# Code Block Navigation

Navigate code and Markdown sections in Lode’s Source and Live Preview editors. The plugin bundles Tree-sitter grammars for JavaScript, JSX, TypeScript, TSX, Python, and Rust. Parsing runs locally.

## Set up

Enable the plugin for your project on desktop and grant **Trusted app access** and **Editor extensions**. Use a Lode build that exposes the API 15 `codeMirror.codeFences` hook for the expanded features. Use closed fences with one of these language labels.

| Language | Fence labels |
| --- | --- |
| JavaScript and JSX | `js`, `javascript`, `jsx` |
| TypeScript and TSX | `ts`, `typescript`, `tsx` |
| Python | `py`, `python` |
| Rust | `rs`, `rust` |

Fences inside blockquotes and lists work with the same commands. Each fence can contain up to 512 Ki UTF-16 code units.

## Vim motions and text objects

Turn on **Vim-style editing** in **Keyboard shortcuts**. Code motions work within the current fence. Markdown heading and section motions follow the headings in Lode’s note outline, including Setext headings.

| Keys | Target |
| --- | --- |
| `]m`, `[m` | Next or previous function start |
| `]F`, `[F` | Next or previous function end |
| `]h`, `[h` | Next or previous Markdown heading |
| `]H`, `[H` | Next or previous Markdown section end |
| `if`, `af` | Function body or whole function |
| `ia`, `aa` | Argument or parameter, optionally including a separator |
| `ic`, `ac` | Comment text or entire comment |
| `iC`, `aC` | Class body or whole class. In Rust, these target structs, enums, traits, and impl blocks. |
| `iK`, `aK` | Inner or outer syntax block |
| `iS`, `aS` | Markdown section body or whole section, including its subsections |

Use the objects with operators such as `daa`, `cif`, and `yaf`, or with characterwise or linewise Visual mode. Visual Block retains its rectangular selection when you invoke a text object. A count on a jump skips targets. A count on a scope object selects an enclosing scope, and a count on an argument object spans consecutive arguments.

A non-recursive mapping can name the motion or text object directly. For example, add `nnoremap Q ]F`, `vnoremap Q af`, or `onoremap Q if` under **Custom Vim bindings**. Your mappings take precedence over the plugin defaults.

## Editor commands

- **Toggle Code Outline** lists functions and classes across the active note’s supported fences. Select an entry to jump to it.
- **Jump to Function** opens a searchable list of functions in the active note.
- The breadcrumb above the editor shows the enclosing classes and functions at the cursor. Select a breadcrumb to jump to its declaration.
- **Toggle Function or Class Fold** folds or unfolds the enclosing definition. You can also use the editor’s folding gutter on declaration lines.
- **Expand Selection by Syntax** grows each editor selection to its next enclosing syntax node.

In the plugin’s settings, turn on **Show inline syntax errors** to show parser errors and missing syntax in supported fences. The setting is off by default.
Turn off **Show code breadcrumbs** to free up editor space, or **Show function and class fold controls** to hide the plugin’s gutter controls while keeping the fold command.

Cross-file definitions, references, and rename require language servers or a symbol index. Git hunk motions require a Git integration.

## Develop

Run `npm ci`, `npm test`, then `npm run build`. The package includes the Tree-sitter runtime and grammar licenses and is written to `dist/`.

For the focused integration check, set `LODE_TEST_CODE_NAVIGATION_PACKAGE` to the absolute path of the built `.lode-plugin` file, then run `node --test scripts/check-vim-code-navigation-browser.mjs` from the Lode repository.
