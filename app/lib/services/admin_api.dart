import 'dart:convert';

import 'package:dio/dio.dart';

import 'package:manna_hr_app/core/constants.dart';
import 'package:manna_hr_app/core/day.dart';
import 'package:manna_hr_app/core/errors.dart';
import 'package:manna_hr_app/core/leave_rules.dart' show officeLeaveIsViewOnly;
import 'package:manna_hr_app/core/offline_punches.dart' show isNetworkFailure;
import 'package:manna_hr_app/core/session.dart';

/// HR's reads — and one write, a leave decision.
///
/// Not a punch, not a correction, not Attendance. Leave is decided here (29
/// October 2026, asked for) the way the website decides it — `apiDecide` in
/// `client/src/api/client.js`: the status set and the whole document submitted
/// through `savedocs`, so hrms's controller is what judges it on the site —
/// the balance, an overlap, whether this login may approve. The phone holds no
/// rule about who may, which is why it may do this at all (CLAUDE.md §1).
/// Sign-in and the session are `Api`'s, shared with the employee's side.
///
/// **A short field list stands behind every long one**, as in `Api`: Frappe
/// answers 417 for the whole read when asked for one field a site has not got.
/// Unlike `Api._read`, these throw when both fail — every one of them backs a
/// whole screen, and the screen says the site would not answer.
class AdminApi {
  static String _res(String doctype) => '/api/resource/${Uri.encodeComponent(doctype)}';

  /// Every page of a list. Frappe pages at `limit_page_length`; the loop stops
  /// at the first short page.
  static Future<List<Map<String, dynamic>>> _all(String doctype, List<String> fields,
      {List<List<dynamic>>? filters, String orderBy = 'name asc', int? max}) async {
    final out = <Map<String, dynamic>>[];
    for (var start = 0;; start += kListPageLength) {
      final qp = <String, dynamic>{
        'fields': jsonEncode(fields),
        'order_by': orderBy,
        'limit_page_length': kListPageLength,
        'limit_start': start,
      };
      if (filters != null) qp['filters'] = jsonEncode(filters);
      final r = await Session.I.dio.get(_res(doctype), queryParameters: qp);
      final data = (r.data is Map) ? r.data['data'] : null;
      if (data is! List) {
        throw DioException.badResponse(statusCode: r.statusCode ?? 0, requestOptions: r.requestOptions, response: r);
      }
      out.addAll(data.cast<Map<String, dynamic>>());
      if (data.length < kListPageLength || (max != null && out.length >= max)) return out;
    }
  }

  /// The long field list, then the short one — but the short one only when
  /// the site *answered* that it lacks a field. After a dropped signal the
  /// short list came back without the machines' direction, the set-aside
  /// flag and the Emp Code, and the day was counted wrong and shown as real.
  static Future<List<Map<String, dynamic>>> _read(String doctype, List<String> long, List<String> short,
      {List<List<dynamic>>? filters, String orderBy = 'name asc', int? max}) async {
    try {
      return await _all(doctype, long, filters: filters, orderBy: orderBy, max: max);
    } catch (e) {
      if (isNetworkFailure(e)) rethrow;
      return _all(doctype, short, filters: filters, orderBy: orderBy, max: max);
    }
  }

  static Future<int> _count(String doctype, List<List<dynamic>> filters) async {
    final r = await Session.I.dio.get('/api/method/frappe.client.get_count',
        queryParameters: {'doctype': doctype, 'filters': jsonEncode(filters)});
    final m = (r.data is Map) ? r.data['message'] : null;
    if (m is num) return m.toInt();
    throw DioException.badResponse(statusCode: r.statusCode ?? 0, requestOptions: r.requestOptions, response: r);
  }

  // --------------------------------------------------------------- the day --

  static List<Person>? _people;
  static Map<String, String>? _companyCalendar;
  static final Map<String, List<Holiday>> _calendars = {};

  /// Who is counted: Active employees. Read once a session and on refresh — a
  /// day's view is a question about today's punches, not about who works here.
  static Future<List<Person>> people({bool fresh = false}) async {
    if (!fresh && _people != null) return _people!;
    final rows = await _read('Employee',
        ['name', 'employee_name', 'employee_number', 'company', 'department', 'designation', 'holiday_list'],
        ['name', 'employee_name', 'company'],
        filters: [['status', '=', 'Active']], orderBy: 'employee_name asc');
    return _people = rows.map(Person.fromJson).toList();
  }

