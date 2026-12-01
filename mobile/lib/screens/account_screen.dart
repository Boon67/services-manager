import 'package:flutter/material.dart';
import '../api_client.dart';
import 'login_screen.dart';
import 'help_screen.dart';

/// Signed-in user, server, change password and sign out.
class AccountScreen extends StatelessWidget {
  const AccountScreen({super.key});

  @override
  Widget build(BuildContext context) {
    final user = apiClient.currentUser.value;
    return Scaffold(
      appBar: AppBar(title: const Text("Account")),
      body: ListView(
        children: [
          ListTile(
            leading: const Icon(Icons.person),
            title: Text(user?.fullName ?? ""),
            subtitle: Text("${user?.username ?? ""} · ${user?.role.replaceAll("_", " ").toLowerCase() ?? ""}"),
          ),
          ListTile(leading: const Icon(Icons.dns), title: const Text("Server"), subtitle: Text(apiClient.baseUrl)),
          const Divider(),
          ListTile(
            leading: const Icon(Icons.password),
            title: const Text("Change password"),
            onTap: () => showChangePasswordDialog(context),
          ),
          ListTile(
            leading: const Icon(Icons.help_outline),
            title: const Text("Help"),
            onTap: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => const HelpScreen())),
          ),
          ListTile(
            leading: const Icon(Icons.logout),
            title: const Text("Sign out"),
            onTap: () => apiClient.logout(),
          ),
        ],
      ),
    );
  }
}
