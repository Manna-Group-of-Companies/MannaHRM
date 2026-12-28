import 'dart:math' as math;

import 'package:flutter/material.dart';

import 'package:manna_hr_app/core/wishes.dart';

/// How each festival looks on the wish card (asked for 22 December 2026),
/// drawn from the "Manna HR festival wishes" design.
///
/// Painted rather than shipped as pictures: a gate with no signal still draws
/// it, it is sharp on every screen, and thirteen festivals add nothing to the
/// APK. [text] and [soft] clear AA on [ground].
class FestiveStyle {
  const FestiveStyle(this.ground, this.text, this.soft, [this.falling = const []]);

  final Color ground;
  final Color text;
  final Color soft;

  /// What falls over the card once as it arrives. Empty is a still card, which
  /// Good Friday must stay.
  final List<Color> falling;

  static FestiveStyle of(WishLook look) => _styles[look]!;
}

const _white = Color(0xFFFFFFFF);
const _gold = Color(0xFFF2C14E);
const _brass = Color(0xFFE8B04A);
const _brassDark = Color(0xFFC98A2B);
const _orange = Color(0xFFF08C00);
const _yellow = Color(0xFFF9C80E);
const _cream = Color(0xFFFFF8E7);
const _saffron = Color(0xFFF28C28);
const _flagGreen = Color(0xFF138808);
const _navy = Color(0xFF1A2F8F);
const _gear = Color(0xFFF2B134);
const _frame = Color(0xFF5B4636);
const _eidGround = Color(0xFF0C3B45);

const _styles = <WishLook, FestiveStyle>{
  WishLook.birthday: FestiveStyle(
      Color(0xFF3D2C8D), _white, Color(0xFFDAD3F7), [Color(0xFFF9A03F), Color(0xFFF26D7D), Color(0xFF7FD1AE)]),
  WishLook.christmas: FestiveStyle(Color(0xFF8E1F2B), _white, Color(0xFFF7DADC), [_white]),
  WishLook.newYear:
      FestiveStyle(Color(0xFF14213F), _white, Color(0xFFC9D5EE), [Color(0xFFF6C85F), Color(0xFFF28B6B)]),
  WishLook.onam: FestiveStyle(
      Color(0xFFF6C445), Color(0xFF3A1D08), Color(0xFF5C3310), [Color(0xFFD9480F), _cream, Color(0xFFA61E4D)]),
  WishLook.vishu: FestiveStyle(Color(0xFF2C5722), _white, Color(0xFFDCEBCB), [_yellow, Color(0xFFFFE066)]),
  WishLook.national: FestiveStyle(_white, Color(0xFF12284C), Color(0xFF4A5B78), [_saffron, _flagGreen]),
  WishLook.deepavali:
      FestiveStyle(Color(0xFF3A1447), _white, Color(0xFFE6D2EC), [Color(0xFFFFC94A), Color(0xFFF08A5D)]),
  WishLook.eid: FestiveStyle(_eidGround, _white, Color(0xFFC6E0E3)),
  WishLook.goodFriday: FestiveStyle(Color(0xFF3B3645), _white, Color(0xFFD8D2E0)),
  WishLook.lamp: FestiveStyle(Color(0xFF9A3412), _white, Color(0xFFFBDCC8), [_yellow, _cream]),
  WishLook.mayDay: FestiveStyle(Color(0xFF27466B), _white, Color(0xFFCFDDEE)),
  WishLook.gandhi: FestiveStyle(Color(0xFFF1E7D3), Color(0xFF3B2F23), Color(0xFF66543F)),
  WishLook.garland: FestiveStyle(Color(0xFF1D5543), _white, Color(0xFFCFE6DA), [_orange, _yellow]),
};

/// The drawing's own size; [FestivePainter] scales it to the width it is given.
const kFestiveArt = Size(150, 176);

/// The picture at the right of the card and what falls over it.
class FestivePainter extends CustomPainter {
  FestivePainter(this.look, {required this.artWidth, required this.fall}) : super(repaint: fall);

  final WishLook look;

  /// 0 draws nothing but the ground: large text has the whole card.
  final double artWidth;

  /// 0 to 1, once. At 1 nothing is left in the air.
  final Animation<double> fall;

