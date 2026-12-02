import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'package:manna_hr_app/core/session.dart';
import 'package:manna_hr_app/core/wishes.dart';
import 'package:manna_hr_app/screens/wish_card.dart';

/// The group's list as the site holds it for 2026-27: every Sunday a week off,
/// and the festivals by name.
const _list = [
  {'holiday_date': '2026-04-03', 'description': 'Good Friday', 'weekly_off': 0},
  {'holiday_date': '2026-04-15', 'description': 'Vishu', 'weekly_off': 0},
  {'holiday_date': '2026-08-25', 'description': 'Onam - Uthradam', 'weekly_off': 0},
  {'holiday_date': '2026-08-26', 'description': 'Onam - Thiruvonam', 'weekly_off': 0},
  {'holiday_date': '2026-12-06', 'description': 'Sunday', 'weekly_off': 1},
  {'holiday_date': '2026-12-25', 'description': 'Christmas', 'weekly_off': 0},
  {'holiday_date': '2027-01-26', 'description': 'Republic Day', 'weekly_off': 0},
];

List<String> _titles(String today, {String? born, List<Map<String, dynamic>>? holidays = _list}) =>
    wishesFor(today: today, birthDate: born, name: 'Anand Krishnan', holidays: holidays).map((w) => w.title).toList();

