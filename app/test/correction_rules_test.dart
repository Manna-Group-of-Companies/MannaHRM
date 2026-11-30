import 'package:flutter_test/flutter_test.dart';

import 'package:manna_hr_app/core/correction_rules.dart';
import 'package:manna_hr_app/core/roster.dart';

/// HR, 30 November 2026: Paul Sunny asked for 21:30 at 15:15 — 9:30 PM for
/// 9:30 AM — and once it was approved his own 12:01 still read as his In.
void main() {
  final now = DateTime(2026, 11, 30, 15, 15);
  const today = '2026-11-30';

  group('a time that has not come yet', () {
    test('is refused today whichever AM or PM was picked, naming the morning it may have meant', () {
      final said = notYetCome(iso: today, inMinute: 21 * 60 + 30, now: now);
      expect(said, contains('21:30 (9:30 PM) has not come yet today'));
      expect(said, contains('Did you mean 09:30 (9:30 AM)?'));
    });

    test('a time already gone today is taken', () {
      expect(notYetCome(iso: today, inMinute: 9 * 60 + 30, outMinute: 15 * 60, now: now), isNull);
    });

    test('a minute or two ahead is taken, for a phone whose clock is a little out', () {
      expect(notYetCome(iso: today, outMinute: 15 * 60 + 18, now: now), isNull);
    });

    test('an evening on a past day is taken', () {
      expect(notYetCome(iso: '2026-11-28', inMinute: 21 * 60 + 30, now: now), isNull);
    });

    test('a morning still to come is not offered as the meaning', () {
      final said = notYetCome(iso: today, inMinute: 23 * 60, now: DateTime(2026, 11, 30, 10));
      expect(said, isNotNull);
      expect(said, isNot(contains('Did you mean')));
    });
  });

  test('the box and the site get 24-hour time: 9:30 AM is 09:30, 12 AM is 00:00, 12 PM is 12:00', () {
    expect(hhmm(9, 30), '09:30');
    expect(hhmm(21, 30), '21:30');
    expect(hhmm(0, 0), '00:00');
    expect(hhmm(12, 0), '12:00');
  });

  test("the refusal reads the time back as the dial showed it, with AM or PM", () {
    expect(clock12(21 * 60 + 30), '9:30 PM');
    expect(clock12(8 * 60 + 30), '8:30 AM');
    expect(clock12(0), '12:00 AM');
    expect(clock12(12 * 60 + 1), '12:01 PM');
  });

  group('a punch an approved correction set aside', () {
    Map<String, dynamic> row(String time, String type, {int skip = 0, String device = 'PHONE'}) =>
        {'name': time, 'employee': 'E1', 'time': time, 'log_type': type, 'skip_auto_attendance': skip, 'device_id': device};

    test("is not the day's In: the approved 09:30 is", () {
      final days = monthRoster(
        ym: '2026-11',
        punches: [
          row('2026-11-28 12:01:00', 'IN', skip: 1),
          row('2026-11-28 09:30:00', 'IN', device: 'REG-hr@example.invalid'),
          row('2026-11-28 18:00:00', 'OUT'),
        ],
        leave: const [],
        holidays: const [],
        corrections: const [],
        today: today,
        now: now,
      );
      final d = days.firstWhere((r) => r.iso == '2026-11-28');
      expect(d.inAt, '2026-11-28 09:30:00');
      expect(d.outAt, '2026-11-28 18:00:00');
    });

    test('a day of nothing but set-aside punches is still shown as it is', () {
      final day = [row('2026-11-28 12:01:00', 'IN', skip: 1)];
      expect(livePunches(day), day);
    });
  });
}
