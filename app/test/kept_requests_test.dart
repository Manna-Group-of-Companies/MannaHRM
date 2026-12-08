import 'package:flutter_test/flutter_test.dart';

import 'package:manna_hr_app/core/kept_requests.dart';

/// Leave and corrections asked for with no signal (HR, 30 November 2026):
/// kept whole, found again on the site rather than sent twice, and shown as
/// waiting. Pure.
void main() {
  const correction = KeptRequest(
    id: '1',
    kind: kKeptCorrection,
    employee: 'HR-EMP-1',
    doc: {'employee': 'HR-EMP-1', 'attendance_date': '2026-11-28', 'reason': 'Machine down'},
    made: '2026-11-30 09:00:00',
  );
  const leave = KeptRequest(
    id: '2',
    kind: kKeptLeave,
    employee: 'HR-EMP-1',
    doc: {'employee': 'HR-EMP-1', 'leave_type': 'Casual Leave', 'from_date': '2026-12-02', 'to_date': '2026-12-03'},
    made: '2026-11-30 09:05:00',
  );

  test('a kept request survives being written down and read back whole', () {
    final back = decodeKept(encodeKept([correction, leave]));
    expect(back.map((k) => k.id), ['1', '2']);
    expect(back.first.doc['reason'], 'Machine down');
    expect(back.last.kind, kKeptLeave);
  });

  test('a kept list that cannot be read back is empty, not a crash', () {
    expect(decodeKept('garbage'), isEmpty);
    expect(decodeKept('[{"kind": "punch", "doc": {}}]'), isEmpty);
  });

  test('a kept request is named so the person knows which one', () {
    expect(describeKept(correction), 'Correction for 28/11/2026');
    expect(describeKept(leave), 'Casual Leave, 02/12/2026 to 03/12/2026');
  });

  test('a correction is found on the site only if it was made since the press', () {
    // An older correction for the same day — a rejected one — is not this one.
    final f = alreadyThereFilters(correction);
    expect(f, contains(equals(['attendance_date', '=', '2026-11-28'])));
    expect(f, contains(equals(['creation', '>=', '2026-11-30 08:50:00'])));
  });

  test('a leave is found on the site by its type and days, never a cancelled one', () {
    final f = alreadyThereFilters(leave);
    expect(f, contains(equals(['leave_type', '=', 'Casual Leave'])));
    expect(f, contains(equals(['from_date', '=', '2026-12-02'])));
    expect(f, contains(equals(['to_date', '=', '2026-12-03'])));
    expect(f, contains(equals(['docstatus', '!=', 2])));
  });

  test('a kept request is drawn as waiting for signal, not as anything the site said', () {
    final row = keptAsRow(correction);
    expect(row['status'], 'Waiting for signal');
    expect(row['kept'], isTrue);
    expect(row['attendance_date'], '2026-11-28');
  });
}
