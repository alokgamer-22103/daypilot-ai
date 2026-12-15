import 'package:flutter_secure_storage/flutter_secure_storage.dart';

class SecureTokenStorage {
  static const _kAccessToken = 'dp_access_token';
  static const _kRefreshToken = 'dp_refresh_token';
  static const _kUserId = 'dp_user_id';
  static const _kOnboardingCompleted = 'dp_onboarding_completed';

  final FlutterSecureStorage _storage = const FlutterSecureStorage(
    aOptions: AndroidOptions(encryptedSharedPreferences: true),
  );

  Future<void> saveSession({
    required String accessToken,
    required String refreshToken,
    required String userId,
    required bool onboardingCompleted,
  }) async {
    await Future.wait([
      _storage.write(key: _kAccessToken, value: accessToken),
      _storage.write(key: _kRefreshToken, value: refreshToken),
      _storage.write(key: _kUserId, value: userId),
      _storage.write(
        key: _kOnboardingCompleted,
        value: onboardingCompleted ? '1' : '0',
      ),
    ]);
  }

  Future<String?> getAccessToken() => _storage.read(key: _kAccessToken);
  Future<String?> getRefreshToken() => _storage.read(key: _kRefreshToken);
  Future<String?> getUserId() => _storage.read(key: _kUserId);

  Future<bool> getOnboardingCompleted() async {
    final val = await _storage.read(key: _kOnboardingCompleted);
    return val == '1';
  }

  Future<void> setOnboardingCompleted(bool completed) => _storage.write(
        key: _kOnboardingCompleted,
        value: completed ? '1' : '0',
      );

  Future<void> clearAll() => _storage.deleteAll();
}
