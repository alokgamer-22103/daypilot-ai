import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../config/app_config.dart';
import '../storage/secure_token_storage.dart';
import '../storage/local_cache_db.dart';

final tokenStorageProvider = Provider((ref) => SecureTokenStorage());
final localCacheProvider = Provider((ref) => LocalCacheDb());

class ApiException implements Exception {
  final int statusCode;
  final String code;
  final String message;

  ApiException({
    required this.statusCode,
    required this.code,
    required this.message,
  });

  @override
  String toString() => message;
}

class ApiClient {
  final Dio dio;
  final SecureTokenStorage tokenStorage;
  bool _isRefreshing = false;

  ApiClient({required this.tokenStorage})
      : dio = Dio(
          BaseOptions(
            baseUrl: AppConfig.apiBaseUrl,
            connectTimeout: const Duration(seconds: 12),
            receiveTimeout: const Duration(seconds: 25),
            headers: {'Content-Type': 'application/json'},
          ),
        ) {
    dio.interceptors.add(
      InterceptorsWrapper(
        onRequest: (options, handler) async {
          final token = await tokenStorage.getAccessToken();
          if (token != null && token.isNotEmpty) {
            options.headers['Authorization'] = 'Bearer $token';
          }
          handler.next(options);
        },
        onError: (err, handler) async {
          if (err.response?.statusCode == 401 &&
              !_isRefreshing &&
              !err.requestOptions.path.startsWith('/auth/')) {
            _isRefreshing = true;
            try {
              final refreshToken = await tokenStorage.getRefreshToken();
              if (refreshToken != null) {
                final refreshRes = await Dio(
                  BaseOptions(baseUrl: AppConfig.apiBaseUrl),
                ).post('/auth/refresh', data: {'refreshToken': refreshToken});
                final newAccess = refreshRes.data['accessToken'] as String;
                final newRefresh = refreshRes.data['refreshToken'] as String;
                final userId = (await tokenStorage.getUserId()) ?? '';
                final onboarded = await tokenStorage.getOnboardingCompleted();
                await tokenStorage.saveSession(
                  accessToken: newAccess,
                  refreshToken: newRefresh,
                  userId: userId,
                  onboardingCompleted: onboarded,
                );
                err.requestOptions.headers['Authorization'] =
                    'Bearer $newAccess';
                final retry = await dio.fetch(err.requestOptions);
                _isRefreshing = false;
                return handler.resolve(retry);
              }
            } catch (_) {
              await tokenStorage.clearAll();
            } finally {
              _isRefreshing = false;
            }
          }
          handler.next(err);
        },
      ),
    );
  }

  ApiException parseError(Object error) {
    if (error is DioException) {
      final data = error.response?.data;
      if (data is Map && data['error'] is Map) {
        final errMap = data['error'] as Map;
        return ApiException(
          statusCode: error.response?.statusCode ?? 500,
          code: (errMap['code'] as String?) ?? 'API_ERROR',
          message: (errMap['message'] as String?) ?? 'Request failed.',
        );
      }
      if (error.type == DioExceptionType.connectionError ||
          error.type == DioExceptionType.connectionTimeout) {
        return ApiException(
          statusCode: 0,
          code: 'OFFLINE',
          message: 'No internet connection. Changes will sync when online.',
        );
      }
      return ApiException(
        statusCode: error.response?.statusCode ?? 500,
        code: 'NETWORK_ERROR',
        message: error.message ?? 'Network error occurred.',
      );
    }
    return ApiException(
      statusCode: 500,
      code: 'UNKNOWN_ERROR',
      message: error.toString(),
    );
  }
}

final apiClientProvider = Provider<ApiClient>((ref) {
  return ApiClient(tokenStorage: ref.watch(tokenStorageProvider));
});
