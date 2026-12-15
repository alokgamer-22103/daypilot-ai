import 'dart:convert';
import 'dart:io';
import 'dart:math';
import 'package:crypto/crypto.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:google_sign_in/google_sign_in.dart';
import 'package:url_launcher/url_launcher.dart';
import '../../core/config/app_config.dart';
import '../../core/network/api_client.dart';
import '../../core/storage/local_cache_db.dart';
import '../../core/storage/secure_token_storage.dart';

enum AuthStatus { unknown, unauthenticated, authenticated }

class AuthUser {
  final String id;
  final String email;
  final String name;
  final String timezone;
  final bool onboardingCompleted;

  const AuthUser({
    required this.id,
    required this.email,
    required this.name,
    required this.timezone,
    required this.onboardingCompleted,
  });

  factory AuthUser.fromJson(Map<String, dynamic> json) {
    return AuthUser(
      id: (json['id'] as String?) ?? '',
      email: (json['email'] as String?) ?? '',
      name: (json['name'] as String?) ?? 'DayPilot User',
      timezone: (json['timezone'] as String?) ?? 'UTC',
      onboardingCompleted: json['onboardingCompleted'] == true ||
          json['onboarding_completed'] == 1,
    );
  }
}

class AuthState {
  final AuthStatus status;
  final AuthUser? user;
  final bool isLoading;
  final String? error;

  const AuthState({
    this.status = AuthStatus.unknown,
    this.user,
    this.isLoading = false,
    this.error,
  });

  AuthState copyWith({
    AuthStatus? status,
    AuthUser? user,
    bool? isLoading,
    String? error,
  }) {
    return AuthState(
      status: status ?? this.status,
      user: user ?? this.user,
      isLoading: isLoading ?? this.isLoading,
      error: error,
    );
  }
}

class AuthNotifier extends StateNotifier<AuthState> {
  final ApiClient api;
  final SecureTokenStorage storage;
  final LocalCacheDb cache;

  AuthNotifier({
    required this.api,
    required this.storage,
    required this.cache,
  }) : super(const AuthState());

  Future<void> checkSession() async {
    final token = await storage.getAccessToken();
    if (token == null || token.isEmpty) {
      state = const AuthState(status: AuthStatus.unauthenticated);
      return;
    }

    try {
      final res = await api.dio.get('/profile');
      final profile = res.data['profile'] as Map<String, dynamic>;
      await cache.putCache('profile', profile);
      final user = AuthUser(
        id: profile['user_id'] as String,
        email: (profile['email'] as String?) ?? '',
        name: (profile['name'] as String?) ?? 'User',
        timezone: (profile['timezone'] as String?) ?? 'UTC',
        onboardingCompleted: profile['onboarding_completed'] == 1,
      );
      await storage.setOnboardingCompleted(user.onboardingCompleted);
      state = AuthState(status: AuthStatus.authenticated, user: user);
    } catch (e) {
      final parsed = api.parseError(e);
      if (parsed.code == 'OFFLINE') {
        final cached = await cache.getCache('profile');
        final onboarded = await storage.getOnboardingCompleted();
        if (cached != null) {
          state = AuthState(
            status: AuthStatus.authenticated,
            user: AuthUser(
              id: (cached['user_id'] as String?) ?? '',
              email: (cached['email'] as String?) ?? '',
              name: (cached['name'] as String?) ?? 'User',
              timezone: (cached['timezone'] as String?) ?? 'UTC',
              onboardingCompleted: onboarded,
            ),
          );
          return;
        }
      }
      await storage.clearAll();
      state = const AuthState(status: AuthStatus.unauthenticated);
    }
  }

  Future<bool> login({required String email, required String password}) async {
    state = state.copyWith(isLoading: true, error: null);
    try {
      final res = await api.dio.post('/auth/login', data: {
        'email': email.trim(),
        'password': password,
        'platform': Platform.isWindows ? 'windows' : 'android',
      });
      await _persistAuthResponse(res.data as Map<String, dynamic>);
      return true;
    } catch (e) {
      state = state.copyWith(isLoading: false, error: api.parseError(e).message);
      return false;
    }
  }

  Future<bool> register({
    required String name,
    required String email,
    required String password,
    required String timezone,
  }) async {
    state = state.copyWith(isLoading: true, error: null);
    try {
      final res = await api.dio.post('/auth/register', data: {
        'name': name.trim(),
        'email': email.trim(),
        'password': password,
        'timezone': timezone,
        'platform': Platform.isWindows ? 'windows' : 'android',
      });
      await _persistAuthResponse(res.data as Map<String, dynamic>);
      return true;
    } catch (e) {
      state = state.copyWith(isLoading: false, error: api.parseError(e).message);
      return false;
    }
  }

