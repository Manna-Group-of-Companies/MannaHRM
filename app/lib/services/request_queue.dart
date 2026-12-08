import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'package:manna_hr_app/core/errors.dart';
import 'package:manna_hr_app/core/kept_requests.dart';
import 'package:manna_hr_app/core/session.dart';
import 'package:manna_hr_app/services/api.dart';

/// Leave and corrections asked for with no signal, and the sending of them
/// (HR, 30 November 2026). The rules are `core/kept_requests.dart`.
///
/// Sent by the same beat as the kept punches — when the app opens, comes back
/// to the front, and every thirty seconds while it is open (PunchQueue.start)
/// — and, like them, **not while the app is closed**.
class RequestQueue {
  static final RequestQueue I = RequestQueue._();
  RequestQueue._();

  static const _kKept = 'keptRequests';
  static const _kProblems = 'keptRequestProblems';

  /// Bumped on every change, for the screens that list what is waiting.
  final ValueNotifier<int> changed = ValueNotifier(0);

  /// What the site refused once there was signal, one sentence each, until
  /// the person has read it.
  final ValueNotifier<List<String>> problems = ValueNotifier(const []);

  List<KeptRequest> _items = [];

  /// [employee]'s waiting requests of [kind], oldest first. Somebody else's on
  /// a shared phone are not theirs to see.
  List<KeptRequest> waiting(String employee, String kind) =>
      _items.where((k) => k.employee == employee && k.kind == kind).toList();

  Future<void> _gate = Future.value();

  /// One change at a time, as the punch queue does: a request kept while a
  /// send is saving must never be written over by an older list.
  Future<T> _serial<T>(Future<T> Function() step) {
    final run = _gate.timeout(const Duration(seconds: 10), onTimeout: () {}).then((_) => step());
    _gate = run.then((_) {}, onError: (_) {});
    return run;
  }

  Future<void> load() => _serial(_loadNow);

  Future<void> _loadNow() async {
    final p = await SharedPreferences.getInstance();
    _items = decodeKept(p.getString(_kKept));
    problems.value = p.getStringList(_kProblems) ?? const [];
    changed.value++;
  }

  Future<void> _saveNow() async {
    final p = await SharedPreferences.getInstance();
    await p.setString(_kKept, encodeKept(_items));
    await p.setStringList(_kProblems, problems.value);
    changed.value++;
  }

  /// Keep a request. Written down before anything else happens to it.
  Future<void> add(KeptRequest k) => _serial(() async {
        await _loadNow();
        _items = [..._items, k];
        await _saveNow();
      });

  Future<void> dismissProblems() => _serial(() async {
        problems.value = const [];
        await _saveNow();
      });

  Future<void> _done(KeptRequest k, {String problem = ''}) => _serial(() async {
        _items = _items.where((x) => x.id != k.id).toList();
        if (problem.isNotEmpty) {
          problems.value = [...problems.value, '${describeKept(k)} was not sent: $problem'];
        }
        await _saveNow();
      });

  /// For the tests: forget a send or a save left half done.
  @visibleForTesting
  void reset() {
    _gate = Future.value();
    _sending = null;
    _items = [];
    problems.value = const [];
  }

  Future<int>? _sending;

  /// Send what is waiting, oldest first. Returns how many left the phone
  /// because the site has them.
  Future<int> flush() => _sending ??= _flush().whenComplete(() => _sending = null);

  Future<int> _flush() async {
    await load();
    final me = Session.I.employeeId;
    if (me.isEmpty || !_items.any((k) => k.employee == me)) return 0;
    if (Session.I.offlineStart || Session.I.csrfToken.isEmpty) {
      if (!await Api.goOnline()) return 0;
    }
    var sent = 0;
    for (final k in List.of(_items)) {
      // Somebody else signed in on this phone: never sent as them.
      if (k.employee != me || Session.I.employeeId != k.employee) continue;
      try {
        await Api.sendKept(k);
        await _done(k);
        sent++;
      } on Refused catch (e) {
        if (Session.I.employeeId.isEmpty) break;
        await _done(k, problem: e.message);
      } catch (_) {
        // No signal again, or the site in trouble: everything waits for the
        // next beat, in order.
        break;
      }
    }
    return sent;
  }
}
