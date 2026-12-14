# Project Terminal

Install Project Terminal from **Settings → Official plugins → Browse official** in a compatible Lode Desktop release. Enable it for the open project, then choose **Open Project Terminal** from the command palette. Lode asks before starting a shell. The shell runs in the project folder with the same permissions as Lode, and works offline after installation.

The desktop host renders the terminal with xterm.js. This package supplies the MIT-licensed native helper for Windows x64, Linux x64 and ARM64, and Intel and Apple silicon Macs. Windows starts Windows PowerShell without a profile. Linux and macOS use the user’s configured shell.

## Build and test

```sh
cargo build --release --locked
npm test
```

The test starts the helper in a temporary project and checks terminal input, output, resizing, and shutdown. The helper accepts initial columns and rows as arguments. Its standard output carries raw terminal bytes. Its standard input carries `w` followed by a little-endian `u32` byte length and that many bytes, or `r` followed by little-endian `u16` values for columns and rows. Closing standard input ends the session.

The release workflow builds and tests each helper, then passes their directory to `node build.mjs helpers`. The packager compresses each helper with Brotli. The official catalog checksum covers the package and its helpers. Add the released catalog entry when a compatible Lode Desktop release is available.
