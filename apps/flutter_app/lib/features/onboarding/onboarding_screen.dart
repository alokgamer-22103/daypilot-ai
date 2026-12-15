import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../core/network/api_client.dart';
import '../../core/theme/app_theme.dart';
import '../../core/widgets/animated_particles.dart';
import '../../core/widgets/glass_card.dart';
import '../../core/widgets/time_picker_field.dart';
import '../auth/auth_provider.dart';

class OnboardingScreen extends ConsumerStatefulWidget {
  const OnboardingScreen({super.key});

  @override
  ConsumerState<OnboardingScreen> createState() => _OnboardingScreenState();
}

class _OnboardingScreenState extends ConsumerState<OnboardingScreen> {
  int _stepIndex = 0;
  bool _submitting = false;
  String? _errorMsg;

  // Basic profile
  late final TextEditingController _nameCtrl;
  String _timezone = 'Asia/Kolkata';
  String _language = 'en';
  final String _units = 'metric';
  final String _dateFormat = 'YYYY-MM-DD';
  String _wakeUp = '07:00';
  String _sleep = '23:00';
  double _availableHours = 8.0;
  int _breakMinutes = 15;

  // Multi-select roles
  final Set<String> _selectedRoles = {'student'};
  static const List<(String, String, IconData)> _roleOptions = [
    ('student', 'Student', Icons.school_rounded),
    ('youtuber', 'YouTuber', Icons.play_circle_fill_rounded),
    ('business_owner', 'Business Owner', Icons.business_center_rounded),
    ('freelancer', 'Freelancer', Icons.laptop_mac_rounded),
    ('developer', 'Developer', Icons.code_rounded),
    ('gamer', 'Gamer', Icons.sports_esports_rounded),
    ('job', 'Job', Icons.work_rounded),
    ('content_creator', 'Content Creator', Icons.videocam_rounded),
    ('other', 'Other', Icons.star_rounded),
  ];

  // Student fields
  final _classCtrl = TextEditingController(text: 'Class 10');
  String _board = 'UP Board';
  final _customBoardCtrl = TextEditingController();
  final _stateCtrl = TextEditingController(text: 'Uttar Pradesh');
  final _schoolCtrl = TextEditingController();
  final _examYearCtrl = TextEditingController(text: '2027');
  final _targetPctCtrl = TextEditingController(text: '85');
  final _subjectsCtrl = TextEditingController(text: 'Maths, Science, English');
  final _weakSubjectsCtrl = TextEditingController(text: 'Maths');
  final _examNameCtrl = TextEditingController(text: 'Board Exam');
  final _examSubjectCtrl = TextEditingController(text: 'Maths');
  final _examDateCtrl = TextEditingController(text: '2027-02-20');

  // YouTube fields
  final _ytNameCtrl = TextEditingController();
  final _ytNicheCtrl = TextEditingController();
  String _ytFormat = 'both';
  final _ytSubsCtrl = TextEditingController(text: '0');
  final _ytTargetSubsCtrl = TextEditingController(text: '1000');
  final _ytWatchHoursCtrl = TextEditingController(text: '0');

  // Business fields
  final _bizNameCtrl = TextEditingController();
  String _bizType = 'Hosting business';
  final _bizRevenueGoalCtrl = TextEditingController(text: '50000');
  final _bizChallengesCtrl = TextEditingController();

  @override
  void initState() {
    super.initState();
    final user = ref.read(authProvider).user;
    _nameCtrl = TextEditingController(text: user?.name ?? '');
    if (user?.timezone.isNotEmpty == true) _timezone = user!.timezone;
  }

  @override
  void dispose() {
    _nameCtrl.dispose();
    _classCtrl.dispose();
    _customBoardCtrl.dispose();
    _stateCtrl.dispose();
    _schoolCtrl.dispose();
    _examYearCtrl.dispose();
    _targetPctCtrl.dispose();
    _subjectsCtrl.dispose();
    _weakSubjectsCtrl.dispose();
    _examNameCtrl.dispose();
    _examSubjectCtrl.dispose();
    _examDateCtrl.dispose();
    _ytNameCtrl.dispose();
    _ytNicheCtrl.dispose();
    _ytSubsCtrl.dispose();
    _ytTargetSubsCtrl.dispose();
    _ytWatchHoursCtrl.dispose();
    _bizNameCtrl.dispose();
    _bizRevenueGoalCtrl.dispose();
    _bizChallengesCtrl.dispose();
    super.dispose();
  }

