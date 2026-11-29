# Contributing

Thanks for helping with Pixpaw. Bug reports, pet packs and pull requests are all welcome.

## Setup

```bash
npm install
npm start
pip install numpy pillow pytest   # only for the Python tests
```

## Before you open a pull request

```bash
npm test
pytest test
npm run lint
```

GitHub Actions runs the same checks on Windows and Linux for every push and pull request.

## Ground rules

- Keep the pet pack format (`manifest.json` plus `sheet.png`) and the Cloudflare request format as they are. Other people's packs and keys depend on them.
- Windows is the main platform. Use `path.join` for paths and pass arguments to `spawn` as an array, never as one shell string.
- Avoid new dependencies, and native modules in particular. The image code is plain JavaScript on purpose.
- The animation rows, quality levels and prompts live in `ai/rows.json`. Change them there so the JavaScript and Python pipelines stay the same.
- Tests draw their photos in code. Don't commit photos, generated pets, keys or tokens.
- Keep pull requests small, one change each, and say what a user would notice.
