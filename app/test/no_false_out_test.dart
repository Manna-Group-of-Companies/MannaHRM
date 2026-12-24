import 'package:flutter_test/flutter_test.dart';

import 'package:manna_hr_app/core/day.dart';
import 'package:manna_hr_app/core/punch_rules.dart';
import 'package:manna_hr_app/core/roster.dart';

/// Nobody is shown punched out in the middle of their day (HR, 30 November
/// 2026). Pure: the employee's card and month, and HR's day view.
void main() {
  const today = '2026-11-30';
  const yesterday = '2026-11-29';
  Map<String, dynamic> row(String time, String type, {String device = 'MOBILE-HR-EMP-1'}) =>
      {'name': '$time$type', 'employee': 'HR-EMP-1', 'time': time, 'log_type': type, 'device_id': device};

  RosterDay dayOf(String iso, List<Map<String, dynamic>> punches, {DateTime? now}) => monthRoster(
        ym: iso.substring(0, 7),
        punches: punches,
        leave: const [],
        holidays: const [],
        corrections: const [],
        today: today,
        now: now ?? DateTime(2026, 11, 30, 15),
      ).firstWhere((r) => r.iso == iso);

  group("the employee's own month", () {
    test('back from lunch today reads still in, not out at lunch', () {
      final d = dayOf(today, [
        row('$today 09:00:00', 'IN'),
        row('$today 13:00:00', 'OUT'),
        row('$today 13:45:00', 'IN'),
      ]);
      expect(d.outAt, '');
      expect(d.inAt, '$today 09:00:00');
      expect(d.label, 'Still in');
    });

    test('the same punches on a day that is over keep their punch-out', () {
      final d = dayOf('2026-11-27', [
        row('2026-11-27 09:00:00', 'IN'),
        row('2026-11-27 13:00:00', 'OUT'),
        row('2026-11-27 13:45:00', 'IN'),
      ]);
      expect(d.outAt, '2026-11-27 13:00:00');
    });

    test('a finger read twice on a day that is over is a missing punch-out, not a full day', () {
      final d = dayOf('2026-11-27', [row('2026-11-27 17:50:05', 'IN'), row('2026-11-27 17:50:31', 'OUT')]);
      expect(d.label, 'No punch-out');
      expect(d.outAt, '');
      expect(d.hours, '');
    });

    test('a real punch-out today is still a punch-out', () {
      final d = dayOf(today, [row('$today 09:00:00', 'IN'), row('$today 18:00:00', 'OUT')]);
      expect(d.outAt, '$today 18:00:00');
    });
  });

  group("HR's day view", () {
    Punch p(String time, String type, {String device = ''}) =>
        Punch(id: time, employee: 'E1', time: time, logType: type, device: device);
    final people = [const Person(id: 'E1', name: 'Person E1', company: 'Manna Rubber', holidayList: '')];
    PersonDay on(String date, List<Punch> punches) =>
        DayView.build(date: date, today: today, people: people, punches: punches, leaves: const []).people.single;

    test('in at the gate and again on the phone today is still in, not gone at the second punch', () {
      final d = on(today, [p('$today 08:55:00', 'IN'), p('$today 09:20:00', 'IN')]);
      expect(d.lastOut, '');
      expect(d.state, DayState.inOnly);
    });

    test('a day that is over still pairs its first and last punch, whatever the keys', () {
      final d = on('2026-11-27', [p('2026-11-27 08:55:00', 'IN'), p('2026-11-27 18:02:00', 'IN')]);
      expect(d.lastOut, '18:02');
    });

    test('today, a punch that says OUT is a punch-out', () {
      final d = on(today, [p('$today 08:55:00', 'IN'), p('$today 13:00:00', 'OUT')]);
      expect(d.lastOut, '13:00');
    });

    test('today, punches with no key at all pair as before, since they say nothing', () {
      final d = on(today, [p('$today 08:55:00', ''), p('$today 18:00:00', '')]);
      expect(d.lastOut, '18:00');
    });
  });

  group('the one-direction machines', () {
    test("an arrival on 692 keyed OUT is an arrival, so the card's next punch is OUT", () {
      final day = keyedByMachine([row('$today 09:02:00', 'OUT', device: 'BIO-6426150300692')]);
      expect(day.single['log_type'], 'IN');
      expect(nextLogType(day), kLogOut);
    });

    test('a punch from any other device keeps its key', () {
      final r = row('$today 09:02:00', 'OUT');
      expect(keyedByMachine([r]).single, same(r));
    });

    test("a 24-hour shift's arrival on 692 yesterday keeps somebody in this morning", () {
      final arrival = [row('$yesterday 09:00:00', 'OUT', device: 'BIO-6426150300692')];
      expect(stillOnNight(arrival, DateTime(2026, 11, 30, 8, 30)), isTrue);
      expect(stillOnNight(arrival, DateTime(2026, 11, 30, 10, 30)), isFalse, reason: 'past 25 hours');
    });

    test("yesterday's daytime punch-in on the phone does not keep anybody in today", () {
      expect(stillOnNight([row('$yesterday 08:00:00', 'IN')], DateTime(2026, 11, 30, 7)), isFalse);
    });

    test('an evening punch-in is still a night shift, as before', () {
      expect(stillOnNight([row('$yesterday 20:30:00', 'IN')], DateTime(2026, 11, 30, 6)), isTrue);
      expect(stillOnNight([row('$yesterday 20:30:00', 'OUT')], DateTime(2026, 11, 30, 6)), isFalse);
    });
  });
}
