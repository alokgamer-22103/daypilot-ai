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
      duration: const Duration(seconds: 16),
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
            gradient: isDark
                ? const LinearGradient(
                    colors: [
                      Color(0xFF060914),
                      Color(0xFF0D142B),
                      Color(0xFF090D1A),
                    ],
                    begin: Alignment.topLeft,
                    end: Alignment.bottomRight,
                  )
                : const LinearGradient(
                    colors: [Color(0xFFF8FAFC), Color(0xFFEEF2FF)],
                    begin: Alignment.topLeft,
                    end: Alignment.bottomRight,
                  ),
          ),
        ),
        if (!reduceMotion && isDark)
          Positioned.fill(
            child: IgnorePointer(
              child: AnimatedBuilder(
                animation: _controller,
                builder: (_, __) => CustomPaint(
                  painter: _AuroraParticlePainter(progress: _controller.value),
                ),
              ),
            ),
          ),
        widget.child,
      ],
    );
  }
}

class _AuroraParticlePainter extends CustomPainter {
  final double progress;
  _AuroraParticlePainter({required this.progress});

  @override
  void paint(Canvas canvas, Size size) {
    final t = progress * 2 * math.pi;

    // 1. Animated glowing aurora nebula orbs
    _drawOrb(
      canvas,
      Offset(
        size.width * (0.22 + 0.12 * math.cos(t)),
        size.height * (0.25 + 0.1 * math.sin(t)),
      ),
      size.shortestSide * 0.42,
      DayPilotColors.violet.withValues(alpha: 0.22),
    );
    _drawOrb(
      canvas,
      Offset(
        size.width * (0.78 + 0.1 * math.sin(t)),
        size.height * (0.72 + 0.12 * math.cos(t)),
      ),
      size.shortestSide * 0.46,
      DayPilotColors.cyan.withValues(alpha: 0.18),
    );
    _drawOrb(
      canvas,
      Offset(
        size.width * (0.55 + 0.15 * math.sin(t * 0.7)),
        size.height * (0.18 + 0.08 * math.cos(t * 1.2)),
      ),
      size.shortestSide * 0.30,
      const Color(0xFF3B82F6).withValues(alpha: 0.14),
    );

    // 2. Subtle tech grid lines
    final gridPaint = Paint()
      ..color = Colors.white.withValues(alpha: 0.025)
      ..strokeWidth = 1;
    const step = 64.0;
    for (double x = 0; x < size.width; x += step) {
      canvas.drawLine(Offset(x, 0), Offset(x, size.height), gridPaint);
    }
    for (double y = 0; y < size.height; y += step) {
      canvas.drawLine(Offset(0, y), Offset(size.width, y), gridPaint);
    }

    // 3. Drifting glowing particles
    final particlePaint = Paint()..style = PaintingStyle.fill;
    for (int i = 0; i < 32; i++) {
      final seed = i * 1.618;
      final x =
          (math.sin(seed + t * 0.5) * 0.45 + 0.5) * size.width;
      final y = (((i / 32.0) + progress * (0.6 + (i % 3) * 0.2)) % 1.0) *
          size.height;
      final radius = 1.6 + (i % 4) * 1.1;
      final alpha = 0.18 + 0.18 * math.sin(t + seed);
      particlePaint.color =
          (i.isEven ? DayPilotColors.violetBright : DayPilotColors.cyanBright)
              .withValues(alpha: alpha.clamp(0.05, 0.4));
      canvas.drawCircle(Offset(x, y), radius, particlePaint);
    }
  }

  void _drawOrb(Canvas canvas, Offset center, double radius, Color color) {
    final rect = Rect.fromCircle(center: center, radius: radius);
    final paint = Paint()
      ..shader = RadialGradient(
        colors: [color, color.withValues(alpha: 0.0)],
      ).createShader(rect);
    canvas.drawCircle(center, radius, paint);
  }

  @override
  bool shouldRepaint(covariant _AuroraParticlePainter oldDelegate) =>
      oldDelegate.progress != progress;
}
