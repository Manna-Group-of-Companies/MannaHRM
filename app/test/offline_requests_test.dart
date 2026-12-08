import 'dart:convert';
import 'dart:io' show HttpDate;
import 'dart:typed_data';

import 'package:dio/dio.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'package:manna_hr_app/core/auth_store.dart';
import 'package:manna_hr_app/core/errors.dart';
import 'package:manna_hr_app/core/kept_requests.dart';
import 'package:manna_hr_app/core/session.dart';
import 'package:manna_hr_app/services/api.dart';
import 'package:manna_hr_app/services/request_queue.dart';
import 'package:manna_hr_app/services/saved_reads.dart';

/// With no internet the app works as normal (HR, 30 November 2026): what was
/// read is still shown, and leave and corrections asked for are kept and sent
/// by themselves — against a pretend site that goes down and comes back.
class _Site implements HttpClientAdapter {
  bool up = true;

  /// What a list read answers.
  List<Map<String, dynamic>> rows = [
    {'name': 'HR-LAP-1', 'leave_type': 'Casual Leave', 'from_date': '2026-11-20', 'to_date': '2026-11-20', 'status': 'Approved'},
  ];

  /// Whether the "already on the site?" look finds the kept request.
  bool already = false;

  /// The site's no to a write, when set.
  String refusal = '';

  final posted = <Map<String, dynamic>>[];

  @override
  void close({bool force = false}) {}

  ResponseBody _json(Object body, int code) => ResponseBody.fromString(
        jsonEncode(body),
        code,
        headers: {Headers.contentTypeHeader: ['application/json'], 'date': [HttpDate.format(DateTime.now().toUtc())]},
      );

  @override
  Future<ResponseBody> fetch(RequestOptions o, Stream<Uint8List>? body, Future<void>? cancel) async {
    if (!up) throw DioException(requestOptions: o, type: DioExceptionType.connectionError, message: 'no signal');
    if (o.method == 'POST') {
      if (refusal.isNotEmpty) return _json({'exception': 'ValidationError', '_server_messages': jsonEncode([jsonEncode({'message': refusal})])}, 417);
      final doc = o.data is Map ? (o.data as Map).cast<String, dynamic>() : <String, dynamic>{};
      posted.add(doc);
      return _json({'data': {...doc, 'name': 'NEW-${posted.length}'}}, 200);
    }
    final filters = '${o.queryParameters['filters'] ?? ''}';
    if (filters.contains('"creation"')) return _json({'data': already ? [{'name': 'x'}] : []}, 200);
    return _json({'data': rows}, 200);
  }
}

