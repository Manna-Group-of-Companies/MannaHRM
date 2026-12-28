/// Birthday and festival wishes on the home screen (asked for 2 December 2026).
///
/// A person is wished on their own birthday, read off their Employee record,
/// and on every named day on their own Holiday List — so HR decides which
/// festivals get a wish by keeping the list, and nothing in the app has to be
/// changed for next year's Onam. New Year's Day is wished as well, list or no
/// list: it is nobody's paid holiday here, and it falls on the same date every
/// year (asked for the same day).
///
/// Everybody gets their own wish and nobody else's. HR's home does not list
/// the group's birthdays (asked for the same day).
///
/// Pure, so the rule can be argued about without a phone
/// (`test/wishes_test.dart`).
library;

enum WishKind { birthday, festival }

/// Which picture and colours a wish is drawn in — `ui/festive.dart` holds them.
enum WishLook {
  birthday,
  christmas,
  newYear,
  onam,
  vishu,
  national,
  deepavali,
  eid,
  goodFriday,
  lamp,
  mayDay,
  gandhi,

  /// Any festival with no picture of its own, so a day HR adds to the list
  /// next year is still dressed for.
  garland,
}

class Wish {
  const Wish({required this.kind, required this.title, this.festival = ''});

  final WishKind kind;

  /// "Happy birthday, Anand!" or "Merry Christmas, Anand!".
  final String title;

  /// The day's own name as the list has it — "Christmas" — or '' for a
  /// birthday.
  final String festival;

  WishLook get look => kind == WishKind.birthday ? WishLook.birthday : lookFor(festival);
}

final _muslimFestival = RegExp(r'\b(e?id|ramzan|ramadan|ramadhan|bakri?d|milad|miladi|nabi|muharram|islamic|hijri)\b');

/// The look of a festival, by the name on the Holiday List.
///
/// The Muslim festivals are read first, because "Islamic New Year" is not
/// fireworks.
WishLook lookFor(String festival) {
  final n = festival.toLowerCase();
  bool any(List<String> words) => words.any(n.contains);
  if (_muslimFestival.hasMatch(n)) return WishLook.eid;
  if (any(['christmas', 'xmas'])) return WishLook.christmas;
  if (any(['good friday', 'maundy'])) return WishLook.goodFriday;
  if (n.contains('new year')) return WishLook.newYear;
  if (n.contains('onam')) return WishLook.onam;
  if (n.contains('vishu')) return WishLook.vishu;
  if (any(['republic', 'independence'])) return WishLook.national;
  if (any(['deepavali', 'deepawali', 'diwali', 'divali'])) return WishLook.deepavali;
  if (any(['navami', 'navam', 'dasami', 'dashami', 'dussehra', 'dasara', 'ayudha', 'pooja', 'puja', 'karthika'])) {
    return WishLook.lamp;
  }
  if (any(['may day', 'labour', 'labor'])) return WishLook.mayDay;
  if (n.contains('gandhi')) return WishLook.gandhi;
  return WishLook.garland;
}

/// The line under every wish.
const kWishFrom = 'From all of us at Manna Group.';

/// The days wished when the holiday list cannot be read — no signal, or no
/// list on the person's record or their company. Fixed dates only: a festival
/// that moves with the moon would be wished on the wrong day in a year this
/// table was not updated, which is worse than not being wished at all.
const kBuiltInFestivals = {
  '01-01': "New Year's Day",
  '01-26': 'Republic Day',
  '05-01': 'May Day',
  '08-15': 'Independence Day',
  '10-02': 'Gandhi Jayanti',
  '12-25': 'Christmas',
};

/// Wished every year whatever the list says.
const kAlwaysWished = {'01-01': "New Year's Day"};

/// Wished from the 1st of the month they fall in until the day itself, not on
/// the day alone (asked for 22 December 2026).
const kMonthLong = {WishLook.christmas, WishLook.onam};

/// A row on a Holiday List that is a day off and not an occasion: every Sunday
/// on the group's list says "Sunday", and the site names a blank one
/// "Holiday" (`rules.sundays_are_week_off`).
final _notAnOccasion = RegExp(
  r'^(monday|tuesday|wednesday|thursday|friday|saturday|sunday|week(ly)? ?off|holiday|off)$',
  caseSensitive: false,
);

/// The festival a Holiday List row names, or '' when it names none.
///
/// Judged by the description, never by `weekly_off`: the site marks every
/// Sunday a week off, so a Christmas that falls on a Sunday carries the flag
/// and is still Christmas. The description is a Text Editor field, so a row
/// typed on the desk can arrive wrapped in HTML.
String festivalName(String description) {
  final text = description
      .replaceAll(RegExp(r'<[^>]*>'), ' ')
      .replaceAll('&nbsp;', ' ')
      .replaceAll('&amp;', '&')
      .replaceAll(RegExp(r'\s+'), ' ')
      .trim();
  return _notAnOccasion.hasMatch(text) ? '' : text;
}

