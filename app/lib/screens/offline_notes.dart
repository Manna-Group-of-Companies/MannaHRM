import 'package:flutter/material.dart';

import 'package:manna_hr_app/core/saved_reads.dart';
import 'package:manna_hr_app/core/server_clock.dart';
import 'package:manna_hr_app/services/request_queue.dart';
import 'package:manna_hr_app/services/saved_reads.dart';
import 'package:manna_hr_app/ui/brand.dart';

/// Over a screen showing what the phone saved: there is no signal, and how
/// old what is shown is. Nothing while the site is answering.
class SavedCopyNote extends StatelessWidget {
  const SavedCopyNote({super.key});

  @override
  Widget build(BuildContext context) => ValueListenableBuilder<DateTime?>(
        valueListenable: SavedReads.I.showing,
        builder: (_, at, _) =>
            at == null ? const SizedBox.shrink() : Note(savedNote(at, ServerClock.I.now()), kind: NoteKind.warn),
      );
}

/// Leave or corrections asked for with no signal that the site refused once
/// it could be reached — said until the person has read it, because they may
/// have left the screen long before.
class KeptProblemsNote extends StatelessWidget {
  const KeptProblemsNote({super.key});

  @override
  Widget build(BuildContext context) => ValueListenableBuilder<List<String>>(
        valueListenable: RequestQueue.I.problems,
        builder: (_, problems, _) => problems.isEmpty
            ? const SizedBox.shrink()
            : Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Note(problems.join('\n')),
                  Align(
                    alignment: Alignment.centerRight,
                    child: TextButton(
                      onPressed: RequestQueue.I.dismissProblems,
                      child: const Text('OK'),
                    ),
                  ),
                ],
              ),
      );
}
