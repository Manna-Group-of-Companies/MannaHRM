/// Why a correction is asked for: picked from a list, as on Factor HR (asked
/// for 2 December 2026, with Factor HR's own list, in its order).
///
/// The site keeps one `reason` text on `Employee Attendance Regularization`, so
/// the picked reason goes into it first and anything typed under it after.
/// The approver and the dashboard read the same field as before, unchanged.
///
/// Pure, so the rule can be argued about without a phone
/// (`test/correction_reasons_test.dart`).
library;

const kCorrectionReasons = [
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
];

/// What the list shows before anything is picked.
const kPickReason = '--Select--';

/// The request's `reason`: "Forgot to Punch", or "Forgot to Punch — gate
/// machine did not read" when something was typed under it.
String correctionReason(String picked, String remarks) {
  final more = remarks.trim();
  return more.isEmpty ? picked : '$picked — $more';
}
