import 'dart:convert';
import 'package:connectivity_plus/connectivity_plus.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'api_client.dart';
import '../storage/local_cache_db.dart';

enum SyncStatus { online, offline, syncing }

class SyncState {
  final SyncStatus status;
  final DateTime? lastSyncedAt;
  final int pendingCount;
  final String? lastError;

  const SyncState({
    required this.status,
    this.lastSyncedAt,
    this.pendingCount = 0,
    this.lastError,
  });

  SyncState copyWith({
    SyncStatus? status,
    DateTime? lastSyncedAt,
    int? pendingCount,
    String? lastError,
  }) {
    return SyncState(
      status: status ?? this.status,
      lastSyncedAt: lastSyncedAt ?? this.lastSyncedAt,
      pendingCount: pendingCount ?? this.pendingCount,
      lastError: lastError,
    );
  }
}

class SyncNotifier extends StateNotifier<SyncState> {
  final ApiClient api;
  final LocalCacheDb cache;

  SyncNotifier({required this.api, required this.cache})
      : super(const SyncState(status: SyncStatus.online)) {
    _init();
  }

  void _init() {
    Connectivity().onConnectivityChanged.listen((results) {
      final isOffline =
          results.isEmpty || results.every((r) => r == ConnectivityResult.none);
      if (isOffline) {
        state = state.copyWith(status: SyncStatus.offline);
      } else {
        flushQueue();
      }
    });
  }

  Future<void> refreshPendingCount() async {
    final queue = await cache.getPendingSyncQueue();
    state = state.copyWith(pendingCount: queue.length);
  }

  Future<void> flushQueue() async {
    final queue = await cache.getPendingSyncQueue();
    if (queue.isEmpty) {
      state = state.copyWith(
        status: SyncStatus.online,
        pendingCount: 0,
        lastSyncedAt: DateTime.now(),
      );
      return;
    }

    state = state.copyWith(status: SyncStatus.syncing, pendingCount: queue.length);

    for (final item in queue) {
      final id = item['id'] as int;
      final method = item['method'] as String;
      final path = item['path'] as String;
      final bodyStr = item['body_json'] as String?;
      final body = bodyStr != null ? jsonDecode(bodyStr) : null;

      try {
        if (method == 'POST') {
          await api.dio.post(path, data: body);
        } else if (method == 'PATCH') {
          await api.dio.patch(path, data: body);
        } else if (method == 'DELETE') {
          await api.dio.delete(path);
        }
        await cache.removeSyncItem(id);
      } catch (e) {
        final parsed = api.parseError(e);
        if (parsed.statusCode == 409) {
          // Conflict: do not silently overwrite newer server data; drop stale item and surface notice
          await cache.removeSyncItem(id);
          state = state.copyWith(
            lastError: 'Sync conflict resolved in favor of newer server version.',
          );
        } else if (parsed.code == 'OFFLINE') {
          state = state.copyWith(status: SyncStatus.offline);
          return;
        }
      }
    }

    final remaining = await cache.getPendingSyncQueue();
    state = state.copyWith(
      status: SyncStatus.online,
      pendingCount: remaining.length,
      lastSyncedAt: DateTime.now(),
    );
  }
}

final syncProvider = StateNotifierProvider<SyncNotifier, SyncState>((ref) {
  return SyncNotifier(
    api: ref.watch(apiClientProvider),
    cache: ref.watch(localCacheProvider),
  );
});
