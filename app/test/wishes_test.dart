import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'package:manna_hr_app/core/session.dart';
import 'package:manna_hr_app/core/wishes.dart';
import 'package:manna_hr_app/screens/wish_card.dart';
import 'package:manna_hr_app/ui/festive.dart';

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
      expect(_titles('2026-12-01', born: '1990-12-02', holidays: const []), isEmpty);
      expect(_titles('2026-12-03', born: '1990-12-02', holidays: const []), isEmpty);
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
    test('Christmas is wished from 1 December until the day, and not after it', () {
      expect(_titles('2026-11-30'), isEmpty);
      for (final day in ['01', '06', '24', '25']) {
        expect(_titles('2026-12-$day'), ['Merry Christmas, Anand!'], reason: day);
      }
      expect(_titles('2026-12-26'), isEmpty);
      // With no list to read, too.
      expect(_titles('2026-12-01', holidays: null), ['Merry Christmas, Anand!']);
      expect(_titles('2026-12-26', holidays: null), isEmpty);
    });

    test('Onam is wished from the 1st of the month it falls in until Thiruvonam', () {
      expect(_titles('2026-07-31'), isEmpty);
      expect(_titles('2026-08-01'), ['Happy Onam, Anand!']);
      expect(_titles('2026-08-26'), ['Happy Onam, Anand!']);
      expect(_titles('2026-08-27'), isEmpty);
    });

    test('only Christmas and Onam start early', () {
      expect(_titles('2026-04-01'), isEmpty);
      expect(_titles('2026-04-14'), isEmpty);
      expect(_titles('2027-01-25'), isEmpty);
    });

    test('a birthday or another festival in the month has its day to itself', () {
      final list = [
        ..._list,
        {'holiday_date': '2026-08-15', 'description': 'Independence Day'},
      ];
      expect(_titles('2026-08-15', holidays: list), ['Happy Independence Day, Anand!']);
      expect(_titles('2026-08-16', holidays: list), ['Happy Onam, Anand!']);
      expect(_titles('2026-12-02', born: '1990-12-02'), ['Happy birthday, Anand!']);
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
      final sunday = [
        {'holiday_date': '2026-12-06', 'description': 'Sunday', 'weekly_off': 1},
      ];
      expect(_titles('2026-12-06', holidays: sunday), isEmpty);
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
      // Onam, later that month, is what is wished instead.
      expect(_titles('2026-08-15'), ['Happy Onam, Anand!']);
      expect(_titles('2026-08-15', holidays: const []), isEmpty);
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

  group('looks', () {
    test('every festival is drawn in its own look, whichever way HR spells it', () {
      const names = {
        'Christmas': WishLook.christmas,
        "New Year's Day": WishLook.newYear,
        'Onam - Thiruvonam': WishLook.onam,
        'Vishu': WishLook.vishu,
        'Republic Day': WishLook.national,
        'Independence Day': WishLook.national,
        'Deepavali': WishLook.deepavali,
        'Diwali': WishLook.deepavali,
        'Eid-ul-Fitr': WishLook.eid,
        'Id-ul-Fitr': WishLook.eid,
        'Bakrid': WishLook.eid,
        'Bakrid (Eid al-Adha)': WishLook.eid,
        'Islamic New Year': WishLook.eid,
        'Good Friday': WishLook.goodFriday,
        'Mahanavami': WishLook.lamp,
        'Vijayadasami': WishLook.lamp,
        'May Day': WishLook.mayDay,
        'Gandhi Jayanti': WishLook.gandhi,
      };
      names.forEach((name, look) => expect(lookFor(name), look, reason: name));
    });

    test('a festival nobody drew a look for still gets the garland', () {
      expect(lookFor('Ugadi'), WishLook.garland);
      // "Eid" inside another word is not Eid.
      expect(lookFor('Foreidday'), WishLook.garland);
    });

    test('nothing falls over a Good Friday card', () {
      expect(FestiveStyle.of(WishLook.goodFriday).falling, isEmpty);
    });

    test('Eid is wished Eid Mubarak, and Muharram is never wished a happy one', () {
      expect(festivalGreeting('Bakrid'), 'Eid Mubarak');
      expect(festivalGreeting('Eid-ul-Fitr'), 'Eid Mubarak');
      expect(festivalGreeting('Muharram'), 'A blessed Muharram');
    });

    test('the words on every look are readable on its colour', () {
      double ratio(Color a, Color b) {
        final x = a.computeLuminance(), y = b.computeLuminance();
        return (x > y ? x + .05 : y + .05) / (x > y ? y + .05 : x + .05);
      }

      for (final look in WishLook.values) {
        final s = FestiveStyle.of(look);
        expect(ratio(s.text, s.ground), greaterThan(4.5), reason: '$look');
        expect(ratio(s.soft, s.ground), greaterThan(4.5), reason: '$look');
      }
    });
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

    void leaveAndOpen(WidgetTester t) {
      for (final s in [
        AppLifecycleState.inactive,
        AppLifecycleState.hidden,
        AppLifecycleState.paused,
        AppLifecycleState.hidden,
        AppLifecycleState.inactive,
        AppLifecycleState.resumed,
      ]) {
        t.binding.handleAppLifecycleStateChanged(s);
      }
    }

    testWidgets('a closed wish comes back when the app is next opened, and not before', (t) async {
      await show(t, '2026-12-02', birthday);
      await t.tap(find.byTooltip('Close'));
      await t.pumpAndSettle();
      expect(find.text('Happy birthday, Anand!'), findsNothing);

      // Another tab and back is not opening the app.
      await t.pumpWidget(const SizedBox());
      await show(t, '2026-12-02', birthday);
      expect(find.text('Happy birthday, Anand!'), findsNothing);

      // Nor is a permission box over it.
      t.binding.handleAppLifecycleStateChanged(AppLifecycleState.inactive);
      t.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
      await t.pumpAndSettle();
      expect(find.text('Happy birthday, Anand!'), findsNothing);

      leaveAndOpen(t);
      await t.pumpAndSettle();
      expect(find.text('Happy birthday, Anand!'), findsOneWidget);
    });

    testWidgets('a wish closed before leaving from another tab is back when the app is opened', (t) async {
      await show(t, '2026-12-02', birthday);
      await t.tap(find.byTooltip('Close'));
      await t.pumpWidget(const SizedBox());
      leaveAndOpen(t);
      await show(t, '2026-12-02', birthday);
      expect(find.text('Happy birthday, Anand!'), findsOneWidget);
    });

    testWidgets('every look fits a small phone, a large one, a tablet and large text', (t) async {
      addTearDown(t.view.reset);
      t.view.devicePixelRatio = 1;
      for (final name in ['Christmas', 'New Year', 'Onam', 'Vishu', 'Republic Day', 'Deepavali', 'Eid', 'Good Friday',
          'Vijayadashami', 'May Day', 'Gandhi Jayanti', 'Ugadi']) {
        for (final (width, scale) in [(320.0, 1.0), (412.0, 1.0), (800.0, 1.0), (360.0, 2.0)]) {
          t.view.physicalSize = Size(width, 900);
          await t.pumpWidget(const SizedBox());
          await t.pumpWidget(MaterialApp(
            home: MediaQuery(
              data: MediaQueryData(size: Size(width, 900), textScaler: TextScaler.linear(scale)),
              child: Scaffold(
                body: ListView(children: [
                  WishCard(
                    today: '2027-03-10',
                    read: (_) async => (
                      birthDate: null,
                      holidays: [
                        {'holiday_date': '2027-03-10', 'description': name}
                      ],
                    ),
                  ),
                ]),
              ),
            ),
          ));
          await t.pumpAndSettle();
          expect(find.text(kWishFrom), findsOneWidget, reason: '$name at $width');
          expect(t.takeException(), isNull, reason: '$name at $width');
        }
      }
    });

    testWidgets('a long name on a small phone is written smaller, never broken in two', (t) async {
      addTearDown(t.view.reset);
      t.view.devicePixelRatio = 1;
      t.view.physicalSize = const Size(360, 780);
      Session.I.employee = {'name': 'HR-EMP-1', 'employee_name': 'Anandakris Pillai'};
      await show(t, '2026-12-02', birthday);
      final title = find.text('Happy birthday, Anandakris!');
      final width = t.getSize(find.ancestor(of: title, matching: find.byType(Column)).first).width;
      final word = TextPainter(
        text: TextSpan(text: 'Anandakris!', style: t.widget<Text>(title).style),
        textDirection: TextDirection.ltr,
      )..layout();
      expect(word.width, lessThanOrEqualTo(width + .01));
      expect(t.widget<Text>(title).style!.fontSize, lessThan(22));
    });

    testWidgets('a wish goes when the app is opened again after its day', (t) async {
      final read = <String>[];
      var day = '2026-12-25';
      late StateSetter set;
      await t.pumpWidget(MaterialApp(
        home: Scaffold(
          body: StatefulBuilder(builder: (_, s) {
            set = s;
            return WishCard(
              today: day,
              read: (d) async {
                read.add(d);
                return (birthDate: null, holidays: null);
              },
            );
          }),
        ),
      ));
      await t.pumpAndSettle();
      expect(find.text('Merry Christmas, Anand!'), findsOneWidget);

      set(() => day = '2026-12-26');
      await t.pump();
      leaveAndOpen(t);
      await t.pumpAndSettle();
      expect(find.text('Merry Christmas, Anand!'), findsNothing);
      expect(read, ['2026-12-25', '2026-12-26']);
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
