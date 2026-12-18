# Build Assets

This directory contains packaging and installer assets for electron-builder.

## Application Icon

To configure a custom application icon:
1. Place a multi-resolution `.ico` file (including 16x16, 32x32, 48x48, 64x64, 128x128, and 256x256 layers) at `build/icon.ico`.
2. When present, `electron-builder` will automatically incorporate this icon into the Windows executable and NSIS installer.
3. If `build/icon.ico` is absent, default fallback Electron assets are used.