void main() {
  final site = _Site();

  setUp(() async {
    SharedPreferences.setMockInitialValues({});
    RequestQueue.I.reset();
    SavedReads.I.showing.value = null;
    site
      ..up = true
      ..already = false
      ..refusal = ''
      ..posted.clear();
    Api.site = 'https://site.invalid';
    Session.I.init(url: 'https://site.invalid');
    Session.I.dio.httpClientAdapter = site;
    Session.I.employee = {'name': 'HR-EMP-1', 'company': 'Manna Treads'};
    Session.I.user = 'a@x.in';
    Session.I.csrfToken = 'token';
    Session.I.offlineStart = false;
  });

  group('what was read is still shown with no signal', () {
    test('leave read with signal is shown from the saved copy without, and says how old', () async {
      final live = await Api.myLeave();
      site.up = false;
      final saved = await Api.myLeave();
      expect(saved.map((r) => r['name']), live.map((r) => r['name']));
      expect(SavedReads.I.showing.value, isNotNull);

      site.up = true;
      await Api.myLeave();
      expect(SavedReads.I.showing.value, isNull, reason: 'the site answering again ends the saved copy');
    });

    test('a read never made with signal still says it could not be read, not "none"', () async {
      site.up = false;
      await expectLater(Api.myCorrections(), throwsA(isA<Refused>()));
    });

    test('a read that decides is never answered from a saved copy', () async {
      // Whether a kept punch already reached the site must be the site's answer.
      await Api.punchExists('HR-EMP-1', '2026-11-30 08:00:00', 'IN');
      site.up = false;
      await expectLater(Api.punchExists('HR-EMP-1', '2026-11-30 08:00:00', 'IN'), throwsA(isA<DioException>()));
    });

    test("signing out forgets the saved copies, so the next person never sees this one's", () async {
      await Api.salarySlips();
      await AuthStore.clear();
      site.up = false;
      await expectLater(Api.salarySlips(), throwsA(isA<Refused>()));
    });
  });

  group('leave and corrections asked for with no signal', () {
    test('a correction with no signal is kept on the phone, and sent once there is signal', () async {
      site.up = false;
      final sent = await Api.createCorrection(iso: '2026-11-28', outAt: '17:30', reason: 'Machine down');
      expect(sent, isFalse);
      expect(RequestQueue.I.waiting('HR-EMP-1', kKeptCorrection), hasLength(1));
      expect(site.posted, isEmpty);

      site.up = true;
      expect(await RequestQueue.I.flush(), 1);
      expect(site.posted.single['attendance_date'], '2026-11-28');
      expect(RequestQueue.I.waiting('HR-EMP-1', kKeptCorrection), isEmpty);
    });

    test('a leave with no signal is kept, and sent once there is signal', () async {
      site.up = false;
      final sent = await Api.applyLeave(
          type: 'Casual Leave', from: '2026-12-02', to: '2026-12-02', halfDay: false, reason: 'Family function');
      expect(sent, isFalse);
      expect(RequestQueue.I.waiting('HR-EMP-1', kKeptLeave), hasLength(1));

      site.up = true;
      await RequestQueue.I.flush();
      expect(site.posted.single['leave_type'], 'Casual Leave');
    });

    test('a kept request the site already has is not sent twice', () async {
      // Sent, and the answer lost on the way back.
      site.up = false;
      await Api.createCorrection(iso: '2026-11-28', outAt: '17:30', reason: 'Machine down');
      site
        ..up = true
        ..already = true;
      await RequestQueue.I.flush();
      expect(site.posted, isEmpty);
      expect(RequestQueue.I.waiting('HR-EMP-1', kKeptCorrection), isEmpty);
    });

    test("a kept request the site refuses leaves the phone with the site's reason said", () async {
      site.up = false;
      await Api.applyLeave(
          type: 'Casual Leave', from: '2026-12-02', to: '2026-12-02', halfDay: false, reason: 'Family function');
      site
        ..up = true
        ..refusal = 'Insufficient leave balance';
      await RequestQueue.I.flush();
      expect(RequestQueue.I.waiting('HR-EMP-1', kKeptLeave), isEmpty);
      expect(RequestQueue.I.problems.value.single, contains('Insufficient leave balance'));
    });

    test('still no signal: the kept request stays, in order', () async {
      site.up = false;
      await Api.createCorrection(iso: '2026-11-27', inAt: '08:30', reason: 'Forgot');
      await Api.createCorrection(iso: '2026-11-28', outAt: '17:30', reason: 'Machine down');
      expect(await RequestQueue.I.flush(), 0);
      expect(RequestQueue.I.waiting('HR-EMP-1', kKeptCorrection).map((k) => k.doc['attendance_date']),
          ['2026-11-27', '2026-11-28']);
    });

    test("somebody else's kept request is never sent as the person signed in now", () async {
      site.up = false;
      await Api.createCorrection(iso: '2026-11-28', outAt: '17:30', reason: 'Machine down');
      Session.I.employee = {'name': 'HR-EMP-2'};
      site.up = true;
      await RequestQueue.I.flush();
      expect(site.posted, isEmpty);
    });

    test('with signal, a request goes straight to the site as before', () async {
      final sent = await Api.createCorrection(iso: '2026-11-28', outAt: '17:30', reason: 'Machine down');
      expect(sent, isTrue);
      expect(site.posted, hasLength(1));
      expect(RequestQueue.I.waiting('HR-EMP-1', kKeptCorrection), isEmpty);
    });
  });
}
