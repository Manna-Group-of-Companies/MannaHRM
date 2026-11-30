import 'package:flutter_test/flutter_test.dart';

import 'package:manna_hr_app/core/saved_reads.dart';

/// What the phone keeps of a read for when there is no signal (HR, 30 November
/// 2026). Pure: the key, the copy, which copies go, and what the screen says.
void main() {
  test('the same read asked in another order is one saved copy', () {
    expect(
      savedReadKey('HR-EMP-1', '/api/resource/Leave Application', {'fields': 'a', 'filters': 'b'}),
      savedReadKey('HR-EMP-1', '/api/resource/Leave Application', {'filters': 'b', 'fields': 'a'}),
    );
  });

  test("one person's saved read is never another's", () {
    expect(
      savedReadKey('HR-EMP-1', '/api/resource/Salary Slip', const {}),
      isNot(savedReadKey('HR-EMP-2', '/api/resource/Salary Slip', const {})),
    );
  });

  test('a saved read comes back as it was saved, with when', () {
    final at = DateTime(2026, 11, 30, 9, 14);
    final back = decodeSaved(encodeSaved(at, {'data': [{'name': 'HR-LAP-1'}]}));
    expect(back!.at, at);
    expect(back.data, {'data': [{'name': 'HR-LAP-1'}]});
  });

  test('a saved copy that cannot be read back is no copy, not a crash', () {
    expect(decodeSaved('not json'), isNull);
    expect(decodeSaved(''), isNull);
    expect(decodeSaved('{"data": 1}'), isNull);
  });

  test('the oldest saved reads go first, so the storage does not grow for ever', () {
    final saved = {
      'a': DateTime(2026, 11, 1),
      'b': DateTime(2026, 11, 3),
      'c': DateTime(2026, 11, 2),
    };
    expect(oldestToDrop(saved, 2), ['a']);
    expect(oldestToDrop(saved, 3), isEmpty);
  });

  test('the note says there is no signal and how old the copy is', () {
    final now = DateTime(2026, 11, 30, 15, 0);
    expect(savedNote(DateTime(2026, 11, 30, 9, 4), now), 'No signal. Showing what was saved today at 09:04.');
    expect(savedNote(DateTime(2026, 11, 28, 18, 30), now),
        'No signal. Showing what was saved on 28/11/2026 at 18:30.');
  });
}
