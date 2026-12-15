import 'package:flutter_secure_storage/flutter_secure_storage.dart';

class SecureTokenStorage {
  static const _kAccessToken = 'dp_access_token';
  static const _kRefreshToken = 'dp_refresh_token';
  static const _kUserId = 'dp_user_id';
  static const _kOnboardingCompleted = 'dp_onboarding_completed';

  final FlutterSecureStorage _storage = const FlutterSecureStorage(
    aOptions: AndroidOptions(encryptedSharedPreferences: true),
  );

  // In-memory cache ensures tokens are always available immediately on Windows/Android
  String? _memAccessToken;
  String? _memRefreshToken;
  String? _memUserId;
  bool? _memOnboardingCompleted;

  Future<void> saveSession({
    required String accessToken,
    required String refreshToken,
    required String userId,
    required bool onboardingCompleted,
  }) async {
    _memAccessToken = accessToken;
    _memRefreshToken = refreshToken;
    _memUserId = userId;
    _memOnboardingCompleted = onboardingCompleted;

    try {
      await Future.wait([
        _storage.write(key: _kAccessToken, value: accessToken),
        _storage.write(key: _kRefreshToken, value: refreshToken),
        _storage.write(key: _kUserId, value: userId),
        _storage.write(
          key: _kOnboardingCompleted,
          value: onboardingCompleted ? '1' : '0',
        ),
      ]);
    } catch (_) {
      // Keep in-memory session active if OS credential store fails
    }
  }

  Future<String?> getAccessToken() async {
    if (_memAccessToken != null && _memAccessToken!.isNotEmpty) {
      return _memAccessToken;
    }
    try {
      _memAccessToken = await _storage.read(key: _kAccessToken);
    } catch (_) {}
    return _memAccessToken;
  }

  Future<String?> getRefreshToken() async {
    if (_memRefreshToken != null && _memRefreshToken!.isNotEmpty) {
      return _memRefreshToken;
    }
    try {
      _memRefreshToken = await _storage.read(key: _kRefreshToken);
    } catch (_) {}
    return _memRefreshToken;
  }

  Future<String?> getUserId() async {
    if (_memUserId != null && _memUserId!.isNotEmpty) {
      return _memUserId;
    }
    try {
      _memUserId = await _storage.read(key: _kUserId);
    } catch (_) {}
    return _memUserId;
  }

  Future<bool> getOnboardingCompleted() async {
    if (_memOnboardingCompleted != null) return _memOnboardingCompleted!;
    try {
      final val = await _storage.read(key: _kOnboardingCompleted);
      _memOnboardingCompleted = val == '1';
      return _memOnboardingCompleted!;
    } catch (_) {
      return false;
    }
  }

  Future<void> setOnboardingCompleted(bool completed) async {
    _memOnboardingCompleted = completed;
    try {
      await _storage.write(
        key: _kOnboardingCompleted,
        value: completed ? '1' : '0',
      );
    } catch (_) {}
  }

  Future<void> clearAll() async {
    _memAccessToken = null;
    _memRefreshToken = null;
    _memUserId = null;
    _memOnboardingCompleted = null;
    try {
      await _storage.deleteAll();
    } catch (_) {}
  }
}
