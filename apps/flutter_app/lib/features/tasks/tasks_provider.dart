import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:intl/intl.dart';
import 'package:uuid/uuid.dart';
import '../../core/network/api_client.dart';
import '../../core/network/sync_service.dart';
import '../../core/storage/local_cache_db.dart';

class TaskItem {
  final String id;
  final String localDate;
  final String title;
  final String? description;
  final String category;
  final String? startTime;
  final String? endTime;
  final int durationMinutes;
  final String priority;
  final String status;
  final bool isBreakOrMeal;
  final int version;

  const TaskItem({
    required this.id,
    required this.localDate,
    required this.title,
    this.description,
    required this.category,
    this.startTime,
    this.endTime,
    required this.durationMinutes,
    required this.priority,
    required this.status,
    required this.isBreakOrMeal,
    required this.version,
  });

  factory TaskItem.fromJson(Map<String, dynamic> j) {
    return TaskItem(
      id: j['id'] as String,
      localDate: (j['local_date'] as String?) ??
          DateFormat('yyyy-MM-dd').format(DateTime.now()),
      title: j['title'] as String,
      description: j['description'] as String?,
      category: (j['category'] as String?) ?? 'personal',
      startTime: j['start_time'] as String?,
      endTime: j['end_time'] as String?,
      durationMinutes: (j['duration_minutes'] as int?) ?? 30,
      priority: (j['priority'] as String?) ?? 'medium',
      status: (j['status'] as String?) ?? 'pending',
      isBreakOrMeal: j['is_break_or_meal'] == 1 || j['is_break_or_meal'] == true,
      version: (j['version'] as int?) ?? 1,
    );
  }

  Map<String, dynamic> toJson() => {
        'id': id,
        'local_date': localDate,
        'title': title,
        'description': description,
        'category': category,
        'start_time': startTime,
        'end_time': endTime,
        'duration_minutes': durationMinutes,
        'priority': priority,
        'status': status,
        'is_break_or_meal': isBreakOrMeal ? 1 : 0,
        'version': version,
      };

  TaskItem copyWith({String? status, int? version}) {
    return TaskItem(
      id: id,
      localDate: localDate,
      title: title,
      description: description,
      category: category,
      startTime: startTime,
      endTime: endTime,
      durationMinutes: durationMinutes,
      priority: priority,
      status: status ?? this.status,
      isBreakOrMeal: isBreakOrMeal,
      version: version ?? this.version,
    );
  }
}

class TodayPlanState {
  final List<TaskItem> tasks;
  final String? priorityExplanation;
  final String? planId;
  final bool isLoading;
  final String? error;

  const TodayPlanState({
    this.tasks = const [],
    this.priorityExplanation,
    this.planId,
    this.isLoading = false,
    this.error,
  });

  int get totalActionable => tasks.where((t) => !t.isBreakOrMeal).length;
  int get completedActionable =>
      tasks.where((t) => !t.isBreakOrMeal && t.status == 'completed').length;
  double get progress =>
      totalActionable == 0 ? 0.0 : completedActionable / totalActionable;
}

class TodayPlanNotifier extends StateNotifier<TodayPlanState> {
  final ApiClient api;
  final LocalCacheDb cache;
  final SyncNotifier sync;

  TodayPlanNotifier({
    required this.api,
    required this.cache,
    required this.sync,
  }) : super(const TodayPlanState());

  String get _today => DateFormat('yyyy-MM-dd').format(DateTime.now());

  Future<void> loadToday() async {
    state = TodayPlanState(
      tasks: state.tasks,
      priorityExplanation: state.priorityExplanation,
      planId: state.planId,
      isLoading: true,
    );

    try {
      final res = await api.dio.get('/plans/today', queryParameters: {'date': _today});
      final rawTasks = (res.data['tasks'] as List).cast<Map<String, dynamic>>();
      final plan = res.data['plan'] as Map<String, dynamic>?;
      await cache.cacheTasksForDate(_today, rawTasks);
      state = TodayPlanState(
        tasks: rawTasks.map(TaskItem.fromJson).toList(),
        priorityExplanation: plan?['priority_explanation'] as String?,
        planId: plan?['id'] as String?,
        isLoading: false,
      );
    } catch (e) {
      final cached = await cache.getCachedTasksForDate(_today);
      state = TodayPlanState(
        tasks: cached.map(TaskItem.fromJson).toList(),
        isLoading: false,
        error: api.parseError(e).message,
      );
    }
  }

