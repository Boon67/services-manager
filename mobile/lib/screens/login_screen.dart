import 'package:flutter/material.dart';
import '../api_client.dart';

/// Sign-in screen: server address, username, password. If the account has a
/// temporary password (new user or owner reset), asks for a new one before
/// continuing.
class LoginScreen extends StatefulWidget {
  const LoginScreen({super.key});
  @override
  State<LoginScreen> createState() => _LoginScreenState();
}

class _LoginScreenState extends State<LoginScreen> {
  final _server = TextEditingController(text: apiClient.baseUrl);
  final _username = TextEditingController();
  final _password = TextEditingController();
  bool _busy = false;
  String? _error;

  @override
  void dispose() {
    _server.dispose();
    _username.dispose();
    _password.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    setState(() { _busy = true; _error = null; });
    try {
      final user = await apiClient.login(_server.text, _username.text, _password.text);
      if (user.mustChangePassword && mounted) {
        await showChangePasswordDialog(context, currentPassword: _password.text, required: true);
      }
    } on ApiException catch (e) {
      setState(() => _error = e.message);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      body: SafeArea(
        child: Center(
          child: SingleChildScrollView(
            padding: const EdgeInsets.all(24),
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 400),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Text("Services Manager", style: Theme.of(context).textTheme.headlineSmall, textAlign: TextAlign.center),
                  const SizedBox(height: 4),
                  const Text("Technician sign-in", textAlign: TextAlign.center),
                  const SizedBox(height: 24),
                  TextField(
                    controller: _server,
                    decoration: const InputDecoration(labelText: "Server", hintText: "https://services.your-tailnet.ts.net"),
                    keyboardType: TextInputType.url,
                    autocorrect: false,
                  ),
                  const SizedBox(height: 12),
                  TextField(
                    controller: _username,
                    decoration: const InputDecoration(labelText: "Username"),
                    autocorrect: false,
                    textInputAction: TextInputAction.next,
                  ),
                  const SizedBox(height: 12),
                  TextField(
                    controller: _password,
                    decoration: const InputDecoration(labelText: "Password"),
                    obscureText: true,
                    onSubmitted: (_) => _busy ? null : _submit(),
                  ),
                  if (_error != null) ...[
                    const SizedBox(height: 12),
                    Text(_error!, style: TextStyle(color: Theme.of(context).colorScheme.error)),
                  ],
                  const SizedBox(height: 20),
                  FilledButton(
                    onPressed: _busy ? null : _submit,
                    child: Text(_busy ? "Signing in…" : "Sign in"),
                  ),
                  const SizedBox(height: 12),
                  const Text("Forgot your password? Ask the owner to reset it.", textAlign: TextAlign.center),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}

/// Change-password dialog. When [required] is true (temporary password) it can't
/// be dismissed except by signing out.
Future<void> showChangePasswordDialog(BuildContext context, {String? currentPassword, bool required = false}) {
  return showDialog<void>(
    context: context,
    barrierDismissible: !required,
    builder: (_) => _ChangePasswordDialog(currentPassword: currentPassword, required: required),
  );
}

class _ChangePasswordDialog extends StatefulWidget {
  final String? currentPassword;
  final bool required;
  const _ChangePasswordDialog({this.currentPassword, required this.required});
  @override
  State<_ChangePasswordDialog> createState() => _ChangePasswordDialogState();
}

class _ChangePasswordDialogState extends State<_ChangePasswordDialog> {
  late final _current = TextEditingController(text: widget.currentPassword ?? "");
  final _next = TextEditingController();
  final _confirm = TextEditingController();
  bool _busy = false;
  String? _error;

  @override
  void dispose() {
    _current.dispose();
    _next.dispose();
    _confirm.dispose();
    super.dispose();
  }

  Future<void> _save() async {
    if (_next.text != _confirm.text) {
      setState(() => _error = "New passwords don't match.");
      return;
    }
    setState(() { _busy = true; _error = null; });
    try {
      await apiClient.changePassword(_current.text, _next.text);
      if (mounted) Navigator.of(context).pop();
    } on ApiException catch (e) {
      setState(() => _error = e.message);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return AlertDialog(
      title: const Text("Change password"),
      content: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          if (widget.required) const Text("You're using a temporary password. Choose a new one to continue."),
          if (widget.currentPassword == null)
            TextField(controller: _current, obscureText: true, decoration: const InputDecoration(labelText: "Current password")),
          TextField(controller: _next, obscureText: true, decoration: const InputDecoration(labelText: "New password (min 10)")),
          TextField(controller: _confirm, obscureText: true, decoration: const InputDecoration(labelText: "Confirm new password")),
          if (_error != null) ...[
            const SizedBox(height: 8),
            Text(_error!, style: TextStyle(color: Theme.of(context).colorScheme.error)),
          ],
        ],
      ),
      actions: [
        TextButton(
          onPressed: _busy
              ? null
              : () async {
                  if (widget.required) await apiClient.logout();
                  if (context.mounted) Navigator.of(context).pop();
                },
          child: Text(widget.required ? "Sign out" : "Cancel"),
        ),
        FilledButton(onPressed: _busy ? null : _save, child: const Text("Save")),
      ],
    );
  }
}
