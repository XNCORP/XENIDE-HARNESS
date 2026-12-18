# Development Guide

This guide covers building, testing, and debugging XENIDE across Visual Studio Code and terminal environments.

---

## 1. Prerequisites & Environment

- **Node.js**: Node 22 (`22.x` recommended, engines `>=20 <25`).
- **Package Manager**: `npm` (v10+).
- **Environment Diagnostics**: Run the health check:
  ```bash
  npm run doctor
  ```

---

## 2. Opening in Visual Studio Code

1. Open repository folder in VS Code (`code .`).
2. Recommended extensions will prompt automatically (ESLint, Prettier, Tailwind CSS).
3. **Debugging**:
   - Press `F5` or select **Debug Electron: Main** from the Run & Debug view.
   - Pre-launch task builds `dist-electron/main.js` and attaches the Node.js inspector.
   - **Attach to Renderer**: Select **Attach to Renderer** to inspect the UI process on port 9222.
4. **Tasks**:
   - Access via `Terminal > Run Task...`: `build`, `test`, `lint`, `doctor`.

---

## 3. Development CLI Commands

| Command | Purpose |
| :--- | :--- |
| `npm start` | Prestarts and launches the compiled Electron application |
| `npm run electron:dev` | Launches Vite HMR renderer alongside Electron in development mode |
| `npm test` | Runs the Vitest unit, contract, and Playwright integration suite |
| `npm run lint` | Runs TypeScript typechecks (`tsc`) and ESLint validation |
| `npm run build` | Builds Monaco, Vite frontend, and Electron TypeScript into `dist/` and `dist-electron/` |
| `npm run electron:build` | Compiles project and packages Windows installer / portable executable |
| `npm run doctor` | Performs cross-platform system, Node.js, and dependency diagnostics |
