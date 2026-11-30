import 'dart:convert';

import 'package:dio/dio.dart';
import 'package:flutter/foundation.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'package:manna_hr_app/core/offline_punches.dart' show isNetworkFailure;
import 'package:manna_hr_app/core/saved_reads.dart';
import 'package:manna_hr_app/core/server_clock.dart';

/// Saves the reads a screen draws, and answers them from the saved copy when
/// the phone has no signal — see `core/saved_reads.dart` for which reads and
/// why. Added to the app's one Dio in `Session.init`.
///
/// Only a request marked [kSaveForOffline] is touched; every other request
/// goes through exactly as before, so nothing that decides anything ever sees
/// a saved answer.
class SavedReads extends Interceptor {
  static final SavedReads I = SavedReads._();
  SavedReads._();

  /// Whose reads these are — the signed-in employee, else the login. Set by
  /// `Session`; empty means nobody, and nothing is saved or served.
  String Function() owner = () => '';

  /// When the copy on screen was saved, while the app is showing one; null
  /// once the site answers again. What `SavedCopyNote` reads.
  final ValueNotifier<DateTime?> showing = ValueNotifier(null);

  static Options get options => Options(extra: {kSaveForOffline: true});

  String? _key(RequestOptions o) {
    if (o.extra[kSaveForOffline] != true || o.method.toUpperCase() != 'GET') return null;
    final who = owner();
    if (who.isEmpty) return null;
    return savedReadKey(who, o.path, o.queryParameters);
  }

  @override
  Future<void> onResponse(Response response, ResponseInterceptorHandler handler) async {
    final key = _key(response.requestOptions);
    if (key != null && response.statusCode == 200) {
      showing.value = null;
      try {
        final p = await SharedPreferences.getInstance();
        await p.setString(key, encodeSaved(ServerClock.I.now(), response.data));
        await _prune(p, key);
      } catch (_) {
        // A copy that could not be saved costs the next offline look, not this one.
      }
    }
    handler.next(response);
  }

  @override
  Future<void> onError(DioException err, ErrorInterceptorHandler handler) async {
    final key = _key(err.requestOptions);
    if (key == null || !isNetworkFailure(err)) return handler.next(err);
    SavedRead? saved;
    try {
      saved = decodeSaved((await SharedPreferences.getInstance()).getString(key));
    } catch (_) {
      saved = null;
    }
    if (saved == null) return handler.next(err);
    showing.value = saved.at;
    handler.resolve(Response(
      requestOptions: err.requestOptions,
      statusCode: 200,
      data: saved.data,
      extra: {kSavedAt: saved.at.toIso8601String()},
    ));
  }

  /// When each saved read was saved, kept apart from the copies so that
  /// trimming them reads a few hundred bytes rather than every month and
  /// payslip on the phone.
  static const _kIndex = 'savedReadsIndex';

  Future<void> _prune(SharedPreferences p, String key) async {
    final index = <String, DateTime>{};
    try {
      final j = jsonDecode(p.getString(_kIndex) ?? '{}');
      if (j is Map) {
        j.forEach((k, v) {
          final at = DateTime.tryParse('$v');
          if (at != null && p.containsKey('$k')) index['$k'] = at;
        });
      }
    } catch (_) {
      // A lost index only means the oldest copies are found again from now on.
    }
    index[key] = ServerClock.I.now();
    for (final k in oldestToDrop(index, kSavedKeep)) {
      await p.remove(k);
      index.remove(k);
    }
    await p.setString(_kIndex, jsonEncode(index.map((k, v) => MapEntry(k, v.toIso8601String()))));
  }

  /// Every saved read, gone — on sign-out, so the next person on a shared
  /// phone never sees this one's month or payslip.
  static Future<void> forgetAll(SharedPreferences p) async {
    for (final k in p.getKeys().where((k) => k.startsWith(kSavedPrefix)).toList()) {
      await p.remove(k);
    }
    await p.remove(_kIndex);
    I.showing.value = null;
  }
}
