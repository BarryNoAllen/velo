# Velo - Quick App UX Tools

VS Code extension for Quick App (快应用) .ux file development, providing syntax highlighting, code completion, diagnostics, and more.

## Features

- Syntax highlighting for .ux files
- Code completion for Quick App components
- Hover information for components
- Diagnostics for system features
- Code folding
- Document symbols

## Development

```bash
npm install
npm run compile
```

Press F5 to run the extension in a new VS Code window.

## Project Structure

```
velo/
├── .vscode/                    # VS Code debug configuration
├── src/                        # Source code
│   ├── main.ts                 # Extension entry point
│   ├── extension.ts            # Extension activation logic
│   ├── client/                 # LSP client
│   ├── server/                 # LSP server
│   │   ├── handlers/           # LSP capability handlers
│   │   ├── providers/          # Language feature providers
│   │   ├── parser/             # .ux file parser
│   │   └── utils/              # Utility functions
│   ├── shared/                 # Shared types
│   └── config/                 # Configuration files
├── syntaxes/                   # TextMate grammar
├── languages/                  # Language configuration
└── test/                       # Tests
```
