import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:intl/intl.dart';
import '../../core/network/api_client.dart';
import '../../core/theme/app_theme.dart';
import '../../core/widgets/glass_card.dart';

class CalendarScreen extends ConsumerStatefulWidget {
  const CalendarScreen({super.key});

  @override
  ConsumerState<CalendarScreen> createState() => _CalendarScreenState();
}

class _CalendarScreenState extends ConsumerState<CalendarScreen> {
  DateTime _focusedMonth = DateTime(DateTime.now().year, DateTime.now().month);
  List<Map<String, dynamic>> _days = [];
  Map<String, dynamic> _stats = {};
  Map<String, dynamic>? _selectedDayDetail;
  bool _loading = true;

  @override
  void initState() {
    super.initState();
    _loadMonth();
  }

  Future<void> _loadMonth() async {
    setState(() => _loading = true);
    try {
      final monthStr = DateFormat('yyyy-MM').format(_focusedMonth);
      final res = await ref
          .read(apiClientProvider)
          .dio
          .get('/calendar', queryParameters: {'month': monthStr});
      setState(() {
        _days = (res.data['days'] as List).cast<Map<String, dynamic>>();
        _stats = (res.data['stats'] as Map).cast<String, dynamic>();
        _loading = false;
      });
    } catch (_) {
      setState(() => _loading = false);
    }
  }

  Future<void> _openDayDetail(String date) async {
    try {
      final res = await ref.read(apiClientProvider).dio.get('/calendar/$date');
      setState(() => _selectedDayDetail = res.data as Map<String, dynamic>);
    } catch (_) {}
  }

  Color _colorFor(String c) {
    switch (c) {
      case 'green':
        return DayPilotColors.success;
      case 'yellow':
        return DayPilotColors.warning;
      case 'red':
        return DayPilotColors.danger;
      default:
        return DayPilotColors.muted;
    }
  }

  @override
  Widget build(BuildContext context) {
    return ListView(
      padding: const EdgeInsets.all(20),
      children: [
        Row(
          mainAxisAlignment: MainAxisAlignment.spaceBetween,
          children: [
            Text(
              DateFormat('MMMM yyyy').format(_focusedMonth),
              style: Theme.of(context)
                  .textTheme
                  .headlineSmall
                  ?.copyWith(fontWeight: FontWeight.bold),
            ),
            Row(
              children: [
                IconButton(
                  icon: const Icon(Icons.chevron_left),
                  onPressed: () {
                    setState(() => _focusedMonth =
                        DateTime(_focusedMonth.year, _focusedMonth.month - 1));
                    _loadMonth();
                  },
                ),
                IconButton(
                  icon: const Icon(Icons.chevron_right),
                  onPressed: () {
                    setState(() => _focusedMonth =
                        DateTime(_focusedMonth.year, _focusedMonth.month + 1));
                    _loadMonth();
                  },
                ),
              ],
            ),
          ],
        ),
        const SizedBox(height: 12),
        Row(
          children: [
            Expanded(
              child: GlassCard(
                padding: const EdgeInsets.all(14),
                child: Column(
                  children: [
                    Text('${_stats['currentStreak'] ?? 0}',
                        style: const TextStyle(
                            fontSize: 22,
                            fontWeight: FontWeight.bold,
                            color: DayPilotColors.cyan)),
                    const Text('Current Streak', style: TextStyle(fontSize: 12)),
                  ],
                ),
              ),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: GlassCard(
                padding: const EdgeInsets.all(14),
                child: Column(
                  children: [
                    Text('${_stats['bestStreak'] ?? 0}',
                        style: const TextStyle(
                            fontSize: 22,
                            fontWeight: FontWeight.bold,
                            color: DayPilotColors.violetBright)),
                    const Text('Best Streak', style: TextStyle(fontSize: 12)),
                  ],
                ),
              ),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: GlassCard(
                padding: const EdgeInsets.all(14),
                child: Column(
                  children: [
                    Text('${_stats['greenDays'] ?? 0}',
                        style: const TextStyle(
                            fontSize: 22,
                            fontWeight: FontWeight.bold,
                            color: DayPilotColors.success)),
                    const Text('Green Days', style: TextStyle(fontSize: 12)),
                  ],
                ),
              ),
            ),
          ],
        ),
        const SizedBox(height: 16),
        if (_loading)
          const Center(child: Padding(padding: EdgeInsets.all(32), child: CircularProgressIndicator()))
        else
          GridView.builder(
            shrinkWrap: true,
            physics: const NeverScrollableScrollPhysics(),
            gridDelegate: const SliverGridDelegateWithFixedCrossAxisCount(
              crossAxisCount: 7,
              crossAxisSpacing: 8,
              mainAxisSpacing: 8,
            ),
            itemCount: _days.length,
            itemBuilder: (context, idx) {
              final d = _days[idx];
              final date = d['date'] as String;
              final dayNum = date.split('-').last;
              final color = _colorFor((d['color'] as String?) ?? 'gray');
              return InkWell(
                borderRadius: BorderRadius.circular(12),
                onTap: () => _openDayDetail(date),
                child: Container(
                  decoration: BoxDecoration(
                    color: color.withValues(alpha: 0.22),
                    borderRadius: BorderRadius.circular(12),
                    border: Border.all(color: color.withValues(alpha: 0.7)),
                  ),
                  child: Center(
                    child: Text(
                      dayNum,
                      style: const TextStyle(fontWeight: FontWeight.bold),
                    ),
                  ),
                ),
              );
            },
          ),
        if (_selectedDayDetail != null) ...[
          const SizedBox(height: 20),
          GlassCard(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  'Summary for ${_selectedDayDetail!['date']}',
                  style: const TextStyle(
                      fontSize: 16, fontWeight: FontWeight.bold),
                ),
                const SizedBox(height: 8),
                Text(
                  'Morning Check-in: ${_selectedDayDetail!['morningCheckin'] != null ? 'Completed' : 'Not submitted'}',
                ),
                Text(
                  'Tasks: ${(_selectedDayDetail!['tasks'] as List).length} • Focus: ${_selectedDayDetail!['focusMinutes']} min',
                ),
                Text(
                  'Night Review: ${_selectedDayDetail!['nightReview'] != null ? 'Completed' : 'Not submitted'}',
                ),
              ],
            ),
          ),
        ],
      ],
    );
  }
}
