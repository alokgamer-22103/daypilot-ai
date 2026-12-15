import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../core/network/api_client.dart';
import '../../core/theme/app_theme.dart';
import '../../core/widgets/glass_card.dart';
import '../auth/auth_provider.dart';

final themeModeProvider = StateProvider<ThemeMode>((ref) => ThemeMode.dark);

class SettingsScreen extends ConsumerStatefulWidget {
  const SettingsScreen({super.key});

  @override
  ConsumerState<SettingsScreen> createState() => _SettingsScreenState();
}

class _SettingsScreenState extends ConsumerState<SettingsScreen> {
  String _provider = 'none';
  final _apiKeyCtrl = TextEditingController();
  final _localEndpointCtrl =
      TextEditingController(text: 'http://127.0.0.1:11434/v1/chat/completions');
  bool _aiConsent = false;
  bool _hasKey = false;
  String? _statusMsg;

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _apiKeyCtrl.dispose();
    _localEndpointCtrl.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    try {
      final api = ref.read(apiClientProvider);
      final [settingsRes, profileRes] = await Future.wait([
        api.dio.get('/settings'),
        api.dio.get('/profile'),
      ]);
      final ai = settingsRes.data['aiProvider'] as Map<String, dynamic>?;
      final profile = profileRes.data['profile'] as Map<String, dynamic>?;
      setState(() {
        _provider = (ai?['provider'] as String?) ?? 'none';
        _hasKey = ai?['hasApiKey'] == true;
        _aiConsent = profile?['ai_data_consent'] == 1;
        if (ai?['localEndpoint'] != null) {
          _localEndpointCtrl.text = ai!['localEndpoint'] as String;
        }
      });
    } catch (_) {}
  }

  Future<void> _saveAiSettings() async {
    final api = ref.read(apiClientProvider);
    await api.dio.patch('/profile', data: {'aiDataConsent': _aiConsent});
    await api.dio.patch('/settings', data: {
      'aiProvider': {
        'provider': _provider,
        if (_apiKeyCtrl.text.trim().isNotEmpty) 'apiKey': _apiKeyCtrl.text.trim(),
        if (_provider == 'local') 'localEndpoint': _localEndpointCtrl.text.trim(),
      },
    });
    _apiKeyCtrl.clear();
    await _load();
    if (mounted) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('AI settings saved securely.')),
      );
    }
  }

  Future<void> _testConnection() async {
    final res = await ref.read(apiClientProvider).dio.post('/settings/ai/test');
    setState(() {
      _statusMsg =
          'Status: ${res.data['status']} ${res.data['error'] ?? ''}';
    });
  }

  Future<void> _deleteKey() async {
    await ref.read(apiClientProvider).dio.delete('/settings/ai/key');
    await _load();
  }

  @override
  Widget build(BuildContext context) {
    final themeMode = ref.watch(themeModeProvider);

    return ListView(
      padding: const EdgeInsets.all(20),
      children: [
        Text(
          'Settings',
          style: Theme.of(context)
              .textTheme
              .headlineSmall
              ?.copyWith(fontWeight: FontWeight.bold),
        ),
        const SizedBox(height: 16),
        GlassCard(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              const Text(
                'AI Provider (Bring Your Own Key)',
                style: TextStyle(fontSize: 16, fontWeight: FontWeight.bold),
              ),
              const SizedBox(height: 6),
              const Text(
                'Google login is for authentication only. External AI access uses your own API key, quotas, and billing. Without a key, DayPilot uses its built-in rule-based planner.',
                style: TextStyle(fontSize: 12, color: Colors.white60),
              ),
              const SizedBox(height: 12),
              SwitchListTile(
                contentPadding: EdgeInsets.zero,
                title: const Text('Consent to send schedule context to AI'),
                value: _aiConsent,
                onChanged: (v) => setState(() => _aiConsent = v),
              ),
              DropdownButtonFormField<String>(
                value: _provider,
                decoration: const InputDecoration(labelText: 'Provider'),
                items: const [
                  DropdownMenuItem(value: 'none', child: Text('Rule-based (No Key)')),
                  DropdownMenuItem(value: 'gemini', child: Text('Google Gemini (API Key)')),
                  DropdownMenuItem(value: 'openai', child: Text('OpenAI (API Key)')),
                  DropdownMenuItem(value: 'local', child: Text('Local AI (Desktop Endpoint)')),
                  DropdownMenuItem(value: 'manual', child: Text('Manual Prompt Export')),
                ],
                onChanged: (v) => setState(() => _provider = v ?? 'none'),
              ),
              if (_provider == 'gemini' || _provider == 'openai') ...[
                const SizedBox(height: 12),
                TextField(
                  controller: _apiKeyCtrl,
                  obscureText: true,
                  decoration: InputDecoration(
                    labelText: _hasKey
                        ? 'Replace Encrypted API Key (Saved)'
                        : 'Enter API Key',
                  ),
                ),
              ],
              if (_provider == 'local') ...[
                const SizedBox(height: 12),
                TextField(
                  controller: _localEndpointCtrl,
                  decoration: const InputDecoration(
                      labelText: 'Local AI Endpoint (127.0.0.1)'),
                ),
              ],
              const SizedBox(height: 12),
              Wrap(
                spacing: 10,
                children: [
                  FilledButton(
                    onPressed: _saveAiSettings,
                    child: const Text('Save AI Settings'),
                  ),
                  OutlinedButton(
                    onPressed: _testConnection,
                    child: const Text('Test Connection'),
                  ),
                  if (_hasKey)
                    TextButton(
                      onPressed: _deleteKey,
                      child: const Text('Remove Key',
                          style: TextStyle(color: DayPilotColors.danger)),
                    ),
                ],
              ),
              if (_statusMsg != null) ...[
                const SizedBox(height: 8),
                Text(_statusMsg!,
                    style: const TextStyle(color: DayPilotColors.cyanBright)),
              ],
            ],
          ),
        ),
        const SizedBox(height: 16),
        GlassCard(
          child: Column(
            children: [
              ListTile(
                leading: const Icon(Icons.brightness_6_outlined),
                title: const Text('Theme Mode'),
                trailing: DropdownButton<ThemeMode>(
                  value: themeMode,
                  items: const [
                    DropdownMenuItem(value: ThemeMode.dark, child: Text('Dark')),
                    DropdownMenuItem(value: ThemeMode.light, child: Text('Light')),
                  ],
                  onChanged: (v) {
                    if (v != null) {
                      ref.read(themeModeProvider.notifier).state = v;
                    }
                  },
                ),
              ),
              ListTile(
                leading: const Icon(Icons.edit_note),
                title: const Text('Update Onboarding Answers'),
                trailing: const Icon(Icons.chevron_right),
                onTap: () => context.push('/onboarding'),
              ),
              ListTile(
                leading: const Icon(Icons.logout, color: DayPilotColors.danger),
                title: const Text('Sign Out',
                    style: TextStyle(color: DayPilotColors.danger)),
                onTap: () async {
                  await ref.read(authProvider.notifier).logout();
                  if (context.mounted) context.go('/auth');
                },
              ),
            ],
          ),
        ),
      ],
    );
  }
}
