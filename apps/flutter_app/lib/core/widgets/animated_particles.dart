import 'dart:math' as math;
import 'package:flutter/material.dart';
import '../theme/app_theme.dart';

class AnimatedParticlesBackground extends StatefulWidget {
  final Widget child;
  const AnimatedParticlesBackground({super.key, required this.child});

  @override
  State<AnimatedParticlesBackground> createState() =>
      _AnimatedParticlesBackgroundState();
}

class _AnimatedParticlesBackgroundState
    extends State<AnimatedParticlesBackground>
    with SingleTickerProviderStateMixin {
  late final AnimationController _controller;

  @override
  void initState() {
    super.initState();
    _controller = AnimationController(
      vsync: this,
      duration: const Duration(seconds: 18),
    )..repeat();
  }

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final reduceMotion = MediaQuery.of(context).disableAnimations;
    final isDark = Theme.of(context).brightness == Brightness.dark;

    return Stack(
      children: [
        Container(
          decoration: BoxDecoration(
            gradient: isDark ? DayPilotColors.darkBgGradient : null,
            color: isDark ? null : const Color(0xFFF8FAFC),
          ),
        ),
        if (!reduceMotion && isDark)
          Positioned.fill(
            child: IgnorePointer(
              child: AnimatedBuilder(
                animation: _controller,
                builder: (_, __) => CustomPaint(
                  painter: _ParticlePainter(progress: _controller.value),
                ),
              ),
            ),
          ),
        widget.child,
      ],
    );
  }
}

class _ParticlePainter extends CustomPainter {
  final double progress;
  _ParticlePainter({required this.progress});

  @override
  void paint(Canvas canvas, Size size) {
    final paint = Paint()..style = PaintingStyle.fill;
    for (int i = 0; i < 18; i++) {
      final seed = i * 1.37;
      final x = ((math.sin(seed + progress * 2 * math.pi) * 0.5 + 0.5) * size.width);
      final y = (((i / 18.0) + progress) % 1.0) * size.height;
      final radius = 1.5 + (i % 3) * 1.2;
      paint.color = (i.isEven ? DayPilotColors.violet : DayPilotColors.cyan)
          .withValues(alpha: 0.14);
      canvas.drawCircle(Offset(x, y), radius, paint);
    }
  }

  @override
  bool shouldRepaint(covariant _ParticlePainter oldDelegate) =>
      oldDelegate.progress != progress;
}