  /// Company → its default Holiday List, the calendar for anybody with none of
  /// their own.
  static Future<Map<String, String>> companyCalendars({bool fresh = false}) async {
    if (!fresh && _companyCalendar != null) return _companyCalendar!;
    try {
      final rows = await _all('Company', ['name', 'default_holiday_list']);
      return _companyCalendar = {for (final r in rows) '${r['name']}': '${r['default_holiday_list'] ?? ''}'};
    } catch (e) {
      // No signal: the copy already held, or the day read fails and says so —
      // never everybody judged without a calendar. A refusal (HR may not read
      // Company) is an empty map, as before.
      final held = _companyCalendar;
      if (held != null) return held;
      if (isNetworkFailure(e)) rethrow;
      return const {};
    }
  }

  /// One Holiday List's rows, kept for the session — a calendar changes a few
  /// times a year. A list that cannot be read is left out: those people are
  /// judged without one, which reads a Sunday as a working day rather than
  /// hiding an absence.
  static Future<void> _calendar(String name, {bool fresh = false}) async {
    if (name.isEmpty || (!fresh && _calendars.containsKey(name))) return;
    try {
      final r = await Session.I.dio.get('${_res('Holiday List')}/${Uri.encodeComponent(name)}');
      final data = (r.data is Map) ? r.data['data'] : null;
      final rows = data is Map ? data['holidays'] : null;
      if (rows is! List) return; // Not answered: asked again next time.
      _calendars[name] = rows.whereType<Map>().map((h) => Holiday.fromJson(h.cast<String, dynamic>())).toList();
    } catch (e) {
      // No signal: the copy already held stays. With none, the day read fails
      // with the no-signal banner — on a holiday everybody would otherwise read
      // "Not in yet". A refusal leaves that list out, as before.
      if (isNetworkFailure(e) && !_calendars.containsKey(name)) rethrow;
    }
  }

  /// The day's punches, placed by their shift's start — so the read runs into
  /// the next morning, for the night shift's punch-out.
  ///
  /// It starts the day before, too: whether a morning punch-out on the out
  /// machine ends yesterday's 24-hour shift depends on yesterday's arrival.
  static Future<List<Punch>> punches(String date) async {
    final next = DateTime.parse(date).add(const Duration(days: 1));
    final prev = DateTime.parse(date).subtract(const Duration(days: 1));
    final until = '${ymd(next)} ${kNextDayHours.toString().padLeft(2, '0')}:00:00';
    final rows = await _read('Employee Checkin',
        ['name', 'employee', 'time', 'log_type', 'device_id', 'skip_auto_attendance', 'shift_start'],
        ['name', 'employee', 'time', 'log_type'],
        filters: [['time', '>=', '${ymd(prev)} 00:00:00'], ['time', '<=', until]], orderBy: 'time asc');
    return rows.map(Punch.fromJson).toList();
  }

  /// Leave applications on the day, approved or waiting for a decision.
  static Future<List<Leave>> leaves(String date) async {
    final rows = await _read('Leave Application',
        ['name', 'employee', 'employee_name', 'leave_type', 'from_date', 'to_date', 'status', 'half_day',
          'half_day_date', 'total_leave_days'],
        ['name', 'employee', 'leave_type', 'from_date', 'to_date', 'status'],
        filters: [['from_date', '<=', date], ['to_date', '>=', date], ['status', 'in', ['Approved', 'Open']],
          ['docstatus', '<', 2]],
        orderBy: 'from_date asc');
    return rows.map(Leave.fromJson).toList();
  }

  /// Everything one day needs, read together.
  static Future<DayView> day(String date, String today, {bool fresh = false}) async {
    final results = await Future.wait([
      people(fresh: fresh),
      companyCalendars(fresh: fresh),
      punches(date),
      leaves(date),
    ]);
    final who = results[0] as List<Person>;
    final coCal = results[1] as Map<String, String>;
    final lists = {
      for (final p in who) p.holidayList.isNotEmpty ? p.holidayList : (coCal[p.company] ?? ''),
    }..remove('');
    // Read again on a refresh, but never thrown away first: a list that fails
    // to come back keeps the copy it had.
    await Future.wait(lists.map((l) => _calendar(l, fresh: fresh)));
    return DayView.build(
      date: date,
      today: today,
      people: who,
      punches: results[2] as List<Punch>,
      leaves: results[3] as List<Leave>,
      calendars: Map.of(_calendars),
      companyCalendar: coCal,
    );
  }

  // ---------------------------------------------------- the rest of HR's side --

  /// Every employee at every status — the Employees list, which filters by
  /// status on the phone rather than asking again.
  static Future<List<Map<String, dynamic>>> employees() => _read(
        'Employee',
        ['name', 'employee_name', 'employee_number', 'company', 'department', 'designation', 'status', 'image',
          'cell_number', 'user_id'],
        ['name', 'employee_name', 'company', 'status'],
        orderBy: 'employee_name asc',
      );

