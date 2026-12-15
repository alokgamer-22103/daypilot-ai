import 'dart:io';
import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:image_picker/image_picker.dart';
import '../../core/network/api_client.dart';
import '../../core/theme/app_theme.dart';
import '../../core/widgets/animated_particles.dart';
import '../../core/widgets/glass_card.dart';
import '../auth/auth_provider.dart';

class MorningCheckinScreen extends ConsumerStatefulWidget {
  const MorningCheckinScreen({super.key});

  @override
  ConsumerState<MorningCheckinScreen> createState() =>
      _MorningCheckinScreenState();
}

class _MorningCheckinScreenState extends ConsumerState<MorningCheckinScreen> {
  String _wakeUp = '07:00';
  String _lastSleep = '23:00';
  String _energy = 'medium';
  String _mood = 'normal';
  double _availableHours = 8.0;
  final _urgentCtrl = TextEditingController();
  final _changesCtrl = TextEditingController();
  File? _selfieFile;
  bool _submitting = false;

  @override
  void dispose() {
    _urgentCtrl.dispose();
    _changesCtrl.dispose();
    super.dispose();
  }

  Future<void> _pickSelfie() async {
    final picker = ImagePicker();
    final picked = await picker.pickImage(
      source: Platform.isAndroid ? ImageSource.camera : ImageSource.gallery,
      preferredCameraDevice: CameraDevice.front,
      maxWidth: 1080,
      imageQuality: 85,
    );
    if (picked != null) {
      setState(() => _selfieFile = File(picked.path));
    }
  }

  Future<void> _submit() async {
    setState(() => _submitting = true);
    try {
      final api = ref.read(apiClientProvider);
      String? photoId;

      if (_selfieFile != null) {
        final form = FormData.fromMap({
          'photoType': 'morning_selfie',
          'file': await MultipartFile.fromFile(_selfieFile!.path),
        });
        final photoRes = await api.dio.post('/photos', data: form);
        photoId = photoRes.data['photo']['id'] as String?;
      }

      await api.dio.post('/checkins/morning', data: {
        'wakeUpTime': _wakeUp,
        'lastSleepTime': _lastSleep,
        'energyLevel': _energy,
        'mood': _mood,
        'availableHours': _availableHours,
        'urgentTasks': _urgentCtrl.text.trim(),
        'scheduleChanges': _changesCtrl.text.trim(),
        'selfiePhotoId': photoId,
      });

      await api.dio.post('/plans/generate', data: {});
      if (mounted) context.go('/dashboard');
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
    final userName = ref.watch(authProvider).user?.name ?? 'there';

    return Scaffold(
      appBar: AppBar(title: const Text('Morning Check-in')),
      body: AnimatedParticlesBackground(
        child: Center(
          child: SingleChildScrollView(
            padding: const EdgeInsets.all(20),
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 640),
              child: GlassCard(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Text(
                      'Good morning, $userName.',
                      style: Theme.of(context)
                          .textTheme
                          .headlineSmall
                          ?.copyWith(fontWeight: FontWeight.bold),
                    ),
                    const SizedBox(height: 4),
                    const Text(
                      "Let's plan your day.",
                      style: TextStyle(color: DayPilotColors.cyan),
                    ),
                    const SizedBox(height: 20),
                    Row(
                      children: [
                        Expanded(
                          child: DropdownButtonFormField<String>(
                            value: _wakeUp,
                            decoration:
                                const InputDecoration(labelText: 'Woke up at'),
                            items: [
                              '05:30',
                              '06:00',
                              '06:30',
                              '07:00',
                              '07:30',
                              '08:00',
                              '09:00'
                            ]
                                .map((t) =>
                                    DropdownMenuItem(value: t, child: Text(t)))
                                .toList(),
                            onChanged: (v) =>
                                setState(() => _wakeUp = v ?? '07:00'),
                          ),
                        ),
                        const SizedBox(width: 12),
                        Expanded(
                          child: DropdownButtonFormField<String>(
                            value: _lastSleep,
                            decoration: const InputDecoration(
                                labelText: 'Slept last night'),
                            items: [
                              '22:00',
                              '22:30',
                              '23:00',
                              '23:30',
                              '00:00',
                              '01:00'
                            ]
                                .map((t) =>
                                    DropdownMenuItem(value: t, child: Text(t)))
                                .toList(),
                            onChanged: (v) =>
                                setState(() => _lastSleep = v ?? '23:00'),
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 16),
                    const Text('Energy Level'),
                    const SizedBox(height: 8),
                    SegmentedButton<String>(
                      segments: const [
                        ButtonSegment(value: 'low', label: Text('Low')),
                        ButtonSegment(value: 'medium', label: Text('Medium')),
                        ButtonSegment(value: 'high', label: Text('High')),
                      ],
                      selected: {_energy},
                      onSelectionChanged: (s) =>
                          setState(() => _energy = s.first),
                    ),
                    const SizedBox(height: 16),
                    const Text('Mood'),
                    const SizedBox(height: 8),
                    Wrap(
                      spacing: 8,
                      children: [
                        ('happy', 'Happy'),
                        ('normal', 'Normal'),
                        ('tired', 'Tired'),
                        ('stressed', 'Stressed'),
                      ].map((m) {
                        return ChoiceChip(
                          label: Text(m.$2),
                          selected: _mood == m.$1,
                          onSelected: (_) => setState(() => _mood = m.$1),
                        );
                      }).toList(),
                    ),
                    const SizedBox(height: 16),
                    Text(
                      'Available hours today: ${_availableHours.toStringAsFixed(1)}h',
                    ),
                    Slider(
                      value: _availableHours,
                      min: 1,
                      max: 16,
                      divisions: 30,
                      onChanged: (v) => setState(() => _availableHours = v),
                    ),
                    TextField(
                      controller: _urgentCtrl,
                      decoration: const InputDecoration(
                        labelText: 'Any urgent tasks today?',
                      ),
                    ),
                    const SizedBox(height: 12),
                    TextField(
                      controller: _changesCtrl,
                      decoration: const InputDecoration(
                        labelText: 'Any schedule changes?',
                      ),
                    ),
                    const SizedBox(height: 16),
                    GlassCard(
                      padding: const EdgeInsets.all(14),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          const Text(
                            'Optional Daily Memory Selfie',
                            style: TextStyle(fontWeight: FontWeight.w600),
                          ),
                          const SizedBox(height: 4),
                          const Text(
                            'Stored privately in your encrypted Cloudflare R2 folder. Never used to infer mood or identity. You can delete or skip anytime.',
                            style: TextStyle(fontSize: 12, color: Colors.white60),
                          ),
                          const SizedBox(height: 10),
                          Row(
                            children: [
                              OutlinedButton.icon(
                                onPressed: _pickSelfie,
                                icon: const Icon(Icons.camera_alt_outlined),
                                label: Text(_selfieFile == null
                                    ? 'Take / Choose Selfie'
                                    : 'Retake'),
                              ),
                              if (_selfieFile != null) ...[
                                const SizedBox(width: 12),
                                const Icon(Icons.check_circle,
                                    color: DayPilotColors.success),
                                const SizedBox(width: 4),
                                const Text('Ready'),
                              ],
                            ],
                          ),
                        ],
                      ),
                    ),
                    const SizedBox(height: 20),
                    FilledButton(
                      onPressed: _submitting ? null : _submit,
                      child: _submitting
                          ? const SizedBox(
                              width: 20,
                              height: 20,
                              child: CircularProgressIndicator(
                                  strokeWidth: 2, color: Colors.white),
                            )
                          : const Text('Save Check-in & Generate AI Plan'),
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