  Future<bool> continueWithGoogle() async {
    state = state.copyWith(isLoading: true, error: null);
    try {
      if (Platform.isAndroid) {
        final googleSignIn = GoogleSignIn(
          scopes: const ['email', 'profile', 'openid'],
          serverClientId:
              AppConfig.googleClientId.isNotEmpty ? AppConfig.googleClientId : null,
        );
        final account = await googleSignIn.signIn();
        if (account == null) {
          state = state.copyWith(isLoading: false);
          return false;
        }
        final auth = await account.authentication;
        if (auth.idToken == null) {
          state = state.copyWith(
            isLoading: false,
            error: 'Google did not return an ID token. Check GOOGLE_CLIENT_ID.',
          );
          return false;
        }
        final res = await api.dio.post('/auth/google', data: {
          'idToken': auth.idToken,
          'platform': 'android',
        });
        await _persistAuthResponse(res.data as Map<String, dynamic>);
        return true;
      } else {
        // Windows Desktop OAuth PKCE loopback flow
        if (AppConfig.googleClientId.isEmpty) {
          state = state.copyWith(
            isLoading: false,
            error:
                'Configure GOOGLE_CLIENT_ID via --dart-define to use Google Sign-In on Windows.',
          );
          return false;
        }
        final codeVerifier = _randomUrlSafe(64);
        final codeChallenge = base64UrlEncode(
          sha256.convert(utf8.encode(codeVerifier)).bytes,
        ).replaceAll('=', '');
        final oauthState = _randomUrlSafe(24);

        final server = await HttpServer.bind(InternetAddress.loopbackIPv4, 0);
        final redirectUri = 'http://127.0.0.1:${server.port}/callback';

        final authUrl = Uri.https('accounts.google.com', '/o/oauth2/v2/auth', {
          'client_id': AppConfig.googleClientId,
          'redirect_uri': redirectUri,
          'response_type': 'code',
          'scope': 'openid email profile',
          'code_challenge': codeChallenge,
          'code_challenge_method': 'S256',
          'state': oauthState,
          'prompt': 'select_account',
        });

        await launchUrl(authUrl, mode: LaunchMode.externalApplication);

        final request = await server.first.timeout(const Duration(minutes: 2));
        final returnedState = request.uri.queryParameters['state'];
        final code = request.uri.queryParameters['code'];

        request.response
          ..statusCode = 200
          ..headers.contentType = ContentType.html
          ..write(
            '<html><body><h2>Signed in to DayPilot AI</h2><p>You can close this window and return to the app.</p></body></html>',
          );
        await request.response.close();
        await server.close();

        if (code == null || returnedState != oauthState) {
          state = state.copyWith(
            isLoading: false,
            error: 'Google OAuth state verification failed.',
          );
          return false;
        }

        final res = await api.dio.post('/auth/google', data: {
          'code': code,
          'codeVerifier': codeVerifier,
          'redirectUri': redirectUri,
          'platform': 'windows',
        });
        await _persistAuthResponse(res.data as Map<String, dynamic>);
        return true;
      }
    } catch (e) {
      state = state.copyWith(isLoading: false, error: api.parseError(e).message);
      return false;
    }
  }

  Future<String?> forgotPassword(String email) async {
    try {
      final res = await api.dio
          .post('/auth/forgot-password', data: {'email': email.trim()});
      return res.data['message'] as String?;
    } catch (e) {
      return api.parseError(e).message;
    }
  }

  Future<void> markOnboardingComplete() async {
    await storage.setOnboardingCompleted(true);
    if (state.user != null) {
      state = state.copyWith(
        user: AuthUser(
          id: state.user!.id,
          email: state.user!.email,
          name: state.user!.name,
          timezone: state.user!.timezone,
          onboardingCompleted: true,
        ),
      );
    }
  }

  Future<void> logout({bool allDevices = false}) async {
    try {
      await api.dio.post('/auth/logout${allDevices ? '?all=true' : ''}');
    } catch (_) {}
    await storage.clearAll();
    await cache.clearAll();
    state = const AuthState(status: AuthStatus.unauthenticated);
  }

  Future<void> _persistAuthResponse(Map<String, dynamic> data) async {
    final user = AuthUser.fromJson(data['user'] as Map<String, dynamic>);
    await storage.saveSession(
      accessToken: data['accessToken'] as String,
      refreshToken: data['refreshToken'] as String,
      userId: user.id,
      onboardingCompleted: user.onboardingCompleted,
    );
    state = AuthState(
      status: AuthStatus.authenticated,
      user: user,
      isLoading: false,
    );
  }

  String _randomUrlSafe(int length) {
    const chars =
        'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~';
    final rnd = Random.secure();
    return List.generate(length, (_) => chars[rnd.nextInt(chars.length)]).join();
  }
}

final authProvider = StateNotifierProvider<AuthNotifier, AuthState>((ref) {
  return AuthNotifier(
    api: ref.watch(apiClientProvider),
    storage: ref.watch(tokenStorageProvider),
    cache: ref.watch(localCacheProvider),
  );
});
