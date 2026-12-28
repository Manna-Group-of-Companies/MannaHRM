import 'dart:math' as math;

import 'package:flutter/material.dart';

import 'package:manna_hr_app/core/punch_rules.dart' show isoDay;
import 'package:manna_hr_app/core/server_clock.dart';
import 'package:manna_hr_app/core/session.dart';
import 'package:manna_hr_app/core/wishes.dart';
import 'package:manna_hr_app/services/api.dart';
import 'package:manna_hr_app/ui/brand.dart';
import 'package:manna_hr_app/ui/festive.dart';

/// What a wish is worked out from: the person's birth date and their holidays
/// in the day's month (null when the list could not be read — see `wishesFor`).
typedef WishInputs = ({String? birthDate, List<Map<String, dynamic>>? holidays});

/// The day's wishes for the signed-in person, on their home screen: a
/// birthday, a festival, or both on one card.
///
/// Each festival has its own colours and picture (`ui/festive.dart`). They come
/// by themselves on the day (Christmas and Onam from the 1st of their month) and
/// go with it: a phone left open overnight looks
/// again when the app is next brought to the front. Something falls over the
/// card once as it arrives and then it is still — never under a phone set to
/// reduce motion.
///
/// It sits **under** the Today card and is read on its own, after it, so a
/// slow or refused read costs nothing but the wish: the punch button is where
/// it always is, drawn before this has asked the site anything. A card with
/// nothing to say takes no space at all.
///
/// Closed, it stays closed until the app is next opened — started again, or
/// brought back to the front (asked for 22 December 2026) — and only for this
/// login, because HR phones are shared.
class WishCard extends StatefulWidget {
  const WishCard({super.key, this.padding = EdgeInsets.zero, this.read, this.today});

  final EdgeInsetsGeometry padding;

  /// The reads, for tests; left out, the site.
  final Future<WishInputs> Function(String today)? read;

  /// YYYY-MM-DD, for tests; left out, the site's clock.
  final String? today;

  @override
  State<WishCard> createState() => _WishCardState();
}

class _WishCardState extends State<WishCard> with SingleTickerProviderStateMixin, WidgetsBindingObserver {
  late final AnimationController _fall;
  List<Wish> _wishes = const [];
  String _today = '';

  /// The day last looked up, whether or not it had a wish.
  String _asked = '';

  /// Who closed which day's wish, '' for nobody. Kept in memory and not on the
  /// phone, so starting the app again forgets it.
  static String _closed = '';

  /// Leaving the app forgets it too. Not this card's own observer: the card may
  /// be off the screen, on another tab, when the app is left.
  static AppLifecycleListener? _leaving;

  static String _closing(String day) => '${Session.I.employeeId}|$day';

  /// Whether the app has really been left, and not only covered for a moment
  /// by a permission box or the notification shade.
  bool _left = false;

  @override
  void initState() {
    super.initState();
    // Made here, not on first use: on most days nothing is wished, and first use
    // would then be dispose, where a ticker may no longer be made.
    _fall = AnimationController(vsync: this, duration: const Duration(seconds: 6));
    WidgetsBinding.instance.addObserver(this);
    _load();
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _fall.dispose();
    super.dispose();
  }

