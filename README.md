# Markdown Notes

A markdown notes editor that will run anywhere, with end-to-end encrypted storage.

## Roadmap

1. **Web app** (current) — editor, live preview, nested folders. Notes are stored in browser `localStorage`, unencrypted.
2. **Accounts and encryption** — login, with everything in the database encrypted so only the signed-in user can read it.
3. **Universal install** — installable on desktop and mobile.

## Development

```powershell
npm install
npm run dev     # http://localhost:5173
npm run build   # type-check and production build
npm run lint
```

## Layout

| Path | Purpose |
|------|---------|
| `src/App.tsx` | App state and note/folder operations |
| `src/components/` | Sidebar, editor, and small shared UI pieces |
| `src/noteText.ts` | Title and preview derived from note content |
| `src/folderTree.ts` | Folder hierarchy queries |
| `src/markdownCommands.ts` | Toolbar formatting commands |
| `src/storage.ts` | `localStorage`-backed state hooks |
