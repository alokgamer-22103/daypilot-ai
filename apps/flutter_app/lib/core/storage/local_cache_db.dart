import 'dart:convert';
import 'dart:io';
import 'package:path/path.dart' as p;
import 'package:path_provider/path_provider.dart';
import 'package:sqflite/sqflite.dart';
import 'package:sqflite_common_ffi/sqflite_ffi.dart';

class LocalCacheDb {
  Database? _db;

  Future<Database> get database async {
    if (_db != null) return _db!;

    if (Platform.isWindows || Platform.isLinux || Platform.isMacOS) {
      sqfliteFfiInit();
      databaseFactory = databaseFactoryFfi;
    }

    final dir = await getApplicationSupportDirectory();
    final dbPath = p.join(dir.path, 'daypilot_cache.db');

    _db = await openDatabase(
      dbPath,
      version: 1,
      onCreate: (db, version) async {
        await db.execute('''
          CREATE TABLE kv_cache (
            cache_key TEXT PRIMARY KEY,
            json_value TEXT NOT NULL,
            updated_at TEXT NOT NULL
          )
        ''');
        await db.execute('''
          CREATE TABLE offline_tasks (
            id TEXT PRIMARY KEY,
            local_date TEXT NOT NULL,
            json_value TEXT NOT NULL,
            version INTEGER NOT NULL DEFAULT 1,
            updated_at TEXT NOT NULL
          )
        ''');
        await db.execute('''
          CREATE TABLE sync_queue (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            method TEXT NOT NULL,
            path TEXT NOT NULL,
            body_json TEXT,
            client_sync_id TEXT,
            created_at TEXT NOT NULL
          )
        ''');
      },
    );
    return _db!;
  }

  Future<void> putCache(String key, Map<String, dynamic> value) async {
    final db = await database;
    await db.insert(
      'kv_cache',
      {
        'cache_key': key,
        'json_value': jsonEncode(value),
        'updated_at': DateTime.now().toUtc().toIso8601String(),
      },
      conflictAlgorithm: ConflictAlgorithm.replace,
    );
  }

  Future<Map<String, dynamic>?> getCache(String key) async {
    final db = await database;
    final rows = await db.query(
      'kv_cache',
      where: 'cache_key = ?',
      whereArgs: [key],
      limit: 1,
    );
    if (rows.isEmpty) return null;
    return jsonDecode(rows.first['json_value'] as String) as Map<String, dynamic>;
  }

  Future<void> cacheTasksForDate(
      String localDate, List<Map<String, dynamic>> tasks) async {
    final db = await database;
    final batch = db.batch();
    batch.delete('offline_tasks', where: 'local_date = ?', whereArgs: [localDate]);
    for (final t in tasks) {
      batch.insert(
        'offline_tasks',
        {
          'id': t['id'] as String,
          'local_date': localDate,
          'json_value': jsonEncode(t),
          'version': (t['version'] as int?) ?? 1,
          'updated_at': DateTime.now().toUtc().toIso8601String(),
        },
        conflictAlgorithm: ConflictAlgorithm.replace,
      );
    }
    await batch.commit(noResult: true);
  }

  Future<List<Map<String, dynamic>>> getCachedTasksForDate(
      String localDate) async {
    final db = await database;
    final rows = await db.query(
      'offline_tasks',
      where: 'local_date = ?',
      whereArgs: [localDate],
    );
    return rows
        .map((r) => jsonDecode(r['json_value'] as String) as Map<String, dynamic>)
        .toList();
  }

  Future<void> enqueueSync({
    required String method,
    required String path,
    Map<String, dynamic>? body,
    String? clientSyncId,
  }) async {
    final db = await database;
    await db.insert('sync_queue', {
      'method': method,
      'path': path,
      'body_json': body != null ? jsonEncode(body) : null,
      'client_sync_id': clientSyncId,
      'created_at': DateTime.now().toUtc().toIso8601String(),
    });
  }

  Future<List<Map<String, dynamic>>> getPendingSyncQueue() async {
    final db = await database;
    return db.query('sync_queue', orderBy: 'id ASC');
  }

  Future<void> removeSyncItem(int id) async {
    final db = await database;
    await db.delete('sync_queue', where: 'id = ?', whereArgs: [id]);
  }

  Future<void> clearAll() async {
    final db = await database;
    await db.delete('kv_cache');
    await db.delete('offline_tasks');
    await db.delete('sync_queue');
  }
}
