class AppConfig {
  static const String appName = 'DayPilot AI';
  static const String tagline = 'Your day, planned intelligently.';

  /// Override at build time with:
  /// --dart-define=API_BASE_URL=https://your-worker.your-subdomain.workers.dev
  static const String apiBaseUrl = String.fromEnvironment(
    'API_BASE_URL',
    defaultValue: 'http://127.0.0.1:8787',
  );

  /// Override at build time with:
  /// --dart-define=GOOGLE_CLIENT_ID=your-client-id.apps.googleusercontent.com
  static const String googleClientId = String.fromEnvironment(
    'GOOGLE_CLIENT_ID',
    defaultValue: '',
  );
}
