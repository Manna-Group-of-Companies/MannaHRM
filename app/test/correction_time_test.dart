import 'dart:convert';
import 'dart:io' show HttpDate;
import 'dart:typed_data';

import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'package:manna_hr_app/core/session.dart';
import 'package:manna_hr_app/screens/correction_sheet.dart';
import 'package:manna_hr_app/services/api.dart';

/// The time picked on the correction sheet's clock is the time the site gets
/// (HR, 30 November 2026: Paul Sunny's correction reached the site as 21:30,
/// and the question was whether the app turned 9:30 AM into it). The real
/// picker is driven — switched to typing, the same AM and PM — and what the
/// site receives is read off the request.
class _Site implements HttpClientAdapter {
  final posted = <Map<String, dynamic>>[];

  @override
  void close({bool force = false}) {}

  @override
  Future<ResponseBody> fetch(RequestOptions o, Stream<Uint8List>? body, Future<void>? cancel) async {
    if (o.method == 'POST' && o.data is Map) posted.add((o.data as Map).cast<String, dynamic>());
    return ResponseBody.fromString(
      jsonEncode({'data': {'name': 'HR-REG-2026-00001'}}),
      200,
      headers: {Headers.contentTypeHeader: ['application/json'], 'date': [HttpDate.format(DateTime.now().toUtc())]},
    );
  }
}

void main() {
  final site = _Site();

  setUp(() {
    SharedPreferences.setMockInitialValues({});
    site.posted.clear();
    Api.site = 'https://site.invalid';
    Session.I.init(url: 'https://site.invalid');
    Session.I.dio.httpClientAdapter = site;
    Session.I.employee = {'name': 'HR-EMP-00125', 'company': 'Manna Rubber Products Private Limited'};
    Session.I.csrfToken = 'token';
    Session.I.offlineStart = false;
  });

  /// Picks [hour]:[minute] [period] for Punch in on a past day, sends, and
  /// returns what the site was asked for.
  Future<String> pickAndSend(WidgetTester t, String hour, String minute, String period) async {
    await t.pumpWidget(MaterialApp(
      home: Scaffold(
        body: Builder(
          builder: (ctx) => TextButton(
            onPressed: () => showCorrectionSheet(ctx, iso: '2026-11-28'),
            child: const Text('open'),
          ),
        ),
      ),
    ));
    await t.tap(find.text('open'));
    await t.pumpAndSettle();

    await t.tap(find.text('Punch in'));
    await t.pumpAndSettle();
    await t.tap(find.byTooltip('Switch to text input mode'));
    await t.pumpAndSettle();
    final fields = find.descendant(of: find.byType(Dialog), matching: find.byType(TextField));
    await t.enterText(fields.at(0), hour);
    await t.enterText(fields.at(1), minute);
    await t.tap(find.descendant(of: find.byType(Dialog), matching: find.text(period)));
    await t.pump();
    await t.tap(find.text('OK'));
    await t.pumpAndSettle();

    await t.enterText(find.widgetWithText(TextField, 'Reason'), 'The machine did not read');
    await t.pumpAndSettle();
    final send = find.text('Send for approval');
    await t.ensureVisible(send);
    await t.tap(send);
    await t.pumpAndSettle();

    expect(site.posted, hasLength(1), reason: 'the correction was sent once');
    return '${site.posted.single['requested_in']}';
  }

  testWidgets('9:30 AM on the clock reaches the site as 09:30', (t) async {
    expect(await pickAndSend(t, '9', '30', 'AM'), '2026-11-28 09:30:00');
  });

  testWidgets('9:30 PM on the clock reaches the site as 21:30', (t) async {
    expect(await pickAndSend(t, '9', '30', 'PM'), '2026-11-28 21:30:00');
  });

  testWidgets('12:00 AM on the clock is midnight, 00:00', (t) async {
    expect(await pickAndSend(t, '12', '00', 'AM'), '2026-11-28 00:00:00');
  });

  testWidgets('12:15 PM on the clock is a quarter past noon, 12:15', (t) async {
    expect(await pickAndSend(t, '12', '15', 'PM'), '2026-11-28 12:15:00');
  });
}
