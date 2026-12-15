import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../core/network/api_client.dart';
import '../../core/theme/app_theme.dart';
import '../../core/widgets/animated_particles.dart';
import '../../core/widgets/glass_card.dart';

class NightCheckinScreen extends ConsumerStatefulWidget {
  const NightCheckinScreen({super.key});

  @override
  ConsumerState<NightCheckinScreen> createState() => _NightCheckinScreenState();
}

class _NightCheckinScreenState extends ConsumerState<NightCheckinScreen> {
  int _rating = 4;
  String _bedtime = '23:00';
  final _completedCtrl = TextEditingController();
  final _unfinishedCtrl = TextEditingController();
  final _notesCtrl = TextEditingController();
  final _tomorrowGoalCtrl = TextEditingController();
  Map<String, dynamic>? _summary;
  bool _submitting = false;

  @override
  void dispose() {
    _completedCtrl.dispose();
    _unfinishedCtrl.dispose();
    _notesCtrl.dispose();
    _tomorrowGoalCtrl.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    setState(() => _submitting = true);
    try {
      final res = await ref.read(apiClientProvider).dio.post('/checkins/night', data: {
        'productivityRating': _rating,
        'bedtimeHHMM': _bedtime,
        'completedSummary': _completedCtrl.text.trim(),
        'unfinishedSummary': _unfinishedCtrl.text.trim(),
        'notes': _notesCtrl.text.trim(),
        'tomorrowMainGoal': _tomorrowGoalCtrl.text.trim(),
      });
      setState(() => _summary = res.data['review'] as Map<String, dynamic>);
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(ref.read(apiClientProvider).parseError(e).message)),
        );
      }
    } finally {
      if (mounted) setState(() => _submitting = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Night Review')),
      body: AnimatedParticlesBackground(
        child: Center(
          child: SingleChildScrollView(
            padding: const EdgeInsets.all(20),
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 640),
              child: GlassCard(
                child: _summary != null
                    ? Column(
                        crossAxisAlignment: CrossAxisAlignment.stretch,
                        children: [
                          const Icon(Icons.nights_stay_rounded,
                              size: 48, color: DayPilotColors.cyan),
                          const SizedBox(height: 12),
                          Text(
                            'Daily Summary Saved',
                            textAlign: TextAlign.center,
                            style: Theme.of(context)
                                .textTheme
                                .headlineSmall
                                ?.copyWith(fontWeight: FontWeight.bold),
                          ),
                          const SizedBox(height: 16),
                          Text(
                            'Tasks completed: ${_summary!['completed_tasks_count']} / ${_summary!['planned_tasks_count']} (${_summary!['completion_percentage']}%)',
                          ),
                          Text('Focus time: ${_summary!['focus_minutes']} min'),
                          Text('Bedtime logged: ${_summary!['bedtime_iso']}'),
                          const SizedBox(height: 12),
                          Text(
                            (_summary!['suggested_improvements'] as String?) ?? '',
                            style: const TextStyle(color: DayPilotColors.cyanBright),
                          ),
                          const SizedBox(height: 20),
                          FilledButton(
                            onPressed: () => context.go('/dashboard'),
                            child: const Text('Back to Dashboard'),
                          ),
                        ],
                      )
                    : Column(
                        crossAxisAlignment: CrossAxisAlignment.stretch,
                        children: [
                          const Text(
                            'How productive was today?',
                            style: TextStyle(fontWeight: FontWeight.w600),
                          ),
                          const SizedBox(height: 8),
                          SegmentedButton<int>(
                            segments: const [
                              ButtonSegment(value: 1, label: Text('1')),
                              ButtonSegment(value: 2, label: Text('2')),
                              ButtonSegment(value: 3, label: Text('3')),
                              ButtonSegment(value: 4, label: Text('4')),
                              ButtonSegment(value: 5, label: Text('5')),
                            ],
                            selected: {_rating},
                            onSelectionChanged: (s) =>
                                setState(() => _rating = s.first),
                          ),
                          const SizedBox(height: 16),
                          DropdownButtonFormField<String>(
                            value: _bedtime,
                            decoration: const InputDecoration(
                                labelText: 'Going to sleep at (supports after midnight)'),
                            items: [
                              '21:30',
                              '22:00',
                              '22:30',
                              '23:00',
                              '23:30',
                              '00:00',
                              '00:30',
                              '01:00',
                              '01:30'
                            ]
                                .map((t) =>
                                    DropdownMenuItem(value: t, child: Text(t)))
                                .toList(),
                            onChanged: (v) =>
                                setState(() => _bedtime = v ?? '23:00'),
                          ),
                          const SizedBox(height: 12),
                          TextField(
                            controller: _completedCtrl,
                            decoration: const InputDecoration(
                                labelText: 'What did you complete?'),
                          ),
                          const SizedBox(height: 12),
                          TextField(
                            controller: _unfinishedCtrl,
                            decoration: const InputDecoration(
                                labelText: 'What remains unfinished?'),
                          ),
                          const SizedBox(height: 12),
                          TextField(
                            controller: _notesCtrl,
                            maxLines: 2,
                            decoration: const InputDecoration(labelText: 'Notes'),
                          ),
                          const SizedBox(height: 12),
                          TextField(
                            controller: _tomorrowGoalCtrl,
                            decoration: const InputDecoration(
                                labelText: "Tomorrow's main goal"),
                          ),
                          const SizedBox(height: 20),
                          FilledButton(
                            onPressed: _submitting ? null : _submit,
                            child: _submitting
                                ? const CircularProgressIndicator(color: Colors.white)
                                : const Text('Complete Night Review'),
                          ),
                        ],
                      ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}
