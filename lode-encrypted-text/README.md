# Encrypted Text

Desktop and mobile, plugin API 15 with trusted editor capture. Select a passage in Source or Live Preview and run **Encrypt or reveal selected text** from the command palette or editor menu. Put the cursor on the lock marker and run the same command to reveal, edit or explicitly restore plaintext. Close discards edits. The reveal dialog closes after five minutes without input.

The plugin needs trusted UI access and editor read/write for a single undoable marker and footer transaction. It makes no network requests. Keep the entire Markdown file, including HTML comments. Moving a marker alone, duplicating it or stripping comments can prevent recovery. Select complete Markdown constructs to avoid breaking formatting. A viewer may show raw comments.

## Choosing protection

- Standard: a unique long random passphrase, Argon2id v19, 64 MiB, 3 passes.
- High: 128 MiB, 4 passes. More costly per guess, with a longer pause and higher peak memory.
- Random key: save the generated Base64 key separately before encrypting. Uses 256 random bits directly, avoiding password guessing and derivation delays. This is symmetric post-quantum protection, not ML-KEM or a public-key exchange. All profiles use AES-256-GCM.

No recovery service. A compromised device or trusted plugin can read the dialog. Earlier saves, undo, history, backups and indexes may still contain the original text. The surrounding note, approximate length, number and positions of passages remain public. Authentication protects each payload, not its placement, deletion or the authorship of the document.

## Share with recipients

1. Each person runs **Manage encryption keys and recipients** → **Create my key pair** → **Generate keys**. Save the private key in a password manager. Confirm and share only the public `age1…` address. Existing age users can paste their public address and mark it as their own.
2. Verify each address with its owner through a trusted channel. Paste it with a name and choose **Save and select address**. Only names and public addresses are saved locally per project. Forgetting an address does not revoke access to previously sent copies.
3. Select text → **Encrypt or reveal selected text** → **Recipients**. Check everyone who should have access. Your own saved addresses start checked. Send the entire Markdown file. Classic X25519 is the default. For hybrid post-quantum sharing, everyone must use a hybrid address. Uncheck incompatible addresses.
4. The recipient places the cursor on the lock, runs the same command and enters their private key. Reveal is read-only because age does not disclose the original recipient list. Restoring plaintext writes it to the note. Anyone with a public key can send a message; this does not authenticate the sender.

## Format v1

Each `🔒 [Encrypted text]<!-- lode:ref:ID -->` references one `<!-- lode:encrypted:v1:ID:MODE:DATA -->` appended after a blank line. ID is a lowercase UUIDv4 without hyphens. MODE is `standard`, `high` or `key`. DATA is standard Base64 of salt (16 bytes), IV (12 bytes), encrypted UTF-8 and GCM tag (16 bytes). AAD is the UTF-8 string `lode:encrypted:v1:ID:MODE`. Passwords are UTF-8 without normalization, Argon2id parallelism 1, output 32 bytes. Key mode ignores the salt. Each save generates fresh salt and IV.

For `MODE=age` the entire DATA field instead contains a Base64-encoded binary age file. Decode to a file and use a compatible `age -d -i identity.txt message.age` outside Lode. The first decrypted line is `lode:encrypted:v1:ID:age`, followed by LF and the original text.

Run `npm ci`, `npm test`, `npm run build`. With a sibling Lode checkout, installed dependencies and Edge, run `node smoke.mjs` for desktop and touch viewport checks using the Lode editor and trusted manager with simulated native activation, permissions and modal host. Install WebKit from the Lode checkout with `node node_modules/playwright-core/cli.js install webkit`, then run `node smoke.mjs --webkit` from this folder to pass the same encrypted note between Chromium and WebKit.