  @override
  void paint(Canvas canvas, Size size) {
    if (artWidth > 0) {
      final k = artWidth / kFestiveArt.width;
      final spare = size.height - kFestiveArt.height * k;
      canvas.save();
      // What hangs stays on the top edge and what stands stays on the bottom
      // one, however tall a long name makes the card.
      canvas.translate(
          size.width - artWidth,
          switch (look) {
            WishLook.christmas || WishLook.vishu || WishLook.eid || WishLook.garland => 0,
            WishLook.goodFriday || WishLook.birthday => spare,
            _ => spare / 2,
          });
      canvas.scale(k);
      _art(_Ink(canvas));
      canvas.restore();
    }
    _falling(canvas, size);
  }

  static const _across = [.08, .2, .31, .42, .52, .63, .71, .8, .88, .96, .14, .57];

  void _falling(Canvas canvas, Size size) {
    final colours = FestiveStyle.of(look).falling;
    final t = fall.value;
    // Only over the picture: a white flake crossing white words hides them.
    if (artWidth <= 0 || colours.isEmpty || t <= 0 || t >= 1) return;
    final left = size.width - artWidth;
    for (var i = 0; i < _across.length * 2; i++) {
      // Each starts in the first half and takes the other half to come down.
      final p = (t - (i * 5 % 24) / 48) * 2;
      if (p <= 0 || p >= 1) continue;
      final x = left + _across[i % _across.length] * artWidth + math.sin(p * 6 + i) * 6;
      final fade = p < .8 ? 1.0 : (1 - p) / .2;
      canvas.drawCircle(Offset(x, -8 + p * (size.height + 12)), 2.0 + i % 3,
          Paint()..color = colours[i % colours.length].withValues(alpha: fade));
    }
  }

