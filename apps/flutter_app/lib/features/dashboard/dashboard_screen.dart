import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:intl/intl.dart';
import '../../core/network/sync_service.dart';
import '../../core/theme/app_theme.dart';
import '../../core/widgets/glass_card.dart';
import '../../core/widgets/progress_ring.dart';
import '../auth/auth_provider.dart';
import '../tasks/tasks_provider.dart';

class DashboardScreen extends ConsumerStatefulWidget {
  const DashboardScreen({super.key});

  @override
  ConsumerState<DashboardScreen> createState() => _DashboardScreenState();
}

class _DashboardScreenState extends ConsumerState<DashboardScreen> {
  @override
  void initState() {
    super.initState();
    Future.microtask(() => ref.read(todayPlanProvider.notifier).loadToday());
  }

  void _showAddTaskDialog() {
    final titleCtrl = TextEditingController();
    String category = 'study';
    showDialog(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setModalState) => AlertDialog(
          title: const Text('Add Task'),
          content: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              TextField(
                controller: titleCtrl,
                decoration: const InputDecoration(labelText: 'Task Title'),
              ),
              const SizedBox(height: 12),
              DropdownButtonFormField<String>(
                value: category,
                decoration: const InputDecoration(labelText: 'Category'),
                items: const [
                  DropdownMenuItem(value: 'study', child: Text('Study')),
                  DropdownMenuItem(value: 'youtube', child: Text('YouTube')),
                  DropdownMenuItem(value: 'business', child: Text('Business')),
                  DropdownMenuItem(value: 'personal', child: Text('Personal')),
                  DropdownMenuItem(value: 'other', child: Text('Other')),
                ],
                onChanged: (v) => setModalState(() => category = v ?? 'study'),
              ),
            ],
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(ctx),
              child: const Text('Cancel'),
            ),
            FilledButton(
              onPressed: () {
                if (titleCtrl.text.trim().isNotEmpty) {
                  ref.read(todayPlanProvider.notifier).createTask(
                        title: titleCtrl.text.trim(),
                        category: category,
                      );
                  Navigator.pop(ctx);
                }
              },
              child: const Text('Add'),
            ),
          ],
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final auth = ref.watch(authProvider);
    final plan = ref.watch(todayPlanProvider);
    final sync = ref.watch(syncProvider);
    final now = DateTime.now();
    final greeting = now.hour < 12
        ? 'Good morning'
        : now.hour < 17
            ? 'Good afternoon'
            : 'Good evening';

    final pendingTasks =
        plan.tasks.where((t) => !t.isBreakOrMeal && t.status != 'completed').toList();
    final currentTask = pendingTasks.isNotEmpty ? pendingTasks.first : null;
    final nextTask = pendingTasks.length > 1 ? pendingTasks[1] : null;

    return RefreshIndicator(
      onRefresh: () => ref.read(todayPlanProvider.notifier).loadToday(),
      child: ListView(
        padding: const EdgeInsets.all(20),
        children: [
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      '$greeting, ${auth.user?.name ?? 'Pilot'}',
                      style: Theme.of(context)
                          .textTheme
                          .headlineSmall
                          ?.copyWith(fontWeight: FontWeight.bold),
                    ),
                    const SizedBox(height: 4),
                    Text(
                      DateFormat('EEEE, MMM d • HH:mm').format(now),
                      style: const TextStyle(color: Colors.white60),
                    ),
                  ],
                ),
              ),
              Chip(
                avatar: Icon(
                  sync.status == SyncStatus.offline
                      ? Icons.cloud_off
                      : sync.status == SyncStatus.syncing
                          ? Icons.sync
                          : Icons.cloud_done,
                  size: 16,
                  color: sync.status == SyncStatus.offline
                      ? DayPilotColors.warning
                      : DayPilotColors.success,
                ),
                label: Text(
                  sync.status == SyncStatus.offline
                      ? 'Offline (${sync.pendingCount})'
                      : sync.status == SyncStatus.syncing
                          ? 'Syncing...'
                          : 'Online',
                ),
              ),
            ],
          ),
          const SizedBox(height: 20),

          // Progress + Current/Next Task Row
          LayoutBuilder(
            builder: (context, constraints) {
              final isWide = constraints.maxWidth > 720;
              final progressCard = GlassCard(
                child: Row(
                  children: [
                    AnimatedProgressRing(
                      progress: plan.progress,
                      size: 96,
                      center: Text(
                        '${(plan.progress * 100).round()}%',
                        style: const TextStyle(
                          fontWeight: FontWeight.bold,
                          fontSize: 18,
                        ),
                      ),
                    ),
                    const SizedBox(width: 18),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          const Text(
                            "Today's Progress",
                            style: TextStyle(
                                fontSize: 16, fontWeight: FontWeight.bold),
                          ),
                          const SizedBox(height: 4),
                          Text(
                            '${plan.completedActionable} of ${plan.totalActionable} tasks completed',
                            style: const TextStyle(color: Colors.white70),
                          ),
                          if (plan.priorityExplanation != null) ...[
                            const SizedBox(height: 6),
                            Text(
                              plan.priorityExplanation!,
                              maxLines: 2,
                              overflow: TextOverflow.ellipsis,
                              style: const TextStyle(
                                fontSize: 12,
                                color: DayPilotColors.cyanBright,
                              ),
                            ),
                          ],
                        ],
                      ),
                    ),
                  ],
                ),
              );

              final nextCard = GlassCard(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    const Text(
                      'Up Next',
                      style: TextStyle(
                          fontSize: 14, color: DayPilotColors.cyanBright),
                    ),
                    const SizedBox(height: 6),
                    Text(
                      currentTask?.title ?? 'All caught up for today!',
                      style: const TextStyle(
                          fontSize: 17, fontWeight: FontWeight.bold),
                    ),
                    if (currentTask?.startTime != null)
                      Text(
                        '${currentTask!.startTime} - ${currentTask.endTime ?? ''}',
                        style: const TextStyle(color: Colors.white60),
                      ),
                    if (nextTask != null) ...[
                      const Divider(height: 20),
                      Text(
                        'Following: ${nextTask.title}',
                        style: const TextStyle(fontSize: 13, color: Colors.white70),
                      ),
                    ],
                  ],
                ),
              );

              if (isWide) {
                return Row(
                  children: [
                    Expanded(child: progressCard),
                    const SizedBox(width: 16),
                    Expanded(child: nextCard),
                  ],
                );
              }
              return Column(
                children: [
                  progressCard,
                  const SizedBox(height: 14),
                  nextCard,
                ],
              );
            },
          ),
          const SizedBox(height: 18),

          // Quick Actions
          Wrap(
            spacing: 10,
            runSpacing: 10,
            children: [
              ActionChip(
                avatar: const Icon(Icons.add_task, size: 18),
                label: const Text('Add Task'),
                onPressed: _showAddTaskDialog,
              ),
              ActionChip(
                avatar: const Icon(Icons.auto_awesome, size: 18),
                label: const Text('Regenerate Plan'),
                onPressed: () =>
                    ref.read(todayPlanProvider.notifier).generatePlan(),
              ),
              ActionChip(
                avatar: const Icon(Icons.wb_sunny_outlined, size: 18),
                label: const Text('Morning Check-in'),
                onPressed: () => context.push('/checkin/morning'),
              ),
              ActionChip(
                avatar: const Icon(Icons.nights_stay_outlined, size: 18),
                label: const Text('Night Review'),
                onPressed: () => context.push('/checkin/night'),
              ),
              ActionChip(
                avatar: const Icon(Icons.timer_outlined, size: 18),
                label: const Text('Focus Timer'),
                onPressed: () => context.go('/focus'),
              ),
              ActionChip(
                avatar: const Icon(Icons.chat_bubble_outline, size: 18),
                label: const Text('AI Chat'),
                onPressed: () => context.go('/chat'),
              ),
            ],
          ),
          const SizedBox(height: 22),

          // Today's Schedule
          Text(
            "Today's Schedule",
            style: Theme.of(context)
                .textTheme
                .titleMedium
                ?.copyWith(fontWeight: FontWeight.bold),
          ),
          const SizedBox(height: 10),
          if (plan.isLoading && plan.tasks.isEmpty)
            const Center(child: Padding(padding: EdgeInsets.all(24), child: CircularProgressIndicator()))
          else if (plan.tasks.isEmpty)
            GlassCard(
              child: Column(
                children: [
                  const Text('No schedule generated for today yet.'),
                  const SizedBox(height: 10),
                  FilledButton.icon(
                    onPressed: () =>
                        ref.read(todayPlanProvider.notifier).generatePlan(),
                    icon: const Icon(Icons.auto_awesome),
                    label: const Text('Generate AI Daily Plan'),
                  ),
                ],
              ),
            )
          else
            ...plan.tasks.map((task) {
              final done = task.status == 'completed';
              return Padding(
                padding: const EdgeInsets.only(bottom: 10),
                child: GlassCard(
                  padding:
                      const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
                  onTap: () => ref
                      .read(todayPlanProvider.notifier)
                      .toggleTaskCompleted(task),
                  child: Row(
                    children: [
                      Checkbox(
                        value: done,
                        onChanged: (_) => ref
                            .read(todayPlanProvider.notifier)
                            .toggleTaskCompleted(task),
                      ),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              task.title,
                              style: TextStyle(
                                fontWeight: FontWeight.w600,
                                decoration:
                                    done ? TextDecoration.lineThrough : null,
                                color: done ? Colors.white54 : Colors.white,
                              ),
                            ),
                            Text(
                              '${task.startTime ?? 'Flexible'} • ${task.durationMinutes} min • ${task.category.toUpperCase()}',
                              style: const TextStyle(
                                  fontSize: 12, color: Colors.white60),
                            ),
                          ],
                        ),
                      ),
                      if (task.isBreakOrMeal)
                        const Chip(label: Text('Break'))
                      else
                        Chip(
                          label: Text(task.priority),
                          visualDensity: VisualDensity.compact,
                        ),
                    ],
                  ),
                ),
              );
            }),
        ],
      ),
    );
  }
}
