import 'package:flutter/material.dart';

/// Built-in quick help for technicians. Kept in the app (not a web link) so it
/// works even when the phone can't reach the server.
class HelpScreen extends StatelessWidget {
  const HelpScreen({super.key});

  static const _topics = <(String, IconData, String)>[
    (
      "Can't connect",
      Icons.wifi_off,
      "1. Open the Tailscale app and make sure it says Connected.\n"
          "2. Check the Server address on the sign-in screen (it looks like https://services.your-network.ts.net).\n"
          "3. Still stuck? Call the office — the server may be restarting.",
    ),
    (
      "My day and job status",
      Icons.today,
      "My Day lists your jobs. Tap a job for the address, notes and the customer's phone number (tap it to call).\n\n"
          "Move the job along as you go: En route → In progress → Completed. Steps can't be skipped. "
          "If plans change while you're en route, you can step back to Scheduled. Only the office can cancel a job.",
    ),
    (
      "Work orders and signatures",
      Icons.draw,
      "Before you finish, open the job's work order and add the parts and services from the price book. "
          "Prices and member discounts fill in automatically.\n\n"
          "Hand the phone to the customer to sign and type their name. Once signed, the work order is locked. "
          "If they decline, record the decline. The office invoices from the signed work order.",
    ),
    (
      "Notes and photos",
      Icons.photo_camera,
      "Add notes and photos to a job from Job Detail — model plates, before/after shots, anything the next tech should know.",
    ),
    (
      "Passwords",
      Icons.password,
      "Change your password under Account → Change password (at least 10 characters). "
          "Forgot it? Ask the owner to reset it — you'll get a temporary password and pick a new one when you sign in.",
    ),
    (
      "Lost or new phone",
      Icons.phonelink_lock,
      "Tell the office right away. They can sign you out of every device and remove the phone from Tailscale. "
          "On the new phone: install Tailscale, sign in, install this app, and sign in again.",
    ),
  ];

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text("Help")),
      body: ListView(
        children: [
          for (final (title, icon, body) in _topics)
            ExpansionTile(
              leading: Icon(icon),
              title: Text(title),
              childrenPadding: const EdgeInsets.fromLTRB(16, 0, 16, 16),
              expandedCrossAxisAlignment: CrossAxisAlignment.start,
              children: [Text(body)],
            ),
          const Padding(
            padding: EdgeInsets.all(16),
            child: Text("The full help center is in the web console under Help."),
          ),
        ],
      ),
    );
  }
}