void main() {
  group('birthdays', () {
    test('a birthday wish shows only on the person own birthday', () {
      expect(_titles('2026-12-02', born: '1990-12-02'), ['Happy birthday, Anand!']);
      expect(_titles('2026-12-01', born: '1990-12-02'), isEmpty);
      expect(_titles('2026-12-03', born: '1990-12-02'), isEmpty);
      expect(_titles('2026-11-02', born: '1990-12-02'), isEmpty);
    });

    test('a 29 February birthday is wished on 28 February in a year without one', () {
      expect(isBirthday('1992-02-29', '2027-02-28'), isTrue);
      expect(isBirthday('1992-02-29', '2027-03-01'), isFalse);
      expect(isBirthday('1992-02-29', '2028-02-29'), isTrue);
      expect(isBirthday('1992-02-29', '2028-02-28'), isFalse);
    });

    test('nobody is wished a birthday when the record has no birth date, or one this year', () {
      expect(isBirthday(null, '2026-12-02'), isFalse);
      expect(isBirthday('', '2026-12-02'), isFalse);
      expect(isBirthday('2026-12-02', '2026-12-02'), isFalse);
    });
  });

  group('festivals', () {
    test('Christmas on the holiday list is wished Merry Christmas on 25 December only', () {
      expect(_titles('2026-12-25'), ['Merry Christmas, Anand!']);
      expect(_titles('2026-12-24'), isEmpty);
      expect(_titles('2026-12-26'), isEmpty);
    });

    test('every named festival on the holiday list is wished on its own day', () {
      expect(_titles('2026-04-15'), ['Happy Vishu, Anand!']);
      expect(_titles('2027-01-26'), ['Happy Republic Day, Anand!']);
    });

    test('both days of Onam are wished as Onam', () {
      expect(_titles('2026-08-25'), ['Happy Onam, Anand!']);
      expect(_titles('2026-08-26'), ['Happy Onam, Anand!']);
    });

    test('Good Friday is never wished a happy one', () {
      expect(_titles('2026-04-03'), ['A blessed Good Friday, Anand!']);
    });

    test('a Sunday or weekly off on the holiday list is not a festival', () {
      expect(_titles('2026-12-06'), isEmpty);
      expect(festivalName('Saturday'), '');
      expect(festivalName('Weekly Off'), '');
      expect(festivalName('Holiday'), '');
    });

    test('a festival that falls on a Sunday is still wished, though the site marks it a week off', () {
      final list = [
        {'holiday_date': '2022-12-25', 'description': 'Christmas', 'weekly_off': 1},
      ];
      expect(_titles('2022-12-25', holidays: list), ['Merry Christmas, Anand!']);
    });

    test('a description typed on the desk is wished without its HTML', () {
      final list = [
        {'holiday_date': '2026-10-20', 'description': '<div class="ql-editor"><p>Deepavali</p></div>'},
      ];
      expect(_titles('2026-10-20', holidays: list), ['Happy Deepavali, Anand!']);
    });

    test('a day HR left off a list that was read is not wished from the built-in days', () {
      // 15 August is a built-in day; this list was read and does not carry it.
      expect(_titles('2026-08-15'), isEmpty);
    });

    test('a holiday list that could not be read falls back to the built-in fixed days', () {
      expect(_titles('2026-12-25', holidays: null), ['Merry Christmas, Anand!']);
      expect(_titles('2026-08-15', holidays: null), ['Happy Independence Day, Anand!']);
      expect(_titles('2026-04-15', holidays: null), isEmpty);
    });

    test('New Year is wished on 1 January though it is not on the holiday list, and only once if it is', () {
      expect(_titles('2027-01-01'), ['Happy New Year, Anand!']);
      expect(_titles('2027-01-01', holidays: null), ['Happy New Year, Anand!']);
      final listed = [
        {'holiday_date': '2027-01-01', 'description': 'New Year'},
      ];
      expect(_titles('2027-01-01', holidays: listed), ['Happy New Year, Anand!']);
    });
  });

  test('a birthday on a festival gets both wishes, the birthday first', () {
    expect(_titles('2026-12-25', born: '1988-12-25'), ['Happy birthday, Anand!', 'Merry Christmas, Anand!']);
  });

  test('a record with no name is still wished, without one', () {
    expect(wishesFor(today: '2026-12-25', holidays: _list, name: '').single.title, 'Merry Christmas!');
  });

  group('the card', () {
    setUp(() {
      SharedPreferences.setMockInitialValues({});
      Session.I.employee = {'name': 'HR-EMP-1', 'employee_name': 'Anand Krishnan'};
    });
    tearDown(() => Session.I.employee = null);

    Future<void> show(WidgetTester t, String today, Future<WishInputs> Function(String) read) async {
      await t.pumpWidget(MaterialApp(home: Scaffold(body: WishCard(today: today, read: read))));
      await t.pumpAndSettle();
    }

    Future<WishInputs> birthday(String _) async => (birthDate: '1990-12-02', holidays: const <Map<String, dynamic>>[]);

    testWidgets('the wish card shows the birthday on the person own birthday', (t) async {
      await show(t, '2026-12-02', birthday);
      expect(find.text('Happy birthday, Anand!'), findsOneWidget);
      expect(find.text(kWishFrom), findsOneWidget);
    });

    testWidgets('the wish card takes no space on a day with nothing to wish', (t) async {
      await show(t, '2026-12-03', birthday);
      expect(find.byType(Text), findsNothing);
      expect(t.getSize(find.byType(WishCard)).height, 0);
    });

    testWidgets('a wish card whose reads fail draws nothing', (t) async {
      await show(t, '2026-12-02', (_) async => throw Exception('no signal'));
      expect(find.byType(Text), findsNothing);
    });

    testWidgets('a closed wish stays closed for the rest of that day, and only that day', (t) async {
      await show(t, '2026-12-02', birthday);
      await t.tap(find.byTooltip('Close'));
      await t.pumpAndSettle();
      expect(find.text('Happy birthday, Anand!'), findsNothing);

      // The home screen opened again the same day.
      await t.pumpWidget(const SizedBox());
      await show(t, '2026-12-02', birthday);
      expect(find.text('Happy birthday, Anand!'), findsNothing);

      // Christmas is another day, and is wished.
      await t.pumpWidget(const SizedBox());
      await show(t, '2026-12-25', (_) async => (birthDate: null, holidays: null));
      expect(find.text('Merry Christmas, Anand!'), findsOneWidget);
    });

    testWidgets('a wish closed by one login on a shared phone still shows for the next', (t) async {
      await show(t, '2026-12-02', birthday);
      await t.tap(find.byTooltip('Close'));
      await t.pumpAndSettle();

      Session.I.employee = {'name': 'HR-EMP-2', 'employee_name': 'Priya Menon'};
      await t.pumpWidget(const SizedBox());
      await show(t, '2026-12-02', birthday);
      expect(find.text('Happy birthday, Priya!'), findsOneWidget);
    });
  });
}
