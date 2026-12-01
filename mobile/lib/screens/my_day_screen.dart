import 'package:flutter/material.dart';
import '../api_client.dart';
import '../models.dart';
import 'job_detail_screen.dart';
import 'price_book_screen.dart';

/// "My Day" — the technician's home screen: today's/this week's assigned jobs.
/// Online-only for this build; offline-first sync is a separately scoped spike
/// (see the plan's Part 3 findings), not silently half-built here.
class MyDayScreen extends StatefulWidget {
  const MyDayScreen({super.key});
  @override
  State<MyDayScreen> createState() => _MyDayScreenState();
}

class _MyDayScreenState extends State<MyDayScreen> {
  List<Job> _jobs = [];
  bool _loading = true;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final raw = await apiClient.get("/api/jobs") as List<dynamic>;
      setState(() => _jobs = raw.map((j) => Job.fromJson(j as Map<String, dynamic>)).toList());
    } catch (e) {
      setState(() => _error = e.toString());
    } finally {
      setState(() => _loading = false);
    }
  }

  Color _statusColor(String status) {
    switch (status) {
      case "SCHEDULED":
        return Colors.blue;
      case "EN_ROUTE":
        return Colors.teal;
      case "IN_PROGRESS":
        return Colors.amber.shade800;
      case "COMPLETED":
        return Colors.green;
      case "INVOICED":
        return Colors.purple;
      case "UNSCHEDULED":
        return Colors.orange;
      default:
        return Colors.grey;
    }
  }

  @override
  Widget build(BuildContext context) {
    const visible = {"SCHEDULED", "EN_ROUTE", "IN_PROGRESS", "COMPLETED"};
    final myJobs = _jobs.where((j) => visible.contains(j.status)).toList();

    return Scaffold(
      appBar: AppBar(
        title: const Text("My Day"),
        actions: [
          IconButton(
            icon: const Icon(Icons.menu_book),
            tooltip: "Price Book",
            onPressed: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => const PriceBookScreen())),
          ),
          IconButton(icon: const Icon(Icons.refresh), onPressed: _load),
        ],
      ),
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : _error != null
              ? Center(
                  child: Padding(
                    padding: const EdgeInsets.all(24),
                    child: Text(_error!, style: const TextStyle(color: Colors.red), textAlign: TextAlign.center),
                  ),
                )
              : RefreshIndicator(
                  onRefresh: _load,
                  child: myJobs.isEmpty
                      ? const Center(child: Text("No jobs assigned yet."))
                      : ListView.builder(
                          padding: const EdgeInsets.all(12),
                          itemCount: myJobs.length,
                          itemBuilder: (context, i) {
                            final job = myJobs[i];
                            return Card(
                              margin: const EdgeInsets.symmetric(vertical: 6),
                              child: ListTile(
                                title: Text(job.jobType, style: const TextStyle(fontWeight: FontWeight.w600)),
                                subtitle: Text("${job.customerName}\n${job.address}"),
                                isThreeLine: true,
                                trailing: Chip(
                                  label: Text(job.status, style: const TextStyle(fontSize: 11, color: Colors.white)),
                                  backgroundColor: _statusColor(job.status),
                                ),
                                onTap: () => Navigator.of(context)
                                    .push(MaterialPageRoute(builder: (_) => JobDetailScreen(job: job)))
                                    .then((_) => _load()),
                              ),
                            );
                          },
                        ),
                ),
    );
  }
}