  /// The office staff whose leave this login sees and does not decide: nobody,
  /// for the HR office's own login. A site that will not answer (no Office
  /// field yet) is nobody too — the buttons stay, and the site refuses the
  /// decision itself.
  static Future<Set<String>> _viewOnlyStaff() async {
    if (!officeLeaveIsViewOnly(Session.I.user)) return const {};
    try {
      final rows = await _all('Employee', ['name'], filters: [['custom_is_office', '=', 1]]);
      return {for (final r in rows) '${r['name']}'};
    } catch (e) {
      if (isNetworkFailure(e)) rethrow;
      return const {};
    }
  }

  /// Leave applications at one status, newest first. [status] is the site's
  /// word: `Open`, `Approved` or `Rejected`. Cancelled ones are left out —
  /// a cancelled application asks nothing of anybody. `view_only` on a row is
  /// office staff's leave, which the HR office's login decides.
  static Future<List<Map<String, dynamic>>> leaveRequests(String status, {int max = 200}) async {
    final rows = await _leaveAt(status, max);
    if (status != 'Open') return rows;
    final office = await _viewOnlyStaff();
    return [for (final r in rows) {...r, 'view_only': office.contains('${r['employee']}')}];
  }

  static Future<List<Map<String, dynamic>>> _leaveAt(String status, int max) => _read(
        'Leave Application',
        ['name', 'employee', 'employee_name', 'leave_type', 'from_date', 'to_date', 'total_leave_days', 'half_day',
          'description', 'status', 'posting_date', 'company'],
        ['name', 'employee', 'leave_type', 'from_date', 'to_date', 'status'],
        filters: [['status', '=', status], ['docstatus', '<', 2]],
        orderBy: 'from_date desc',
        max: max,
      );

  /// Approve or reject one application: [status] is `Approved` or `Rejected`.
  /// Read fresh first, so a request somebody decided on the website a minute
  /// ago is said rather than submitted twice. Throws what the site said.
  static Future<void> decideLeave(String name, String status) async {
    if (status != 'Approved' && status != 'Rejected') {
      throw Refused('$status is not a decision.');
    }
    final r = await Session.I.dio.get('${_res('Leave Application')}/${Uri.encodeComponent(name)}');
    final doc = (r.data is Map) ? r.data['data'] : null;
    if (doc is! Map) {
      throw Refused(frappeMessage(r.data) ?? '$name could not be read from the site.');
    }
    if ('${doc['docstatus']}' != '0') {
      throw Refused('$name is already ${doc['status'] ?? 'decided'}.');
    }
    final s = await Session.I.dio.post('/api/method/frappe.desk.form.save.savedocs',
        data: {'doc': jsonEncode({...doc, 'status': status}), 'action': 'Submit'},
        options: Options(contentType: Headers.formUrlEncodedContentType));
    final ok = (s.statusCode ?? 0) >= 200 && (s.statusCode ?? 0) < 300;
    if (!ok) {
      throw Refused(frappeMessage(s.data) ?? 'The site refused the decision and said nothing about why.');
    }
  }

  /// How many leave applications wait for this login's decision.
  static Future<int> pendingLeave() async {
    final office = await _viewOnlyStaff();
    return _count('Leave Application', [
      ['status', '=', 'Open'],
      ['docstatus', '=', 0],
      if (office.isNotEmpty) ['employee', 'not in', office.toList()],
    ]);
  }

  /// A month's salary slips for everybody, drafts included — HR's question is
  /// what has been made, not only what has been paid.
  /// The month's real last day, `YYYY-MM-30` for November. The site turns a
  /// Date filter into a date, and 31 November is not one: the Payroll Report
  /// for every month without a 31st was refused.
  static String _monthEnd(String ym) {
    final y = int.tryParse(ym.length >= 4 ? ym.substring(0, 4) : '') ?? 2000;
    final m = int.tryParse(ym.length >= 7 ? ym.substring(5, 7) : '') ?? 1;
    return '$ym-${DateTime(y, m + 1, 0).day.toString().padLeft(2, '0')}';
  }

  static Future<List<Map<String, dynamic>>> slips(String ym) => _read(
        'Salary Slip',
        ['name', 'employee', 'employee_name', 'company', 'department', 'start_date', 'gross_pay', 'total_deduction',
          'net_pay', 'docstatus', 'status'],
        ['name', 'employee', 'net_pay', 'docstatus'],
        filters: [['start_date', '>=', '$ym-01'], ['start_date', '<=', _monthEnd(ym)], ['docstatus', '<', 2]],
        orderBy: 'employee_name asc',
      );

  /// Forgets what the session read, for sign-out.
  static void forget() {
    _people = null;
    _companyCalendar = null;
    _calendars.clear();
  }
}

/// `YYYY-MM-DD` for a date, the site's own spelling.
String ymd(DateTime d) =>
    '${d.year.toString().padLeft(4, '0')}-${d.month.toString().padLeft(2, '0')}-${d.day.toString().padLeft(2, '0')}';
