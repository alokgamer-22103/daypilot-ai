# Build & Distribute for Windows Desktop

## Prerequisites
- Windows 10/11
- Visual Studio 2022 with "Desktop development with C++" workload
- Flutter stable SDK

## Commands
```bash
cd daypilot-ai/apps/flutter_app
flutter doctor
flutter pub get
flutter run -d windows --dart-define=API_BASE_URL=http://127.0.0.1:8787
flutter build windows --release --dart-define=API_BASE_URL=https://your-worker.workers.dev
```

## Distribution Requirements
- Output is located in `build/windows/x64/runner/Release/`.
- Bundle the entire `Release/` folder (executable, `flutter_windows.dll`, `data/`, and SQLite/plugin DLLs) or package it with Inno Setup / MSIX.
- Ensure Microsoft Visual C++ Redistributable (x64) is present on target machines.