  String get _day => widget.today ?? isoDay(ServerClock.I.now());

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.paused) _left = true;
    if (state != AppLifecycleState.resumed || !_left) return;
    _left = false;
    if (_day != _asked) {
      // Yesterday's wish goes first, so a read that fails cannot leave it up.
      setState(() => _wishes = const []);
    }
    if (_wishes.isEmpty) {
      _load();
    } else {
      _arrive();
    }
  }

  static Future<WishInputs> _site(String today) async {
    final got = await Future.wait<Object?>([Api.birthDate(), Api.holidaysInMonth(today)]);
    return (birthDate: got[0] as String?, holidays: got[1] as List<Map<String, dynamic>>?);
  }

  Future<void> _load() async {
    final today = _asked = _day;
    try {
      if (_closed == _closing(today)) return;
      final got = await (widget.read ?? _site)(today);
      if (!mounted || today != _asked) return;
      setState(() {
        _today = today;
        _wishes = wishesFor(
          today: today,
          birthDate: got.birthDate,
          name: '${Session.I.employee?['employee_name'] ?? ''}',
          holidays: got.holidays,
        );
      });
      _arrive();
    } catch (_) {
      // A wish is a courtesy: a read that fails draws nothing.
    }
  }

  void _arrive() {
    if (_wishes.isNotEmpty && !MediaQuery.disableAnimationsOf(context)) _fall.forward(from: 0);
  }

  void _close() {
    _closed = _closing(_today);
    _leaving ??= AppLifecycleListener(onPause: () => _closed = '');
    setState(() => _wishes = const []);
  }

  /// The largest size, 22 down to 14, at which no word of [title] is wider than
  /// [width] — a long name is written smaller, never broken in two.
  static double _titleSize(BuildContext context, String title, double width) {
    final scaler = MediaQuery.textScalerOf(context);
    // What the Text inherits is measured too: the theme's letter spacing is
    // enough to push a name's last letter onto a line of its own.
    final base = DefaultTextStyle.of(context).style;
    double widest(double size) => title.split(' ').fold(0.0, (w, word) {
          final p = TextPainter(
            text: TextSpan(text: word, style: base.merge(serif(size))),
            textDirection: TextDirection.ltr,
            textScaler: scaler,
          )..layout();
          final got = math.max(w, p.width);
          p.dispose();
          return got;
        });
    var size = 22.0;
    while (size > 14 && widest(size) > width) {
      size -= 1;
    }
    return size;
  }

  @override
  Widget build(BuildContext context) {
    if (_wishes.isEmpty) return const SizedBox.shrink();
    // A birthday on a festival is the birthday's card: it is listed first.
    final look = _wishes.first.look;
    final style = FestiveStyle.of(look);
    // Large system text needs the whole width; the picture gives way to it.
    final roomy = MediaQuery.textScalerOf(context).scale(20) <= 26;
    return Padding(
      padding: widget.padding,
      child: Material(
        color: style.ground,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(18),
          side: BorderSide(color: style.ground == kCard ? kCardLine : Colors.transparent),
        ),
        clipBehavior: Clip.antiAlias,
        child: LayoutBuilder(builder: (context, box) {
          final art = roomy ? math.min(kFestiveArt.width, box.maxWidth * .42) : 0.0;
          final right = roomy ? art + 6 : 48.0;
          return Stack(children: [
            Positioned.fill(
              child: RepaintBoundary(child: CustomPaint(painter: FestivePainter(look, artWidth: art, fall: _fall))),
            ),
            ConstrainedBox(
              constraints: BoxConstraints(
                minWidth: box.maxWidth,
                minHeight: art * kFestiveArt.height / kFestiveArt.width,
              ),
              child: Padding(
                padding: EdgeInsets.fromLTRB(20, 18, right, 18),
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  mainAxisAlignment: MainAxisAlignment.center,
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    for (final w in _wishes)
                      Padding(
                        padding: const EdgeInsets.only(bottom: 8),
                        child: Text(
                          w.title,
                          style: serif(_titleSize(context, w.title, box.maxWidth - 20 - right), color: style.text),
                        ),
                      ),
                    Text(kWishFrom, style: TextStyle(fontSize: 13, fontWeight: FontWeight.w500, color: style.soft)),
                  ],
                ),
              ),
            ),
            Positioned(
              top: 0,
              right: 0,
              child: IconButton(
                onPressed: _close,
                tooltip: 'Close',
                icon: Icon(Icons.close_rounded, size: 20, color: style.text),
              ),
            ),
          ]);
        }),
      ),
    );
  }
}
