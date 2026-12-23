# Code Block Navigation

Jump between functions and select or edit a whole function in a Markdown code block using Vim mode. Code Block Navigation parses JavaScript, JSX, TypeScript, and TSX locally with bundled Tree-sitter grammars.

## Use it

Install and enable the plugin for your project on a desktop build of Lode with the API 15 code navigation hook. Grant **Trusted app access** and **Editor extensions**, then enable **Vim-style editing** in Keyboard Shortcuts. Open a note in Source or Live Preview and put the cursor inside a fenced block labeled `js`, `javascript`, `jsx`, `ts`, `typescript`, or `tsx`.

| Keys | What happens |
| --- | --- |
| `]m`, `[m` | Jump to the next or previous function in the current block. Use a count such as `2]m` to skip one. |
| `vif` | Select the inside of the enclosing function. |
| `vaf` | Select the enclosing function with its declaration. |
| `dif`, `cif`, `yaf` | Delete or change the function body, or yank the entire function. Use Vim undo to revert an edit. |

Function declarations, methods, and arrow functions are supported. The inside of a braced function excludes the braces. For an expression-bodied arrow function it selects the expression. The outer selection includes an enclosing export or a standalone variable declaration where applicable. A text-object count selects an enclosing function level when one exists.

This first release works inside closed, top-level fences up to 64 Ki UTF-16 code units. The plugin parses a block when a motion requests it, reuses results for unchanged text, and skips functions with syntax errors. Function text objects work in characterwise Visual and operator-pending modes. Code stays in the editor and parsing works offline.

## Further Vim work

- Expand language support with grammars and function rules for Python, Rust, and other requested languages. Add tests for each language’s definitions, methods, and malformed code.
- Add argument, comment, class, and block text objects, function-end motions, and syntax-node selection expansion. Support nested Markdown fences and larger blocks with safe offset mapping and incremental parsing.
- Extend the host’s Vim binding API so users can target plugin motions from non-recursive mappings. Add explicit coverage for dot-repeat, macros, Visual Line and Block composition, and multicursor behavior.
- Add definition, references, rename, and diagnostics via language servers or a symbol index. Add Git hunk motions through Git integration. Markdown heading and section motions can use Lode’s Markdown parser.
- Compare behavior against Zed’s Vim command list. Editor-wide key handling, registers, commands, and editor integration remain host work. [Zed Vim documentation](https://zed.dev/docs/vim)

## Other features the parser could support

- A code outline listing functions and methods in the active note, with jump-to-symbol actions in the palette.
- A breadcrumb showing the enclosing class or function, plus structural selection and scope highlighting.
- Folding individual functions or classes, and selecting or copying a complete function from the context menu with Vim mode off.
- Syntax-error markers for supported fences. Type diagnostics, code actions, and cross-file refactors would use additional language tooling.

## Develop

Run `npm ci`, `npm test`, then `npm run build`. The build bundles the MIT-licensed [Tree-sitter runtime](https://github.com/tree-sitter/tree-sitter), [JavaScript grammar](https://github.com/tree-sitter/tree-sitter-javascript), and [TypeScript and TSX grammars](https://github.com/tree-sitter/tree-sitter-typescript) with their license notices. The package and generated catalog entry are written to `dist/`.

For the focused integration check, set `LODE_TEST_CODE_NAVIGATION_PACKAGE` to the absolute path of the built `.lode-plugin` file, then run `node --test scripts/check-vim-code-navigation-browser.mjs` from the Lode repository.
