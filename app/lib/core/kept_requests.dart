/// Leave applications and attendance corrections asked for with no signal,
/// kept on the phone and sent by themselves when there is one (HR, 30 November
/// 2026: with no internet, leave and regularizations must work as normal).
///
/// The same promise the punch queue makes (`offline_punches.dart`): a request
/// is never lost and never sent twice. It leaves the phone when the site took
/// it, when the site already has it (a send whose answer was lost), or when the
/// site said no — and then the person is told why. The site still decides
/// everything about it: the balance, the overlap, the day already corrected.
///
/// Pure: no widgets, no network, no storage — `test/kept_requests_test.dart`.
library;

import 'dart:convert';

const String kKeptCorrection = 'correction';
const String kKeptLeave = 'leave';

/// One request waiting to be sent.
class KeptRequest {
  const KeptRequest({
    required this.id,
    required this.kind,
    required this.employee,
    required this.doc,
    required this.made,
  });

  /// Unique on this phone.
  final String id;

  /// [kKeptCorrection] or [kKeptLeave].
  final String kind;
  final String employee;

  /// The document exactly as it would have been sent then.
  final Map<String, dynamic> doc;

  /// `YYYY-MM-DD HH:MM:SS` by the site's clock as the app knew it — when the
  /// person asked. What "already on the site" is measured from.
  final String made;

  Map<String, dynamic> toJson() => {'id': id, 'kind': kind, 'employee': employee, 'doc': doc, 'made': made};

  static KeptRequest? fromJson(Object? j) {
    if (j is! Map || j['doc'] is! Map) return null;
    final kind = '${j['kind'] ?? ''}';
    if (kind != kKeptCorrection && kind != kKeptLeave) return null;
    return KeptRequest(
      id: '${j['id'] ?? ''}',
      kind: kind,
      employee: '${j['employee'] ?? ''}',
      doc: (j['doc'] as Map).cast<String, dynamic>(),
      made: '${j['made'] ?? ''}',
    );
  }
}

String encodeKept(List<KeptRequest> items) => jsonEncode(items.map((k) => k.toJson()).toList());

/// What is kept, or nothing — a list that cannot be read back is not a crash.
List<KeptRequest> decodeKept(String? raw) {
  if (raw == null || raw.isEmpty) return const [];
  try {
    final j = jsonDecode(raw);
    if (j is! List) return const [];
    return j.map(KeptRequest.fromJson).whereType<KeptRequest>().toList();
  } catch (_) {
    return const [];
  }
}

String _dmy(Object? iso) {
  final s = '${iso ?? ''}';
  if (s.length < 10) return s;
  return '${s.substring(8, 10)}/${s.substring(5, 7)}/${s.substring(0, 4)}';
}

/// "Correction for 24/11/2026", "Casual Leave, 24/11/2026 to 25/11/2026" —
/// what the waiting list and the note about a refusal call it.
String describeKept(KeptRequest k) {
  if (k.kind == kKeptCorrection) return 'Correction for ${_dmy(k.doc['attendance_date'])}';
  final from = _dmy(k.doc['from_date']);
  final to = _dmy(k.doc['to_date']);
  final type = '${k.doc['leave_type'] ?? 'Leave'}';
  return from == to ? '$type, $from' : '$type, $from to $to';
}

/// How far before [KeptRequest.made] a request found on the site still counts
/// as this one. The site stamps `creation` when the request arrives, after
/// the press, so anything at or after the press is it; the margin covers the
/// phone's idea of the site's clock being a little out.
const Duration kKeptMatchMargin = Duration(minutes: 10);

String _two(int n) => n.toString().padLeft(2, '0');

String _stamp(DateTime d) =>
    '${d.year}-${_two(d.month)}-${_two(d.day)} ${_two(d.hour)}:${_two(d.minute)}:${_two(d.second)}';

/// The site filters that find this request if it already arrived — the same
/// person, the same day or days, made since the press. A correction raised
/// for the same day *before* (a rejected one, say) is not this one.
List<List<dynamic>> alreadyThereFilters(KeptRequest k) {
  final at = DateTime.tryParse(k.made.replaceFirst(' ', 'T'));
  final since = at == null ? k.made : _stamp(at.subtract(kKeptMatchMargin));
  if (k.kind == kKeptCorrection) {
    return [
      ['employee', '=', k.employee],
      ['attendance_date', '=', k.doc['attendance_date']],
      ['creation', '>=', since],
    ];
  }
  return [
    ['employee', '=', k.employee],
    ['leave_type', '=', k.doc['leave_type']],
    ['from_date', '=', k.doc['from_date']],
    ['to_date', '=', k.doc['to_date']],
    ['creation', '>=', since],
    ['docstatus', '!=', 2],
  ];
}

/// A kept request as a row the Leave or Corrections screen can draw beside
/// the ones the site holds, marked as waiting.
Map<String, dynamic> keptAsRow(KeptRequest k) => {
      ...k.doc,
      'name': '',
      'status': 'Waiting for signal',
      'creation': k.made,
      'kept': true,
    };
