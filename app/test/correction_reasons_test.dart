import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

import 'package:manna_hr_app/core/correction_reasons.dart';
import 'package:manna_hr_app/screens/correction_sheet.dart';

Future<void> _open(WidgetTester t, {String? seedIn = '08:30', String? note}) async {
  t.view.physicalSize = const Size(400, 900);
  t.view.devicePixelRatio = 1;
  addTearDown(t.view.reset);
  await t.pumpWidget(MaterialApp(
    home: Scaffold(
      body: Builder(
        builder: (ctx) => TextButton(
          onPressed: () => showCorrectionSheet(ctx, iso: '2026-12-01', seedIn: seedIn, note: note),
          child: const Text('open'),
        ),
      ),
    ),
  ));
  await t.tap(find.text('open'));
  await t.pumpAndSettle();
}

FilledButton _send(WidgetTester t) => t.widget<FilledButton>(find.widgetWithText(FilledButton, 'Send for approval'));

void main() {
  test("the reasons are Factor HR's twelve, in its order", () {
    expect(kCorrectionReasons, [
      'Medical Reason',
      'Personal',
      'Store Visit',
      'Not feeling well',
      'Forgot to Punch',
      'Outstation Travelling',
      'System Error',
      'Hiring',
      'Warehouse Visit',
      'Training',
      'Family Emergency',
      'New store opening',
    ]);
  });

  test('the picked reason is what the approver reads first, the remarks after it', () {
    expect(correctionReason('Forgot to Punch', ''), 'Forgot to Punch');
    expect(correctionReason('Forgot to Punch', '   '), 'Forgot to Punch');
    expect(correctionReason('System Error', ' gate machine did not read '), 'System Error — gate machine did not read');
  });

  testWidgets('a correction cannot be sent until a reason is picked from the list', (t) async {
    await _open(t);
    expect(find.text(kPickReason), findsOneWidget);
    expect(find.text('Pick a reason.'), findsOneWidget);
    expect(_send(t).onPressed, isNull);

    await t.tap(find.text(kPickReason));
    await t.pumpAndSettle();
    for (final r in kCorrectionReasons) {
      expect(find.text(r), findsWidgets);
    }
    await t.tap(find.text('Forgot to Punch').last);
    await t.pumpAndSettle();

    expect(find.text('Pick a reason.'), findsNothing);
    expect(_send(t).onPressed, isNotNull);
  });

  testWidgets('going back to --Select-- takes the reason away again', (t) async {
    await _open(t);
    await t.tap(find.text(kPickReason));
    await t.pumpAndSettle();
    await t.tap(find.text('Training').last);
    await t.pumpAndSettle();
    expect(_send(t).onPressed, isNotNull);

    await t.tap(find.text('Training'));
    await t.pumpAndSettle();
    await t.tap(find.text(kPickReason).last);
    await t.pumpAndSettle();
    expect(_send(t).onPressed, isNull);
  });

  testWidgets('remarks are not needed once a reason is picked', (t) async {
    await _open(t);
    expect(find.widgetWithText(TextField, 'Remarks'), findsOneWidget);
    await t.tap(find.text(kPickReason));
    await t.pumpAndSettle();
    await t.tap(find.text('Personal').last);
    await t.pumpAndSettle();
    expect(_send(t).onPressed, isNotNull);
  });

  testWidgets('a refused punch keeps the site words as the remarks, and still asks for a reason', (t) async {
    await _open(t, note: 'Punch refused: outside the working window');
    expect(find.text('Punch refused: outside the working window'), findsOneWidget);
    expect(_send(t).onPressed, isNull);
  });
}
