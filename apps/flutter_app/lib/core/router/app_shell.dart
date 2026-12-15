import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import '../theme/app_theme.dart';
import '../widgets/animated_particles.dart';
import '../../features/chat/chat_screen.dart';

class AppShell extends StatefulWidget {
  final Widget child;
  final String location;

  const AppShell({super.key, required this.child, required this.location});

  @override
  State<AppShell> createState() => _AppShellState();
}

class _AppShellState extends State<AppShell> {
  bool _showAssistantPanel = false;

  static const _destinations = [
    ('/dashboard', 'Home', Icons.dashboard_rounded),
    ('/calendar', 'Calendar', Icons.calendar_month_rounded),
    ('/focus', 'Focus', Icons.timer_rounded),
    ('/chat', 'AI Chat', Icons.auto_awesome_rounded),
    ('/settings', 'Settings', Icons.settings_rounded),
  ];

  int get _selectedIndex {
    final idx =
        _destinations.indexWhere((d) => widget.location.startsWith(d.$1));
    return idx < 0 ? 0 : idx;
  }

  @override
  Widget build(BuildContext context) {
    final width = MediaQuery.of(context).size.width;
    final isDesktop = width >= 840;

    return Scaffold(
      body: AnimatedParticlesBackground(
        child: isDesktop
            ? Row(
                children: [
                  NavigationRail(
                    selectedIndex: _selectedIndex,
                    extended: width >= 1100,
                    backgroundColor: Colors.black.withValues(alpha: 0.25),
                    onDestinationSelected: (idx) =>
                        context.go(_destinations[idx].$1),
                    leading: Padding(
                      padding: const EdgeInsets.symmetric(vertical: 16),
                      child: Container(
                        width: 40,
                        height: 40,
                        decoration: BoxDecoration(
                          gradient: DayPilotColors.primaryGradient,
                          borderRadius: BorderRadius.circular(12),
                        ),
                        child: const Icon(Icons.auto_awesome_rounded,
                            color: Colors.white),
                      ),
                    ),
                    trailing: Expanded(
                      child: Align(
                        alignment: Alignment.bottomCenter,
                        child: Padding(
                          padding: const EdgeInsets.only(bottom: 16),
                          child: IconButton(
                            tooltip: 'Toggle AI Assistant Panel',
                            icon: Icon(
                              _showAssistantPanel
                                  ? Icons.assistant
                                  : Icons.assistant_outlined,
                              color: DayPilotColors.cyan,
                            ),
                            onPressed: () => setState(() =>
                                _showAssistantPanel = !_showAssistantPanel),
                          ),
                        ),
                      ),
                    ),
                    destinations: _destinations
                        .map((d) => NavigationRailDestination(
                              icon: Icon(d.$3),
                              label: Text(d.$2),
                            ))
                        .toList(),
                  ),
                  const VerticalDivider(width: 1),
                  Expanded(child: widget.child),
                  if (_showAssistantPanel &&
                      !widget.location.startsWith('/chat')) ...[
                    const VerticalDivider(width: 1),
                    SizedBox(
                      width: 340,
                      child: Column(
                        children: [
                          Padding(
                            padding: const EdgeInsets.all(12),
                            child: Row(
                              mainAxisAlignment: MainAxisAlignment.spaceBetween,
                              children: [
                                const Text('DayPilot AI Assistant',
                                    style:
                                        TextStyle(fontWeight: FontWeight.bold)),
                                IconButton(
                                  icon: const Icon(Icons.close, size: 18),
                                  onPressed: () => setState(
                                      () => _showAssistantPanel = false),
                                ),
                              ],
                            ),
                          ),
                          const Expanded(child: ChatScreen()),
                        ],
                      ),
                    ),
                  ],
                ],
              )
            : SafeArea(child: widget.child),
      ),
      bottomNavigationBar: isDesktop
          ? null
          : NavigationBar(
              selectedIndex: _selectedIndex,
              onDestinationSelected: (idx) => context.go(_destinations[idx].$1),
              destinations: _destinations
                  .map((d) => NavigationDestination(
                        icon: Icon(d.$3),
                        label: d.$2,
                      ))
                  .toList(),
            ),
    );
  }
}
