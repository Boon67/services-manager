import 'package:flutter/material.dart';
import 'screens/my_day_screen.dart';
import 'screens/schedule_screen.dart';

void main() {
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
      home: const HomeShell(),
    );
  }
}

/// Bottom-nav shell: My Day (jobs) and Schedule (calendar timeline).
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
        ],
      ),
    );
  }
}
