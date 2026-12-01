import 'package:flutter/material.dart';
import 'api_client.dart';
import 'screens/account_screen.dart';
import 'screens/login_screen.dart';
import 'screens/my_day_screen.dart';
import 'screens/schedule_screen.dart';

void main() {
  WidgetsFlutterBinding.ensureInitialized();
  apiClient.restore();
  runApp(const ServicesManagerApp());
}

class ServicesManagerApp extends StatelessWidget {
  const ServicesManagerApp({super.key});

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'Services Manager',
      theme: ThemeData(
        colorScheme: ColorScheme.fromSeed(seedColor: const Color(0xFF1E5FA8)),
        useMaterial3: true,
      ),
      home: const AuthGate(),
    );
  }
}

/// Shows the sign-in screen until there's a valid session (and no pending
/// password change), then the main shell. Any 401 signs out and returns here.
class AuthGate extends StatelessWidget {
  const AuthGate({super.key});

  @override
  Widget build(BuildContext context) {
    return ValueListenableBuilder<bool>(
      valueListenable: apiClient.ready,
      builder: (context, ready, _) {
        if (!ready) return const Scaffold(body: Center(child: CircularProgressIndicator()));
        return ValueListenableBuilder<SignedInUser?>(
          valueListenable: apiClient.currentUser,
          builder: (context, user, _) =>
              user == null || user.mustChangePassword ? const LoginScreen() : HomeShell(key: ValueKey(user.userId)),
        );
      },
    );
  }
}

/// Bottom-nav shell: My Day (jobs), Schedule (calendar timeline), Account.
class HomeShell extends StatefulWidget {
  const HomeShell({super.key});
  @override
  State<HomeShell> createState() => _HomeShellState();
}

class _HomeShellState extends State<HomeShell> {
  int _index = 0;

  static const _screens = <Widget>[
    MyDayScreen(),
    ScheduleScreen(),
    AccountScreen(),
  ];

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      body: IndexedStack(index: _index, children: _screens),
      bottomNavigationBar: NavigationBar(
        selectedIndex: _index,
        onDestinationSelected: (i) => setState(() => _index = i),
        destinations: const [
          NavigationDestination(icon: Icon(Icons.today), label: "My Day"),
          NavigationDestination(icon: Icon(Icons.calendar_month), label: "Schedule"),
          NavigationDestination(icon: Icon(Icons.person), label: "Account"),
        ],
      ),
    );
  }
}
