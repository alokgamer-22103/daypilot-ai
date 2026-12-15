import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/network/api_client.dart';
import '../../core/theme/app_theme.dart';
import '../../core/widgets/glass_card.dart';

class ChatScreen extends ConsumerStatefulWidget {
  const ChatScreen({super.key});

  @override
  ConsumerState<ChatScreen> createState() => _ChatScreenState();
}

class _ChatScreenState extends ConsumerState<ChatScreen> {
  final _msgCtrl = TextEditingController();
  final List<Map<String, dynamic>> _messages = [];
  String _retentionNotice =
      'Daily chats reset automatically after your local day ends.';
  bool _loading = true;
  bool _sending = false;

  @override
  void initState() {
    super.initState();
    _loadToday();
  }

  @override
  void dispose() {
    _msgCtrl.dispose();
    super.dispose();
  }

  Future<void> _loadToday() async {
    setState(() => _loading = true);
    try {
      final res = await ref.read(apiClientProvider).dio.get('/chat/today');
      setState(() {
        _messages
          ..clear()
          ..addAll((res.data['messages'] as List).cast<Map<String, dynamic>>());
        _retentionNotice =
            (res.data['retentionNotice'] as String?) ?? _retentionNotice;
        _loading = false;
      });
    } catch (_) {
      setState(() => _loading = false);
    }
  }

  Future<void> _send() async {
    final text = _msgCtrl.text.trim();
    if (text.isEmpty || _sending) return;
    _msgCtrl.clear();

    setState(() {
      _sending = true;
      _messages.add({'role': 'user', 'content': text});
    });

    try {
      final res = await ref
          .read(apiClientProvider)
          .dio
          .post('/chat/message', data: {'message': text});
      final reply = res.data['assistantMessage'] as Map<String, dynamic>;
      setState(() {
        _messages.add(reply);
        _sending = false;
      });
    } catch (e) {
      setState(() => _sending = false);
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(ref.read(apiClientProvider).parseError(e).message)),
        );
      }
    }
  }

  Future<void> _confirmAction(String messageId) async {
    try {
      await ref.read(apiClientProvider).dio.post('/chat/message', data: {
        'message': 'Confirm action',
        'confirmActionId': messageId,
      });
      await _loadToday();
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('Schedule change applied!')),
        );
      }
    } catch (_) {}
  }

  Future<void> _clearChat() async {
    await ref.read(apiClientProvider).dio.delete('/chat/today');
    setState(() => _messages.clear());
  }

  @override
  Widget build(BuildContext context) {
    return Column(
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(20, 16, 20, 8),
          child: Row(
            children: [
              Expanded(
                child: Text(
                  _retentionNotice,
                  style: const TextStyle(fontSize: 12, color: Colors.white60),
                ),
              ),
              IconButton(
                tooltip: 'Clear today chat',
                icon: const Icon(Icons.delete_outline),
                onPressed: _clearChat,
              ),
            ],
          ),
        ),
        Expanded(
          child: _loading
              ? const Center(child: CircularProgressIndicator())
              : ListView.builder(
                  padding: const EdgeInsets.all(16),
                  itemCount: _messages.length,
                  itemBuilder: (context, idx) {
                    final m = _messages[idx];
                    final isUser = m['role'] == 'user';
                    final hasSuggestedAction =
                        m['suggestedAction'] != null ||
                            m['suggested_action_json'] != null;
                    final confirmed = m['actionConfirmed'] == true ||
                        m['action_confirmed'] == 1;

                    return Align(
                      alignment:
                          isUser ? Alignment.centerRight : Alignment.centerLeft,
                      child: ConstrainedBox(
                        constraints: const BoxConstraints(maxWidth: 520),
                        child: Padding(
                          padding: const EdgeInsets.only(bottom: 10),
                          child: GlassCard(
                            tint: isUser
                                ? DayPilotColors.violet.withValues(alpha: 0.28)
                                : null,
                            padding: const EdgeInsets.all(14),
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(m['content'] as String),
                                if (!isUser) ...[
                                  const SizedBox(height: 6),
                                  Row(
                                    mainAxisSize: MainAxisSize.min,
                                    children: [
                                      IconButton(
                                        iconSize: 16,
                                        icon: const Icon(Icons.copy),
                                        onPressed: () {
                                          Clipboard.setData(ClipboardData(
                                              text: m['content'] as String));
                                        },
                                      ),
                                      if (hasSuggestedAction && !confirmed)
                                        FilledButton.tonal(
                                          onPressed: () =>
                                              _confirmAction(m['id'] as String),
                                          child: const Text('Apply Change'),
                                        ),
                                    ],
                                  ),
                                ],
                              ],
                            ),
                          ),
                        ),
                      ),
                    );
                  },
                ),
        ),
        Padding(
          padding: const EdgeInsets.all(16),
          child: Row(
            children: [
              Expanded(
                child: TextField(
                  controller: _msgCtrl,
                  onSubmitted: (_) => _send(),
                  decoration: const InputDecoration(
                    hintText: 'Ask DayPilot AI about today...',
                  ),
                ),
              ),
              const SizedBox(width: 10),
              FilledButton(
                onPressed: _sending ? null : _send,
                child: _sending
                    ? const SizedBox(
                        width: 18,
                        height: 18,
                        child: CircularProgressIndicator(
                            strokeWidth: 2, color: Colors.white),
                      )
                    : const Icon(Icons.send_rounded),
              ),
            ],
          ),
        ),
      ],
    );
  }
}