  Future<void> generatePlan() async {
    state = TodayPlanState(
      tasks: state.tasks,
      priorityExplanation: state.priorityExplanation,
      planId: state.planId,
      isLoading: true,
    );
    try {
      final res = await api.dio.post('/plans/generate', data: {'localDate': _today});
      final rawTasks = (res.data['tasks'] as List).cast<Map<String, dynamic>>();
      final plan = res.data['plan'] as Map<String, dynamic>?;
      await cache.cacheTasksForDate(_today, rawTasks);
      state = TodayPlanState(
        tasks: rawTasks.map(TaskItem.fromJson).toList(),
        priorityExplanation: plan?['priority_explanation'] as String?,
        planId: plan?['id'] as String?,
        isLoading: false,
      );
    } catch (e) {
      state = TodayPlanState(
        tasks: state.tasks,
        isLoading: false,
        error: api.parseError(e).message,
      );
    }
  }

  Future<void> createTask({
    required String title,
    required String category,
    int durationMinutes = 30,
    String priority = 'medium',
  }) async {
    final clientSyncId = const Uuid().v4();
    final tempTask = TaskItem(
      id: clientSyncId,
      localDate: _today,
      title: title,
      category: category,
      durationMinutes: durationMinutes,
      priority: priority,
      status: 'pending',
      isBreakOrMeal: false,
      version: 1,
    );

    state = TodayPlanState(
      tasks: [...state.tasks, tempTask],
      priorityExplanation: state.priorityExplanation,
      planId: state.planId,
    );

    final body = {
      'localDate': _today,
      'title': title,
      'category': category,
      'durationMinutes': durationMinutes,
      'priority': priority,
      'clientSyncId': clientSyncId,
    };

    try {
      await api.dio.post('/tasks', data: body);
      await loadToday();
    } catch (e) {
      if (api.parseError(e).code == 'OFFLINE') {
        await cache.enqueueSync(
          method: 'POST',
          path: '/tasks',
          body: body,
          clientSyncId: clientSyncId,
        );
        await cache.cacheTasksForDate(
          _today,
          state.tasks.map((t) => t.toJson()).toList(),
        );
        await sync.refreshPendingCount();
      }
    }
  }

  Future<void> toggleTaskCompleted(TaskItem task) async {
    final nextStatus = task.status == 'completed' ? 'pending' : 'completed';
    final updatedList = state.tasks
        .map((t) => t.id == task.id
            ? t.copyWith(status: nextStatus, version: t.version + 1)
            : t)
        .toList();

    state = TodayPlanState(
      tasks: updatedList,
      priorityExplanation: state.priorityExplanation,
      planId: state.planId,
    );
    await cache.cacheTasksForDate(
      _today,
      updatedList.map((t) => t.toJson()).toList(),
    );

    final body = {'status': nextStatus, 'expectedVersion': task.version};
    try {
      await api.dio.patch('/tasks/${task.id}', data: body);
    } catch (e) {
      if (api.parseError(e).code == 'OFFLINE') {
        await cache.enqueueSync(
          method: 'PATCH',
          path: '/tasks/${task.id}',
          body: body,
        );
        await sync.refreshPendingCount();
      } else {
        await loadToday();
      }
    }
  }
}

final todayPlanProvider =
    StateNotifierProvider<TodayPlanNotifier, TodayPlanState>((ref) {
  return TodayPlanNotifier(
    api: ref.watch(apiClientProvider),
    cache: ref.watch(localCacheProvider),
    sync: ref.watch(syncProvider.notifier),
  );
});
