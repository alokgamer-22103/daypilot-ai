import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:daypilot_ai/core/theme/app_theme.dart';
import 'package:daypilot_ai/core/widgets/progress_ring.dart';
import 'package:daypilot_ai/features/auth/auth_screen.dart';
import 'package:daypilot_ai/features/tasks/tasks_provider.dart';

void main() {
  testWidgets('AuthScreen renders login, register toggle, and Google button', (tester) async {
    await tester.pumpWidget(
      ProviderScope(
        child: MaterialApp(
          theme: AppTheme.darkTheme(),
          home: const AuthScreen(),
        ),
      ),
    );
    await tester.pump(const Duration(milliseconds: 200));

    expect(find.text('DayPilot AI'), findsOneWidget);
    expect(find.text('Sign In'), findsOneWidget);
    expect(find.text('Continue with Google'), findsOneWidget);

    await tester.tap(find.text("Don't have an account? Register"));
    await tester.pump();

    expect(find.text('Create Account'), findsOneWidget);
    expect(find.text('Full Name'), findsOneWidget);
  });

  testWidgets('AnimatedProgressRing renders center label', (tester) async {
    await tester.pumpWidget(
      MaterialApp(
        theme: AppTheme.darkTheme(),
        home: const Scaffold(
          body: Center(
            child: AnimatedProgressRing(
              progress: 0.75,
              center: Text('75%'),
            ),
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();
    expect(find.text('75%'), findsOneWidget);
  });

  test('TaskItem serializes and deserializes cleanly', () {
    final task = TaskItem.fromJson({
      'id': 't-1',
      'local_date': '2026-12-15',
      'title': 'Maths practice',
      'category': 'study',
      'start_time': '08:30',
      'end_time': '09:30',
      'duration_minutes': 60,
      'priority': 'high',
      'status': 'pending',
      'is_break_or_meal': 0,
      'version': 1,
    });

    expect(task.title, 'Maths practice');
    expect(task.isBreakOrMeal, false);
    expect(task.toJson()['duration_minutes'], 60);
  });
}