/// How a festival is wished. "Happy" by default; Good Friday is a day of
/// mourning, and wishing somebody a happy one is the mistake people remember.
String festivalGreeting(String name) {
  final n = name.toLowerCase();
  if (n.contains('christmas')) return 'Merry Christmas';
  if (n.contains('good friday')) return 'A blessed Good Friday';
  // Muharram is a month of mourning to many who keep it.
  if (n.contains('muharram')) return 'A blessed Muharram';
  if (RegExp(r'\b(e?id|ramzan|ramadan|ramadhan|bakri?d)\b').hasMatch(n)) return 'Eid Mubarak';
  if (n.contains('new year')) return 'Happy New Year';
  // "Onam - Uthradam" and "Onam - Thiruvonam" are both Onam to the person
  // being wished.
  if (n.contains('onam')) return 'Happy Onam';
  return n.startsWith('happy ') ? name : 'Happy $name';
}

/// Whether [today] (YYYY-MM-DD) is the birthday of somebody born on [birthDate].
///
/// Somebody born on 29 February is wished on 28 February in a year without
/// one, rather than not at all. A birth date in this year or later is a typing
/// slip on the record, not a birthday.
bool isBirthday(String? birthDate, String today) {
  final b = _ymd(birthDate);
  final t = _ymd(today);
  if (b == null || t == null || b.$1 >= t.$1) return false;
  if (b.$2 == 2 && b.$3 == 29 && !_leap(t.$1)) return t.$2 == 2 && t.$3 == 28;
  return b.$2 == t.$2 && b.$3 == t.$3;
}

/// Everything to wish this person [today] (YYYY-MM-DD): their birthday first,
/// then the day's festivals, each greeting once. A day with neither is wished
/// the [kMonthLong] festival still to come this month, if there is one: another
/// festival's own day — Independence Day in Onam's month — is never shared.
///
/// [holidays] is the person's Holiday List for the month, as the site sends it
/// (`holiday_date`, `description`); null means it could not be read, and then
/// [kBuiltInFestivals] stands in. A list that *was* read is the whole answer:
/// a day HR left off it is not wished, bar [kAlwaysWished].
List<Wish> wishesFor({
  required String today,
  String? birthDate,
  String name = '',
  List<Map<String, dynamic>>? holidays,
}) {
  if (_ymd(today) == null) return const [];
  final first = name.trim().split(RegExp(r'\s+')).first;
  String titled(String greeting) => first.isEmpty ? '$greeting!' : '$greeting, $first!';

  final out = <Wish>[];
  if (isBirthday(birthDate, today)) out.add(Wish(kind: WishKind.birthday, title: titled('Happy birthday')));

  final md = today.substring(5, 10);
  final names = <String>[
    if (holidays == null)
      ?kBuiltInFestivals[md]
    else
      for (final h in holidays)
        if ('${h['holiday_date'] ?? ''}'.startsWith(today)) festivalName('${h['description'] ?? ''}'),
    ?kAlwaysWished[md],
  ];
  final said = <String>{};
  void wish(String n) {
    if (n.isEmpty) return;
    final greeting = festivalGreeting(n);
    if (said.add(greeting)) out.add(Wish(kind: WishKind.festival, title: titled(greeting), festival: n));
  }

  names.forEach(wish);
  if (out.isEmpty) _comingThisMonth(today, holidays).forEach(wish);
  return out;
}

/// The [kMonthLong] festivals after [today] and in its month.
List<String> _comingThisMonth(String today, List<Map<String, dynamic>>? holidays) {
  final month = today.substring(0, 7);
  final days = holidays == null
      ? [for (final e in kBuiltInFestivals.entries) ('${today.substring(0, 4)}-${e.key}', e.value)]
      : [for (final h in holidays) ('${h['holiday_date'] ?? ''}', festivalName('${h['description'] ?? ''}'))];
  return [
    for (final (date, name) in days)
      if (date.startsWith(month) &&
          date.substring(0, 10).compareTo(today.substring(0, 10)) > 0 &&
          kMonthLong.contains(lookFor(name)))
        name,
  ];
}

(int, int, int)? _ymd(String? iso) {
  final m = RegExp(r'^(\d{4})-(\d{2})-(\d{2})').firstMatch(iso ?? '');
  if (m == null) return null;
  return (int.parse(m.group(1)!), int.parse(m.group(2)!), int.parse(m.group(3)!));
}

bool _leap(int y) => (y % 4 == 0 && y % 100 != 0) || y % 400 == 0;