  void _art(_Ink ink) {
    switch (look) {
      case WishLook.birthday:
        ink
          ..balloon(44, 92, const Color(0xFFF9A03F))
          ..balloon(120, 108, const Color(0xFF7FD1AE))
          ..balloon(84, 66, const Color(0xFFF26D7D));
      case WishLook.christmas:
        // The paper star that hangs over every Kerala doorway in December.
        ink
          ..line(66, 0, 66, 40, const Color(0xFFF3C9A0), 1.5)
          ..star(66, 86, 50, 20, const Color(0xFFFBE08A), const Color(0xFFE9AE3F))
          ..dot(66, 86, 7, const Color(0xFFFFF6D6));
      case WishLook.newYear:
        ink
          ..burst(60, 76, 42, 14, const Color(0xFFF6C85F))
          ..burst(116, 118, 27, 12, const Color(0xFFF28B6B))
          ..burst(34, 142, 19, 10, const Color(0xFF9CC7F0));
      case WishLook.onam:
        // A pookalam.
        ink
          ..petals(82, 98, 56, 24, 8, const Color(0xFFD9480F))
          ..petals(82, 98, 45, 20, 7, _cream)
          ..petals(82, 98, 35, 16, 6.5, const Color(0xFFA61E4D))
          ..petals(82, 98, 24, 12, 6, const Color(0xFF2F7D32))
          ..petals(82, 98, 13, 8, 5, _orange)
          ..dot(82, 98, 6, _cream);
      case WishLook.vishu:
        ink
          ..konna(28, 8)
          ..konna(66, 12)
          ..konna(102, 7);
      case WishLook.national:
        ink
          ..arc(82, 92, 56, 200, 140, _saffron, 11)
          ..arc(82, 92, 56, 20, 140, _flagGreen, 11)
          ..circle(82, 92, 35, _navy, 4);
        for (var i = 0; i < 24; i++) {
          ink.spoke(82, 92, 0, 33, i * math.pi / 12, _navy, 1.4);
        }
        ink.dot(82, 92, 6, _navy);
      case WishLook.deepavali:
        ink
          ..diya(74, 84, 29)
          ..diya(36, 134, 25)
          ..diya(110, 134, 25);
      case WishLook.eid:
        ink
          ..dot(88, 102, 41, _gold)
          ..dot(103, 91, 35, _eidGround)
          ..star(106, 95, 12, 5, const Color(0xFFFBE08A), _gold)
          ..line(24, 0, 24, 44, _gold, 1.5)
          ..poly(const [14, 56, 34, 56, 24, 43], _gold)
          ..poly(const [14, 58, 34, 58, 38, 73, 32, 92, 16, 92, 10, 73], _gold)
          ..poly(const [18, 63, 30, 63, 33, 73, 29, 87, 19, 87, 15, 73], const Color(0xFFFFF3C4));
      case WishLook.goodFriday:
        const pale = Color(0xFFE3DAEA);
        ink
          ..oval(84, 190, 124, 54, const Color(0xFF4B4558))
          ..poly(const [79, 42, 89, 42, 89, 142, 79, 142], pale)
          ..poly(const [57, 68, 111, 68, 111, 78, 57, 78], pale);
      case WishLook.lamp:
        // A nilavilakku.
        ink
          ..line(80, 148, 80, 42, _brass, 7)
          ..dot(80, 38, 6, _brass)
          ..dot(80, 122, 9, _brass)
          ..dot(80, 100, 7, _brass)
          ..poly(const [70, 136, 90, 136, 106, 152, 54, 152], _brass)
          ..oval(80, 152, 34, 7, _brassDark)
          ..oval(80, 76, 38, 9, _brassDark)
          ..oval(80, 73, 38, 7, _brass)
          ..flame(48, 71, 20)
          ..flame(112, 71, 20)
          ..flame(64, 75, 17)
          ..flame(96, 75, 17);
      case WishLook.mayDay:
        for (var i = 0; i < 12; i++) {
          ink.tooth(82, 94, 46, 60, i * math.pi / 6, _gear);
        }
        ink
          ..circle(82, 94, 40, _gear, 17)
          ..circle(82, 94, 17, _gear, 7);
        for (var i = 0; i < 6; i++) {
          ink.spoke(82, 94, 20, 33, i * math.pi / 3, _gear, 6);
        }
      case WishLook.gandhi:
        ink
          ..circle(48, 94, 25, _frame, 5)
          ..circle(110, 94, 25, _frame, 5)
          ..bend(73, 90, 79, 82, 85, 90, _frame, 5)
          ..bend(24, 86, 14, 74, 6, 78, _frame, 4)
          ..bend(134, 86, 142, 76, 150, 78, _frame, 4)
          ..bend(36, 86, 41, 79, 49, 78, _white, 3)
          ..bend(98, 86, 103, 79, 111, 78, _white, 3);
      case WishLook.garland:
        for (var i = 0; i < 17; i++) {
          final t = i / 16, u = 1 - t;
          ink.dot(u * u * 4 + 2 * u * t * 64 + t * t * 124, -4 * u * u + 2 * u * t * 150 - 4 * t * t, 8,
              i.isOdd ? _yellow : _orange);
        }
        for (var i = 0; i < 4; i++) {
          ink.dot(64, 87 + i * 12, 7 - i * .7, i.isOdd ? _orange : _yellow);
        }
        ink.leaf(64, 130, 166, const Color(0xFF8CC152));
    }
  }

  @override
  bool shouldRepaint(FestivePainter old) => old.look != look || old.artWidth != artWidth || old.fall != fall;
}

/// The few shapes the pictures are made of.
class _Ink {
  _Ink(this.canvas);

  final Canvas canvas;

  Paint _fill(Color c) => Paint()..color = c;
  Paint _pen(Color c, double w) => Paint()
    ..color = c
    ..style = PaintingStyle.stroke
    ..strokeCap = StrokeCap.round
    ..strokeWidth = w;

  static Offset _at(double x, double y, double r, double a) => Offset(x + r * math.cos(a), y + r * math.sin(a));

  void dot(double x, double y, double r, Color c) => canvas.drawCircle(Offset(x, y), r, _fill(c));
  void circle(double x, double y, double r, Color c, double w) => canvas.drawCircle(Offset(x, y), r, _pen(c, w));
  void oval(double x, double y, double rx, double ry, Color c) =>
      canvas.drawOval(Rect.fromCenter(center: Offset(x, y), width: rx * 2, height: ry * 2), _fill(c));
  void line(double x1, double y1, double x2, double y2, Color c, double w) =>
      canvas.drawLine(Offset(x1, y1), Offset(x2, y2), _pen(c, w));
  void bend(double x1, double y1, double cx, double cy, double x2, double y2, Color c, double w) => canvas.drawPath(
      Path()
        ..moveTo(x1, y1)
        ..quadraticBezierTo(cx, cy, x2, y2),
      _pen(c, w));
  void arc(double x, double y, double r, double from, double sweep, Color c, double w) => canvas.drawArc(
      Rect.fromCircle(center: Offset(x, y), radius: r), from * math.pi / 180, sweep * math.pi / 180, false, _pen(c, w));
  void spoke(double x, double y, double r1, double r2, double a, Color c, double w) =>
      canvas.drawLine(_at(x, y, r1, a), _at(x, y, r2, a), _pen(c, w));

