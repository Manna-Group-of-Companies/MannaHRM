import 'package:flutter/material.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'package:manna_hr_app/core/punch_rules.dart' show isoDay;
import 'package:manna_hr_app/core/server_clock.dart';
import 'package:manna_hr_app/core/session.dart';
import 'package:manna_hr_app/core/wishes.dart';
import 'package:manna_hr_app/services/api.dart';
import 'package:manna_hr_app/ui/brand.dart';

/// What a wish is worked out from: the person's birth date and their holidays
/// on the day (null when the list could not be read — see `wishesFor`).
typedef WishInputs = ({String? birthDate, List<Map<String, dynamic>>? holidays});

/// The day's wishes for the signed-in person, on their home screen: a
/// birthday, a festival, or both on one card.
///
/// It sits **under** the Today card and is read on its own, after it, so a
/// slow or refused read costs nothing but the wish: the punch button is where
/// it always is, drawn before this has asked the site anything. A card with
/// nothing to say takes no space at all.
///
/// Closed, it stays closed for the rest of that day on this phone, for this
/// login — HR phones are shared.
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

class _WishCardState extends State<WishCard> {
  List<Wish> _wishes = const [];
  String _today = '';

  static String get _closedKey => 'wish.closed.${Session.I.employeeId}';

  @override
  void initState() {
    super.initState();
    _load();
  }

  static Future<WishInputs> _site(String today) async {
    final got = await Future.wait<Object?>([Api.birthDate(), Api.holidaysOn(today)]);
    return (birthDate: got[0] as String?, holidays: got[1] as List<Map<String, dynamic>>?);
  }

  Future<void> _load() async {
    final today = widget.today ?? isoDay(ServerClock.I.now());
    try {
      final prefs = await SharedPreferences.getInstance();
      if (prefs.getString(_closedKey) == today) return;
      final got = await (widget.read ?? _site)(today);
      if (!mounted) return;
      setState(() {
        _today = today;
        _wishes = wishesFor(
          today: today,
          birthDate: got.birthDate,
          name: '${Session.I.employee?['employee_name'] ?? ''}',
          holidays: got.holidays,
        );
      });
    } catch (_) {
      // A wish is a courtesy: a read that fails draws nothing.
    }
  }

  Future<void> _close() async {
    setState(() => _wishes = const []);
    try {
      final prefs = await SharedPreferences.getInstance();
      await prefs.setString(_closedKey, _today);
    } catch (_) {
      // Not remembered: it comes back the next time the home screen opens.
    }
  }

  @override
  Widget build(BuildContext context) {
    if (_wishes.isEmpty) return const SizedBox.shrink();
    return Padding(
      padding: widget.padding,
      child: Panel(
        padding: const EdgeInsets.fromLTRB(16, 14, 6, 14),
        child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
              for (final w in _wishes)
                Padding(
                  padding: const EdgeInsets.only(bottom: 8),
                  child: Row(children: [
                    IconBadge(
                      w.kind == WishKind.birthday ? Icons.cake_rounded : Icons.celebration_rounded,
                      color: w.kind == WishKind.birthday ? kTilePurple : kTileOrange,
                      size: 40,
                    ),
                    const SizedBox(width: 12),
                    Expanded(child: Text(w.title, style: serif(19))),
                  ]),
                ),
              const Text(kWishFrom, style: TextStyle(fontSize: 13, fontWeight: FontWeight.w500, color: kInk2)),
            ]),
          ),
          IconButton(
            onPressed: _close,
            tooltip: 'Close',
            visualDensity: VisualDensity.compact,
            icon: const Icon(Icons.close_rounded, size: 20, color: kFaint),
          ),
        ]),
      ),
    );
  }
}
