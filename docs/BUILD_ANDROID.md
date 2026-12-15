# Build & Sign for Android

## Prerequisites
```bash
cd daypilot-ai/apps/flutter_app
flutter doctor
flutter pub get
```

## Debug Run
```bash
flutter run --dart-define=API_BASE_URL=https://your-worker.workers.dev --dart-define=GOOGLE_CLIENT_ID=your-id
```

## Release APK & App Bundle
```bash
flutter build apk --release --dart-define=API_BASE_URL=https://your-worker.workers.dev
flutter build appbundle --release --dart-define=API_BASE_URL=https://your-worker.workers.dev
```

## Signing Configuration
1. Generate a keystore locally (never commit `.jks`, `.keystore`, or `key.properties` to Git):
   ```bash
   keytool -genkey -v -keystore daypilot-upload-key.jks -keyalg RSA -keysize 2048 -validity 10000 -alias upload
   ```
2. Create `android/key.properties` with `storePassword`, `keyPassword`, `keyAlias`, and `storeFile`.
3. Reference `key.properties` in `android/app/build.gradle.kts` / `build.gradle` `signingConfigs.release`.