  List<String> get _steps {
    final list = ['Basic Profile', 'Your Activities'];
    if (_selectedRoles.contains('student')) list.add('Student Setup');
    if (_selectedRoles.contains('youtuber') ||
        _selectedRoles.contains('content_creator')) {
      list.add('YouTube Setup');
    }
    if (_selectedRoles.contains('business_owner') ||
        _selectedRoles.contains('freelancer')) {
      list.add('Business Setup');
    }
    return list;
  }

  IconData _iconForStep(String step) {
    switch (step) {
      case 'Basic Profile':
        return Icons.person_pin_rounded;
      case 'Your Activities':
        return Icons.auto_awesome_mosaic_rounded;
      case 'Student Setup':
        return Icons.school_rounded;
      case 'YouTube Setup':
        return Icons.play_circle_fill_rounded;
      default:
        return Icons.business_center_rounded;
    }
  }

  Future<void> _finishOnboarding() async {
    setState(() {
      _submitting = true;
      _errorMsg = null;
    });
    try {
      final api = ref.read(apiClientProvider);

      final weakSet = _weakSubjectsCtrl.text
          .split(',')
          .map((s) => s.trim().toLowerCase())
          .where((s) => s.isNotEmpty)
          .toSet();

      final subjects = _subjectsCtrl.text
          .split(',')
          .map((s) => s.trim())
          .where((s) => s.isNotEmpty)
          .map((name) => {
                'subjectName': name,
                'strength': weakSet.contains(name.toLowerCase())
                    ? 'weak'
                    : 'neutral',
              })
          .toList();

      final payload = <String, dynamic>{
        'basicProfile': {
          'name': _nameCtrl.text.trim().isEmpty ? 'Alok' : _nameCtrl.text.trim(),
          'timezone': _timezone,
          'preferredLanguage': _language,
          'units': _units,
          'dateFormat': _dateFormat,
          'wakeUpTime': _wakeUp,
          'sleepTime': _sleep,
          'availableDailyHours': _availableHours,
          'preferredBreakMinutes': _breakMinutes,
        },
        'roles': _selectedRoles.map((r) => {'roleKey': r}).toList(),
      };

      if (_selectedRoles.contains('student')) {
        payload['studentProfile'] = {
          'classOrGrade': _classCtrl.text.trim().isEmpty
              ? 'Class 10'
              : _classCtrl.text.trim(),
          'board': _board,
          if (_board == 'Other' && _customBoardCtrl.text.trim().isNotEmpty)
            'customBoard': _customBoardCtrl.text.trim(),
          'stateName': _stateCtrl.text.trim(),
          'institutionName': _schoolCtrl.text.trim(),
          'examYear': int.tryParse(_examYearCtrl.text) ?? 2027,
          'targetPercentage': double.tryParse(_targetPctCtrl.text) ?? 80.0,
          'subjects': subjects,
          'exams': _examNameCtrl.text.trim().isNotEmpty
              ? [
                  {
                    'examName': _examNameCtrl.text.trim(),
                    'subject': _examSubjectCtrl.text.trim().isEmpty
                        ? 'General'
                        : _examSubjectCtrl.text.trim(),
                    'examDate': _examDateCtrl.text.trim().isEmpty
                        ? '2027-02-20'
                        : _examDateCtrl.text.trim(),
                    'verificationStatus': 'unverified',
                  }
                ]
              : [],
        };
      }

      if (_selectedRoles.contains('youtuber') ||
          _selectedRoles.contains('content_creator')) {
        payload['youtubeProfile'] = {
          'channelName': _ytNameCtrl.text.trim().isEmpty
              ? 'My Channel'
              : _ytNameCtrl.text.trim(),
          'contentNiche': _ytNicheCtrl.text.trim(),
          'contentFormat': _ytFormat,
          'currentSubscribers': int.tryParse(_ytSubsCtrl.text) ?? 0,
          'targetSubscribers': int.tryParse(_ytTargetSubsCtrl.text) ?? 1000,
          'currentWatchHours': double.tryParse(_ytWatchHoursCtrl.text) ?? 0,
        };
      }

      if (_selectedRoles.contains('business_owner') ||
          _selectedRoles.contains('freelancer')) {
        payload['businessProfiles'] = [
          {
            'businessName': _bizNameCtrl.text.trim().isEmpty
                ? 'My Business'
                : _bizNameCtrl.text.trim(),
            'businessType': _bizType,
            'monthlyRevenueGoal':
                double.tryParse(_bizRevenueGoalCtrl.text) ?? 0,
            'mainChallenges': _bizChallengesCtrl.text.trim(),
          }
        ];
      }

      await api.dio.post('/onboarding/complete', data: payload);
      await ref.read(authProvider.notifier).markOnboardingComplete();
      if (mounted) context.go('/checkin/morning');
    } catch (e) {
      final parsed = ref.read(apiClientProvider).parseError(e);
      setState(() {
        _errorMsg = parsed.statusCode == 401
            ? 'Session expired or missing. Please sign in again.'
            : parsed.message;
      });
    } finally {
      if (mounted) setState(() => _submitting = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final steps = _steps;
    final safeIdx = _stepIndex.clamp(0, steps.length - 1);
    final currentName = steps[safeIdx];

    return Scaffold(
      body: AnimatedParticlesBackground(
        child: SafeArea(
          child: Center(
            child: SingleChildScrollView(
              padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 24),
              child: ConstrainedBox(
                constraints: const BoxConstraints(maxWidth: 660),
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    // Step Header with glowing badge
                    Row(
                      children: [
                        Container(
                          width: 48,
                          height: 48,
                          decoration: BoxDecoration(
                            gradient: DayPilotColors.primaryGradient,
                            borderRadius: BorderRadius.circular(14),
                            boxShadow: [
                              BoxShadow(
                                color: DayPilotColors.violet
                                    .withValues(alpha: 0.4),
                                blurRadius: 18,
                              ),
                            ],
                          ),
                          child: Icon(_iconForStep(currentName),
                              color: Colors.white),
                        ),
                        const SizedBox(width: 14),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                currentName,
                                style: Theme.of(context)
                                    .textTheme
                                    .headlineSmall
                                    ?.copyWith(fontWeight: FontWeight.bold),
                              ),
                              Text(
                                'Step ${safeIdx + 1} of ${steps.length} • Personalized AI Setup',
                                style: const TextStyle(
                                    color: DayPilotColors.cyanBright,
                                    fontSize: 13),
                              ),
                            ],
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 16),

                    // Step pills
                    Row(
                      children: List.generate(steps.length, (i) {
                        final active = i <= safeIdx;
                        return Expanded(
                          child: AnimatedContainer(
                            duration: const Duration(milliseconds: 300),
                            height: 6,
                            margin: EdgeInsets.only(
                                right: i == steps.length - 1 ? 0 : 6),
                            decoration: BoxDecoration(
                              borderRadius: BorderRadius.circular(6),
                              gradient: active
                                  ? DayPilotColors.primaryGradient
                                  : null,
                              color: active ? null : Colors.white12,
                            ),
                          ),
                        );
                      }),
                    ),
                    const SizedBox(height: 20),

                    if (_errorMsg != null) ...[
                      GlassCard(
                        tint: DayPilotColors.danger.withValues(alpha: 0.2),
                        padding: const EdgeInsets.all(14),
                        child: Row(
                          children: [
                            const Icon(Icons.error_outline,
                                color: Colors.redAccent),
                            const SizedBox(width: 10),
                            Expanded(
                              child: Text(_errorMsg!,
                                  style:
                                      const TextStyle(color: Colors.redAccent)),
                            ),
                            if (_errorMsg!.contains('Session'))
                              TextButton(
                                onPressed: () async {
                                  await ref
                                      .read(authProvider.notifier)
                                      .logout();
                                  if (context.mounted) context.go('/auth');
                                },
                                child: const Text('Sign In'),
                              ),
                          ],
                        ),
                      ),
                      const SizedBox(height: 14),
                    ],

                    // Animated Step Card
                    AnimatedSwitcher(
                      duration: const Duration(milliseconds: 320),
                      transitionBuilder: (child, anim) => FadeTransition(
                        opacity: anim,
                        child: SlideTransition(
                          position: Tween<Offset>(
                            begin: const Offset(0.04, 0),
                            end: Offset.zero,
                          ).animate(anim),
                          child: child,
                        ),
                      ),
                      child: GlassCard(
                        key: ValueKey(currentName),
                        padding: const EdgeInsets.all(24),
                        child: _buildStepBody(currentName),
                      ),
                    ),
                    const SizedBox(height: 20),

                    // Navigation Buttons (always visible!)
                    Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        if (safeIdx > 0)
                          OutlinedButton.icon(
                            onPressed: () =>
                                setState(() => _stepIndex = safeIdx - 1),
                            icon: const Icon(Icons.arrow_back_rounded, size: 18),
                            label: const Text('Back'),
                          )
                        else
                          const SizedBox.shrink(),
                        FilledButton.icon(
                          onPressed: _submitting
                              ? null
                              : () {
                                  if (safeIdx < steps.length - 1) {
                                    setState(() => _stepIndex = safeIdx + 1);
                                  } else {
                                    _finishOnboarding();
                                  }
                                },
                          icon: _submitting
                              ? const SizedBox(
                                  width: 18,
                                  height: 18,
                                  child: CircularProgressIndicator(
                                      strokeWidth: 2, color: Colors.white),
                                )
                              : Icon(safeIdx < steps.length - 1
                                  ? Icons.arrow_forward_rounded
                                  : Icons.check_circle_rounded),
                          label: Text(safeIdx < steps.length - 1
                              ? 'Continue'
                              : 'Complete Setup'),
                        ),
                      ],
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

  Widget _buildStepBody(String stepName) {
    switch (stepName) {
      case 'Basic Profile':
        return Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            TextField(
              controller: _nameCtrl,
              decoration: const InputDecoration(
                labelText: 'Your Name',
                prefixIcon: Icon(Icons.person_outline),
              ),
            ),
            const SizedBox(height: 14),
            Row(
              children: [
                Expanded(
                  child: DropdownButtonFormField<String>(
                    value: _timezone,
                    decoration: const InputDecoration(labelText: 'Time Zone'),
                    items: const [
                      DropdownMenuItem(
                          value: 'Asia/Kolkata',
                          child: Text('Asia/Kolkata (IST)')),
                      DropdownMenuItem(value: 'UTC', child: Text('UTC')),
                      DropdownMenuItem(
                          value: 'America/New_York',
                          child: Text('America/New_York')),
                      DropdownMenuItem(
                          value: 'Europe/London', child: Text('Europe/London')),
                    ],
                    onChanged: (v) => setState(() => _timezone = v ?? 'UTC'),
                  ),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: DropdownButtonFormField<String>(
                    value: _language,
                    decoration: const InputDecoration(labelText: 'Language'),
                    items: const [
                      DropdownMenuItem(value: 'en', child: Text('English')),
                      DropdownMenuItem(value: 'hi', child: Text('Hindi')),
                      DropdownMenuItem(
                          value: 'hinglish', child: Text('Hinglish')),
                    ],
                    onChanged: (v) => setState(() => _language = v ?? 'en'),
                  ),
                ),
              ],
            ),
            const SizedBox(height: 14),
            Row(
              children: [
                Expanded(
                  child: TimePickerField(
                    label: 'Wake-up Time (AM/PM)',
                    value: _wakeUp,
                    onChanged: (v) => setState(() => _wakeUp = v),
                  ),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: TimePickerField(
                    label: 'Sleep Time (AM/PM)',
                    value: _sleep,
                    onChanged: (v) => setState(() => _sleep = v),
                  ),
                ),
              ],
            ),
            const SizedBox(height: 16),
            Text(
              'Available Daily Hours: ${_availableHours.toStringAsFixed(1)}h',
              style: const TextStyle(fontWeight: FontWeight.w500),
            ),
            Slider(
              value: _availableHours,
              min: 2,
              max: 14,
              divisions: 24,
              onChanged: (v) => setState(() => _availableHours = v),
            ),
            Text(
              'Preferred Break Duration: $_breakMinutes min',
              style: const TextStyle(fontWeight: FontWeight.w500),
            ),
            Slider(
              value: _breakMinutes.toDouble(),
              min: 5,
              max: 45,
              divisions: 8,
              onChanged: (v) => setState(() => _breakMinutes = v.round()),
            ),
          ],
        );

      case 'Your Activities':
        return Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const Text(
              'What do you currently do? (Select all that apply)',
              style: TextStyle(fontSize: 16, fontWeight: FontWeight.w600),
            ),
            const SizedBox(height: 14),
            Wrap(
              spacing: 10,
              runSpacing: 10,
              children: _roleOptions.map((opt) {
                final selected = _selectedRoles.contains(opt.$1);
                return FilterChip(
                  selected: selected,
                  avatar: Icon(opt.$3, size: 18),
                  label: Text(opt.$2),
                  onSelected: (val) {
                    setState(() {
                      if (val) {
                        _selectedRoles.add(opt.$1);
                      } else if (_selectedRoles.length > 1) {
                        _selectedRoles.remove(opt.$1);
                      }
                    });
                  },
                );
              }).toList(),
            ),
          ],
        );

      case 'Student Setup':
        return Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Expanded(
                  child: TextField(
                    controller: _classCtrl,
                    decoration:
                        const InputDecoration(labelText: 'Class / Grade'),
                  ),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: DropdownButtonFormField<String>(
                    value: _board,
                    decoration: const InputDecoration(labelText: 'Board'),
                    items: ['UP Board', 'CBSE', 'ICSE', 'Other']
                        .map((b) => DropdownMenuItem(value: b, child: Text(b)))
                        .toList(),
                    onChanged: (v) => setState(() => _board = v ?? 'UP Board'),
                  ),
                ),
              ],
            ),
            if (_board == 'Other') ...[
              const SizedBox(height: 12),
              TextField(
                controller: _customBoardCtrl,
                decoration:
                    const InputDecoration(labelText: 'Custom Board Name'),
              ),
            ],
            const SizedBox(height: 12),
            Row(
              children: [
                Expanded(
                  child: TextField(
                    controller: _examYearCtrl,
                    keyboardType: TextInputType.number,
                    decoration: const InputDecoration(labelText: 'Exam Year'),
                  ),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: TextField(
                    controller: _targetPctCtrl,
                    keyboardType: TextInputType.number,
                    decoration: const InputDecoration(labelText: 'Target %'),
                  ),
                ),
              ],
            ),
            const SizedBox(height: 12),
            TextField(
              controller: _subjectsCtrl,
              decoration: const InputDecoration(
                  labelText: 'Subjects (comma separated)'),
            ),
            const SizedBox(height: 12),
            TextField(
              controller: _weakSubjectsCtrl,
              decoration: const InputDecoration(
                  labelText: 'Weak Subjects (comma separated)'),
            ),
            const SizedBox(height: 12),
            Row(
              children: [
                Expanded(
                  child: TextField(
                    controller: _examNameCtrl,
                    decoration:
                        const InputDecoration(labelText: 'Upcoming Exam'),
                  ),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: TextField(
                    controller: _examDateCtrl,
                    decoration:
                        const InputDecoration(labelText: 'Date (YYYY-MM-DD)'),
                  ),
                ),
              ],
            ),
          ],
        );

