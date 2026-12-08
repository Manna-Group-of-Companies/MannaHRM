/// What the app last read from the site, kept so a phone with no signal still
/// shows the month, the leave, the corrections and the payslips (HR, 30
/// November 2026: with no internet the app must work normally and its data
/// must still be visible).
///
/// **A saved copy is something to look at, never something to decide with.**
/// Only the reads a screen draws are saved (`kSaveForOffline` on the request);
/// a read that decides — whether a kept punch already reached the site, whether
/// the session is alive — always asks the site, and with no signal it fails as
/// it did before. Each copy is kept per person, so a shared phone never shows
/// one person's payslip to the next, and all of them go on sign-out.
///
/// Pure: no storage, no network — `test/saved_reads_test.dart`.
library;

import 'dart:convert';

/// Set on a request's `extra` to save its answer and to answer it from the
/// saved copy when there is no signal.
const String kSaveForOffline = 'saveForOffline';

/// Set on a response that came from the saved copy: when it was saved.
const String kSavedAt = 'savedAt';

/// Where saved copies live in the phone's own storage.
const String kSavedPrefix = 'savedRead:';

/// How many saved reads are kept; the oldest go first. A month, a leave list,
/// a correction list and a payslip are about a dozen reads, so this is a few
/// months of looking back without the storage growing for ever.
const int kSavedKeep = 120;

/// The one key a read is saved under: whose it is, and exactly what was asked.
/// The query is sorted, so the same read asked in another order is one copy.
String savedReadKey(String owner, String path, Map<String, dynamic> query) {
  final keys = query.keys.toList()..sort();
  final q = keys.map((k) => '$k=${query[k]}').join('&');
  return '$kSavedPrefix$owner|$path${q.isEmpty ? '' : '?$q'}';
}

/// One saved read.
class SavedRead {
  const SavedRead(this.at, this.data);

  /// When the site answered it, by the site's clock as the app knew it.
  final DateTime at;
  final Object? data;
}

String encodeSaved(DateTime at, Object? data) =>
    jsonEncode({'at': at.toIso8601String(), 'data': data});

/// The saved read, or null when there is none or it cannot be read back.
SavedRead? decodeSaved(String? raw) {
  if (raw == null || raw.isEmpty) return null;
  try {
    final j = jsonDecode(raw);
    if (j is! Map || !j.containsKey('data')) return null;
    final at = DateTime.tryParse('${j['at'] ?? ''}');
    if (at == null) return null;
    return SavedRead(at, j['data']);
  } catch (_) {
    return null;
  }
}

/// Which saved reads to forget so that [keep] remain — the oldest.
List<String> oldestToDrop(Map<String, DateTime> saved, int keep) {
  if (saved.length <= keep) return const [];
  final byAge = saved.entries.toList()..sort((a, b) => a.value.compareTo(b.value));
  return byAge.take(saved.length - keep).map((e) => e.key).toList();
}

String _two(int n) => n.toString().padLeft(2, '0');

/// What a screen says over a saved copy: that there is no signal, and how old
/// what it is showing is — "today at 09:14", or the day when it is older.
String savedNote(DateTime at, DateTime now) {
  final clock = '${_two(at.hour)}:${_two(at.minute)}';
  final sameDay = at.year == now.year && at.month == now.month && at.day == now.day;
  final when = sameDay ? 'today at $clock' : 'on ${_two(at.day)}/${_two(at.month)}/${at.year} at $clock';
  return 'No signal. Showing what was saved $when.';
}
