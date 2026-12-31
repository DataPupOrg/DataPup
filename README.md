<p align="center">
  <img src="docs/images/banner.png" alt="DataPup, the database client that doesn't bite" width="100%">
</p>

DataPup is a free, open source desktop app for exploring databases on macOS, Windows and Linux. Ask Biscuit, the built-in assistant, a question in plain words. It looks up your tables and writes the SQL, and you decide when to run it.

[Website](https://datapuporg.github.io) · [Discord](https://discord.gg/39Jg7sW2) · [Report a bug](https://github.com/DataPupOrg/DataPup/issues)

![A SQLite database open in DataPup, with a question to Biscuit, the SQL it wrote and the results](docs/images/app.png)

<sub>Sample data, with a scripted answer from Biscuit.</sub>

## Install

Download the installer for macOS, Windows or Linux from the [latest release](https://github.com/DataPupOrg/DataPup/releases/latest). The installers are not signed yet, so your system shows a warning the first time. The release notes explain how to open DataPup.

The quickest thing to try is a local file: choose **New connection**, pick SQLite, and browse to any `.db` file.

## Databases

| Database   | Connects to |
| ---------- | ----------- |
| PostgreSQL | Server      |
| MySQL      | Server      |
| MariaDB    | Server      |
| ClickHouse | Server      |
| SQLite     | Local file  |
| DuckDB     | Local file  |

## What it does

- **Ask in plain words.** Biscuit shows what it looked up and writes a query. If the query fails, it offers a fix.
- **Write SQL.** Tabs, and autocomplete that knows your tables and columns.
- **Browse and edit.** Filter, sort and page through tables, and change rows in place.
- **Keep your work.** Query history, saved queries, and export to CSV or JSON, with no row limit.
- **Stay safe.** Read-only connections refuse writes.
- **Make it yours.** Eight themes, and a switch that turns Biscuit into a plain assistant.

![The products table of a bakery in the dark theme, next to the chat with Biscuit](docs/images/table-dark.png)

## AI and your data

The assistant is optional and uses your own API key for OpenAI, Claude, Gemini, OpenRouter, TrustedRouter or AI API (aiapi.network). When you ask a question, the provider you chose receives your conversation and the names and types of your tables and columns.

Row sharing is off by default. If you turn it on under the message box, the provider can also receive sample rows and the first 20 rows of a query you run from the chat.

Saved passwords and API keys are encrypted with your system's keychain where one is available. See [docs/SECURITY.md](docs/SECURITY.md) for details.

## Run from source

You need Git and [Node.js](https://nodejs.org) 22.12 or newer.

```bash
git clone https://github.com/DataPupOrg/DataPup.git
cd DataPup
npm install
npm run dev
```

## Contributing

Bug reports, ideas and pull requests are welcome. Start with the [contributing guide](CONTRIBUTING.md) and the [architecture notes](docs/ARCHITECTURE.md).

```bash
npm test
npm run typecheck
npm run lint
npm run dist   # build an installer for your system
```

## License

[MIT](LICENSE)
