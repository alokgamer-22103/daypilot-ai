import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/network/api_client.dart';
import '../../core/services/notification_service.dart';
import '../../core/theme/app_theme.dart';
import '../../core/widgets/glass_card.dart';
import '../../core/widgets/progress_ring.dart';

class FocusScreen extends ConsumerStatefulWidget {
  const FocusScreen({super.key});

  @override
  ConsumerState<FocusScreen> createState() => _FocusScreenState();
}

class _FocusScreenState extends ConsumerState<FocusScreen> {
  String _mode = 'focus_25';
  int _plannedSeconds = 25 * 60;
  int _remainingSeconds = 25 * 60;
  DateTime? _targetEndTime;
  Timer? _ticker;
  bool _running = false;

  @override
  void dispose() {
    _ticker?.cancel();
    super.dispose();
  }

  void _selectMode(String mode, int minutes) {
    _ticker?.cancel();
    setState(() {
      _mode = mode;
      _plannedSeconds = minutes * 60;
      _remainingSeconds = _plannedSeconds;
      _running = false;
      _targetEndTime = null;
    });
  }

  void _startOrResume() {
    _targetEndTime = DateTime.now().add(Duration(seconds: _remainingSeconds));
    _running = true;
    _ticker?.cancel();
    _ticker = Timer.periodic(const Duration(seconds: 1), (_) {
      if (_targetEndTime == null) return;
      final diff = _targetEndTime!.difference(DateTime.now()).inSeconds;
      if (diff <= 0) {
        _ticker?.cancel();
        setState(() {
          _remainingSeconds = 0;
          _running = false;
        });
        _onTimerFinished();
      } else {
        setState(() => _remainingSeconds = diff);
      }
    });
    setState(() {});
  }

  void _pause() {
    _ticker?.cancel();
    setState(() {
      _running = false;
      _targetEndTime = null;
    });
  }

  void _reset() {
    _ticker?.cancel();
    setState(() {
      _running = false;
      _targetEndTime = null;
      _remainingSeconds = _plannedSeconds;
    });
  }

  Future<void> _onTimerFinished() async {
    await NotificationService.instance.showImmediate(
      id: 1001,
      title: 'Focus Session Complete!',
      body: 'Great work. Take a short break or log your progress.',
    );
    try {
      await ref.read(apiClientProvider).dio.post('/tasks/focus', data: {
        'mode': _mode,
        'plannedSeconds': _plannedSeconds,
        'completedSeconds': _plannedSeconds,
        'status': 'completed',
      });
    } catch (_) {}
  }

  @override
  Widget build(BuildContext context) {
    final mins = (_remainingSeconds ~/ 60).toString().padLeft(2, '0');
    final secs = (_remainingSeconds % 60).toString().padLeft(2, '0');
    final progress = _plannedSeconds > 0
        ? 1.0 - (_remainingSeconds / _plannedSeconds)
        : 0.0;

    return Center(
      child: SingleChildScrollView(
        padding: const EdgeInsets.all(24),
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 480),
          child: GlassCard(
            padding: const EdgeInsets.all(28),
            child: Column(
              children: [
                Text(
                  'Focus Timer',
                  style: Theme.of(context)
                      .textTheme
                      .headlineSmall
                      ?.copyWith(fontWeight: FontWeight.bold),
                ),
                const SizedBox(height: 16),
                Wrap(
                  spacing: 8,
                  runSpacing: 8,
                  alignment: WrapAlignment.center,
                  children: [
                    ChoiceChip(
                      label: const Text('25m Focus'),
                      selected: _mode == 'focus_25',
                      onSelected: (_) => _selectMode('focus_25', 25),
                    ),
                    ChoiceChip(
                      label: const Text('5m Break'),
                      selected: _mode == 'break_5',
                      onSelected: (_) => _selectMode('break_5', 5),
                    ),
                    ChoiceChip(
                      label: const Text('50m Deep'),
                      selected: _mode == 'focus_50',
                      onSelected: (_) => _selectMode('focus_50', 50),
                    ),
                    ChoiceChip(
                      label: const Text('10m Break'),
                      selected: _mode == 'break_10',
                      onSelected: (_) => _selectMode('break_10', 10),
                    ),
                  ],
                ),
                const SizedBox(height: 28),
                AnimatedProgressRing(
                  progress: progress,
                  size: 210,
                  strokeWidth: 14,
                  center: Text(
                    '$mins:$secs',
                    style: Theme.of(context).textTheme.displaySmall?.copyWith(
                          fontWeight: FontWeight.bold,
                          color: DayPilotColors.cyanBright,
                        ),
                  ),
                ),
                const SizedBox(height: 28),
                Row(
                  mainAxisAlignment: MainAxisAlignment.center,
                  children: [
                    FilledButton.icon(
                      onPressed: _running ? _pause : _startOrResume,
                      icon: Icon(_running ? Icons.pause : Icons.play_arrow),
                      label: Text(_running ? 'Pause' : 'Start'),
                    ),
                    const SizedBox(width: 12),
                    OutlinedButton.icon(
                      onPressed: _reset,
                      icon: const Icon(Icons.refresh),
                      label: const Text('Reset'),
                    ),
                  ],
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
