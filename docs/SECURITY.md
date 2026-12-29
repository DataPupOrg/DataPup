# Security

## Saved passwords and API keys

DataPup encrypts database passwords and AI provider API keys before it writes them to disk.

- **macOS, Windows, and Linux with a keyring:** the encryption key is kept by the system: Keychain, DPAPI, or the Secret Service or KWallet.
- **Linux without a keyring:** DataPup creates a random key on first use and stores it in `local.key` in your user folder, readable only by your account. Anyone who can read that folder can also read the saved passwords, so install a keyring if you can. The connection form tells you when this applies.

Passwords saved by older releases are encrypted again when the app starts. The same happens when a keyring becomes available later.

Saved passwords and API keys stay in the main process. The window can ask to connect with a saved connection, but it cannot read the password.

Hosts, ports, database names and usernames are not encrypted. The files are in the app's data folder:

- macOS: `~/Library/Application Support/<app name>/`
- Windows: `%APPDATA%\<app name>\`
- Linux: `~/.config/<app name>/`

## Connections

- With a secure connection, DataPup checks the server's certificate and host name. You can turn this check off for a single connection, for example for a self-signed certificate. The traffic is then still encrypted, but someone who controls the network could pose as the server.
- MySQL 8 logins without TLS need a public key from the server. DataPup only accepts that key from a server on your own computer, because someone on the network could swap it. Use a secure connection for other servers.
- Read-only connections are enforced by the database server as well as by the app.

## App window

- The window only shows the app. Web links open in the default browser and other link types are ignored.
- A content security policy blocks remote scripts and images. The SQL editor is bundled with the app.

## Update check

DataPup asks GitHub for its latest release when it opens, and once a day while it stays open. The request names the app but not your version, your databases or you. GitHub sees your IP address, as with any website. To turn this off, choose the version number on the start screen and untick "Check automatically".

DataPup does not download or install anything by itself. The Download button opens the installer in your browser.

## AI assistant

- The AI provider sees table and column names. It only gets rows when row sharing is on, which is off by default: sample rows it asks for, and the first 20 rows of a query you run from the chat.
- The assistant can list and describe tables, sample rows and explain queries. Explaining a `SELECT` on PostgreSQL runs it in a read-only transaction. The user starts every other generated query.

## Reporting a vulnerability

Please do not open a public issue. Email security@datapup.dev with the steps to reproduce it, and allow time for a fix before you publish details.
