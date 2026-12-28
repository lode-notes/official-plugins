# Project Terminal

Install Project Terminal from **Settings → Official plugins → Browse official** in a compatible Lode Desktop release. Enable it for the open project, then choose **Open Project Terminal** from the command palette. Lode asks before starting a shell. The shell runs in the project folder with the same permissions as Lode, and works offline after installation.

In Lode versions with **Open Terminal Here**, choose it from the command palette to start in the current note's folder, or right-click a note, note tab, or project folder to use that location.

On a Lode build with terminal display settings support, open the plugin's settings to change the font size, scrollback limit, or cursor blink. Changes apply to the next terminal session.

The desktop host renders the terminal with xterm.js. This package supplies the MIT-licensed native helper for Windows x64, Linux x64 and ARM64, and Intel and Apple silicon Macs. Windows starts Windows PowerShell without a profile. Linux and macOS use the user’s configured shell.

## Build and test

```sh
cargo build --manifest-path native/Cargo.toml --release --locked
npm test
```

The test starts the helper in a temporary project and checks terminal input, output, resizing, and shutdown. The helper accepts initial columns and rows as arguments. Its standard output carries raw terminal bytes. Its standard input carries `w` followed by a little-endian `u32` byte length and that many bytes, or `r` followed by little-endian `u16` values for columns and rows. Closing standard input ends the session.

The official plugin workflow builds the platform helpers and passes their directory to `npm run build -- helpers`. The packager compresses each helper with Brotli. The catalog checksum covers the package and its helpers.