  /// [xy] is x, y, x, y…
  void poly(List<double> xy, Color c) =>
      _shape([for (var i = 0; i < xy.length; i += 2) Offset(xy[i], xy[i + 1])], c);
  void _shape(List<Offset> points, Color c) => canvas.drawPath(Path()..addPolygon(points, true), _fill(c));

  void tooth(double x, double y, double r1, double r2, double a, Color c) =>
      _shape([_at(x, y, r1, a - .13), _at(x, y, r2, a - .09), _at(x, y, r2, a + .09), _at(x, y, r1, a + .13)], c);

  void star(double x, double y, double r, double inner, Color light, Color dark) {
    for (var i = 0; i < 10; i++) {
      final a = -math.pi / 2 + i * math.pi / 5;
      _shape([
        Offset(x, y),
        _at(x, y, i.isOdd ? inner : r, a),
        _at(x, y, i.isOdd ? r : inner, a + math.pi / 5),
      ], i.isOdd ? dark : light);
    }
  }

  void burst(double x, double y, double r, int n, Color c) {
    for (var i = 0; i < n; i++) {
      final a = i * 2 * math.pi / n;
      spoke(x, y, r * .35, r * .82, a, c, 2);
      canvas.drawCircle(_at(x, y, r, a), 2.2, _fill(c));
    }
  }

  void petals(double x, double y, double r, int n, double size, Color c) {
    dot(x, y, r, c);
    for (var i = 0; i < n; i++) {
      canvas.drawCircle(_at(x, y, r, i * 2 * math.pi / n), size, _fill(c));
    }
  }

  void konna(double x, int n) {
    line(x, 0, x, 10 + n * 11, const Color(0xFF8DB35A), 2);
    for (var k = 0; k < n; k++) {
      final y = 16.0 + k * 11, r = 8.5 - 5 * k / n;
      dot(x - r * .8, y, r, _yellow);
      dot(x + r * .8, y + 4, r, const Color(0xFFFFE066));
    }
  }

  void flame(double x, double y, double h) {
    canvas.drawPath(
        Path()
          ..moveTo(x, y - h)
          ..cubicTo(x + h * .42, y - h * .45, x + h * .3, y, x, y)
          ..cubicTo(x - h * .3, y, x - h * .42, y - h * .45, x, y - h)
          ..close(),
        _fill(const Color(0xFFFFC94A)));
    oval(x, y - h * .28, h * .1, h * .2, const Color(0xFFFFF4C9));
  }

  void diya(double x, double y, double s) {
    dot(x, y - s * .55, s * 1.05, const Color(0x21FFC94A));
    canvas.drawPath(
        Path()
          ..moveTo(x - s, y)
          ..quadraticBezierTo(x, y + s * .3, x + s, y)
          ..quadraticBezierTo(x + s * .7, y + s * .8, x, y + s * .8)
          ..quadraticBezierTo(x - s * .7, y + s * .8, x - s, y)
          ..close(),
        _fill(const Color(0xFFD9623F)));
    oval(x, y + s * .03, s * .9, s * .14, const Color(0xFFF08A5D));
    flame(x, y, s * 1.05);
  }

  void balloon(double x, double y, Color c) {
    bend(x, y + 30, x, y + 60, 84, 176, const Color(0xFFCFC6F5), 1.5);
    oval(x, y, 21, 26, c);
    poly([x - 4, y + 31, x + 4, y + 31, x, y + 25], c);
    oval(x - 7, y - 10, 4, 7, const Color(0x55FFFFFF));
  }

  void leaf(double x, double top, double bottom, Color c) {
    final mid = top + (bottom - top) * .45;
    canvas.drawPath(
        Path()
          ..moveTo(x, top)
          ..quadraticBezierTo(x + 12, mid, x, bottom)
          ..quadraticBezierTo(x - 12, mid, x, top)
          ..close(),
        _fill(c));
  }
}
