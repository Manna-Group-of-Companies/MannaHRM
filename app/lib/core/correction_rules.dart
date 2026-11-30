/// What the correction sheet will not send, said before the press.
///
/// HR, 30 November 2026: Paul Sunny's correction asked for 21:30 at 15:15. The
/// sheet's clock dial offers AM and PM, and the time picked is kept and sent in
/// 24-hour form — 9:30 PM as 21:30, 9:30 AM as 09:30 (`test/correction_time_test.dart`
/// drives the real dial to hold it to that). Whichever was picked, a time that
/// has not come yet is not a punch anybody made, so the sheet refuses it and
/// names the morning it may have meant. The site refuses the same
/// (`manna_hr/correctiontime.py`); this only says it first, and kindly.
///
/// Pure — `test/correction_rules_test.dart`.
library;

import 'package:manna_hr_app/core/punch_rules.dart';

/// How far past now a time may be, for a phone whose idea of the site's clock
/// is a little out. The site allows the same.
const Duration kFutureGrace = Duration(minutes: 5);

/// `21:30` — the 24-hour form the sheet shows and sends, from a picked hour
/// (0–23, as the dial hands it over) and minute.
String hhmm(int hour, int minute) =>
    '${hour.toString().padLeft(2, '0')}:${minute.toString().padLeft(2, '0')}';

/// `9:30 PM` for minute 1290 of the day.
String clock12(int minuteOfDay) {
  final h = minuteOfDay ~/ 60;
  final m = (minuteOfDay % 60).toString().padLeft(2, '0');
  return '${h % 12 == 0 ? 12 : h % 12}:$m ${h >= 12 ? 'PM' : 'AM'}';
}

/// `21:30 (9:30 PM)` — the time as the box shows it, and as the dial read it.
String _both(int minuteOfDay) => '${hhmm(minuteOfDay ~/ 60, minuteOfDay % 60)} (${clock12(minuteOfDay)})';

/// Why these times cannot be asked for yet, or null. Only today can hold a
/// time that has not come: [iso] is the day being corrected, [now] the site's
/// clock as the app knows it.
String? notYetCome({required String iso, int? inMinute, int? outMinute, required DateTime now}) {
  if (iso != isoDay(now)) return null;
  final limit = minuteOfDay(now) + kFutureGrace.inMinutes;
  for (final (label, m) in [('punch-in', inMinute), ('punch-out', outMinute)]) {
    if (m == null || m <= limit) continue;
    var said = 'The $label time ${_both(m)} has not come yet today.';
    if (m >= 12 * 60 && m - 12 * 60 <= limit) said += ' Did you mean ${_both(m - 12 * 60)}?';
    return said;
  }
  return null;
}