      case 'YouTube Setup':
        return Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            TextField(
              controller: _ytNameCtrl,
              decoration: const InputDecoration(labelText: 'Channel Name'),
            ),
            const SizedBox(height: 12),
            Row(
              children: [
                Expanded(
                  child: TextField(
                    controller: _ytNicheCtrl,
                    decoration:
                        const InputDecoration(labelText: 'Content Niche'),
                  ),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: DropdownButtonFormField<String>(
                    value: _ytFormat,
                    decoration:
                        const InputDecoration(labelText: 'Video Format'),
                    items: const [
                      DropdownMenuItem(value: 'long', child: Text('Long')),
                      DropdownMenuItem(value: 'shorts', child: Text('Shorts')),
                      DropdownMenuItem(value: 'both', child: Text('Both')),
                    ],
                    onChanged: (v) => setState(() => _ytFormat = v ?? 'both'),
                  ),
                ),
              ],
            ),
            const SizedBox(height: 12),
            Row(
              children: [
                Expanded(
                  child: TextField(
                    controller: _ytSubsCtrl,
                    keyboardType: TextInputType.number,
                    decoration: const InputDecoration(
                        labelText: 'Current Subscribers'),
                  ),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: TextField(
                    controller: _ytTargetSubsCtrl,
                    keyboardType: TextInputType.number,
                    decoration: const InputDecoration(
                        labelText: 'Target Subscribers'),
                  ),
                ),
              ],
            ),
            const SizedBox(height: 12),
            TextField(
              controller: _ytWatchHoursCtrl,
              keyboardType: TextInputType.number,
              decoration:
                  const InputDecoration(labelText: 'Current Watch Hours'),
            ),
          ],
        );

      case 'Business Setup':
      default:
        return Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            TextField(
              controller: _bizNameCtrl,
              decoration: const InputDecoration(labelText: 'Business Name'),
            ),
            const SizedBox(height: 12),
            DropdownButtonFormField<String>(
              value: _bizType,
              decoration: const InputDecoration(labelText: 'Business Type'),
              items: [
                'Hosting business',
                'Digital agency',
                'E-commerce',
                'Software development',
                'Service business',
              ]
                  .map((b) => DropdownMenuItem(value: b, child: Text(b)))
                  .toList(),
              onChanged: (v) =>
                  setState(() => _bizType = v ?? 'Hosting business'),
            ),
            const SizedBox(height: 12),
            TextField(
              controller: _bizRevenueGoalCtrl,
              keyboardType: TextInputType.number,
              decoration:
                  const InputDecoration(labelText: 'Monthly Revenue Goal'),
            ),
            const SizedBox(height: 12),
            TextField(
              controller: _bizChallengesCtrl,
              maxLines: 2,
              decoration: const InputDecoration(labelText: 'Main Challenges'),
            ),
          ],
        );
    }
  }
}
