import 'package:flutter/material.dart';
import 'package:intl/intl.dart';
import '../api_client.dart';

/// Schedule screen: shows the technician's upcoming appointments as a
/// today/tomorrow timeline. Appointment data comes from the same
/// /api/schedule endpoint the web calendar uses.
class ScheduleScreen extends StatefulWidget {
  const ScheduleScreen({super.key});
  @override
  State<ScheduleScreen> createState() => _ScheduleScreenState();
}

class _ScheduleScreenState extends State<ScheduleScreen> {
  List<_Appointment> _appointments = [];
  bool _loading = true;
  String? _error;
  int _dayOffset = 0; // 0 = today, 1 = tomorrow, etc.

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() { _loading = true; _error = null; });
    try {
      final now = DateTime.now();
      final from = DateTime(now.year, now.month, now.day);
      final to = from.add(const Duration(days: 7));
      final fmt = DateFormat("yyyy-MM-dd");
      final raw = await apiClient.get("/api/schedule?from=${fmt.format(from)}&to=${fmt.format(to)}") as Map<String, dynamic>;
      final appts = (raw["appointments"] as List<dynamic>? ?? [])
          .map((a) => _Appointment.fromJson(a as Map<String, dynamic>))
          .toList();
      appts.sort((a, b) => a.startTime.compareTo(b.startTime));
      setState(() => _appointments = appts);
    } catch (e) {
      setState(() => _error = e.toString());
    } finally {
      setState(() => _loading = false);
    }
  }

  List<_Appointment> _forDay(int offset) {
    final now = DateTime.now();
    final day = DateTime(now.year, now.month, now.day + offset);
    return _appointments.where((a) {
      final d = a.startTime.toLocal();
      return d.year == day.year && d.month == day.month && d.day == day.day;
    }).toList();
  }

  String _dayLabel(int offset) {
    if (offset == 0) return "Today";
    if (offset == 1) return "Tomorrow";
    final d = DateTime.now().add(Duration(days: offset));
    return DateFormat("EEE, MMM d").format(d);
  }

  Color _priorityColor(String p) => switch (p) {
    "EMERGENCY" => Colors.red,
    "URGENT" => Colors.amber.shade800,
    _ => Colors.blue,
  };

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: const Text("Schedule"),
        actions: [IconButton(icon: const Icon(Icons.refresh), onPressed: _load)],
      ),
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : _error != null
              ? Center(child: Text(_error!, style: const TextStyle(color: Colors.red)))
              : Column(
                  children: [
                    // Day selector
                    SizedBox(
                      height: 48,
                      child: ListView.builder(
                        scrollDirection: Axis.horizontal,
                        padding: const EdgeInsets.symmetric(horizontal: 8),
                        itemCount: 7,
                        itemBuilder: (ctx, i) {
                          final selected = i == _dayOffset;
                          final count = _forDay(i).length;
                          return Padding(
                            padding: const EdgeInsets.symmetric(horizontal: 4, vertical: 6),
                            child: ChoiceChip(
                              label: Text("${_dayLabel(i)}${count > 0 ? ' ($count)' : ''}"),
                              selected: selected,
                              onSelected: (_) => setState(() => _dayOffset = i),
                            ),
                          );
                        },
                      ),
                    ),
                    const Divider(height: 1),
                    // Appointment list for selected day
                    Expanded(
                      child: RefreshIndicator(
                        onRefresh: _load,
                        child: _buildDayList(),
                      ),
                    ),
                  ],
                ),
    );
  }

  Widget _buildDayList() {
    final dayAppts = _forDay(_dayOffset);
    if (dayAppts.isEmpty) {
      return Center(
        child: Text(
          _dayOffset == 0 ? "No appointments today" : "No appointments ${_dayLabel(_dayOffset).toLowerCase()}",
          style: const TextStyle(color: Colors.grey),
        ),
      );
    }
    return ListView.builder(
      padding: const EdgeInsets.all(12),
      itemCount: dayAppts.length,
      itemBuilder: (ctx, i) {
        final a = dayAppts[i];
        final timeFmt = DateFormat("h:mm a");
        return Card(
          margin: const EdgeInsets.symmetric(vertical: 6),
          child: Padding(
            padding: const EdgeInsets.all(12),
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                // Time column
                SizedBox(
                  width: 70,
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(timeFmt.format(a.startTime.toLocal()), style: const TextStyle(fontWeight: FontWeight.w600)),
                      Text(timeFmt.format(a.endTime.toLocal()), style: const TextStyle(fontSize: 12, color: Colors.grey)),
                    ],
                  ),
                ),
                const SizedBox(width: 12),
                // Job info
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(
                        children: [
                          Expanded(child: Text(a.jobType, style: const TextStyle(fontWeight: FontWeight.w600))),
                          if (a.priority == "EMERGENCY" || a.priority == "URGENT")
                            Container(
                              padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                              decoration: BoxDecoration(
                                color: _priorityColor(a.priority).withValues(alpha: 0.15),
                                borderRadius: BorderRadius.circular(4),
                              ),
                              child: Text(a.priority, style: TextStyle(fontSize: 10, fontWeight: FontWeight.w600, color: _priorityColor(a.priority))),
                            ),
                        ],
                      ),
                      const SizedBox(height: 4),
                      Text(a.customerName),
                      Text(a.address, style: const TextStyle(fontSize: 12, color: Colors.grey)),
                      if (a.equipmentType != null)
                        Padding(
                          padding: const EdgeInsets.only(top: 4),
                          child: Text("${a.equipmentManufacturer ?? ''} ${a.equipmentType}", style: const TextStyle(fontSize: 12, color: Colors.grey)),
                        ),
                    ],
                  ),
                ),
              ],
            ),
          ),
        );
      },
    );
  }
}

class _Appointment {
  final String appointmentId;
  final String jobType;
  final String priority;
  final String customerName;
  final String address;
  final DateTime startTime;
  final DateTime endTime;
  final String? equipmentType;
  final String? equipmentManufacturer;

  _Appointment({
    required this.appointmentId,
    required this.jobType,
    required this.priority,
    required this.customerName,
    required this.address,
    required this.startTime,
    required this.endTime,
    this.equipmentType,
    this.equipmentManufacturer,
  });

  factory _Appointment.fromJson(Map<String, dynamic> j) => _Appointment(
        appointmentId: j["appointment_id"] as String,
        jobType: j["job_type"] as String,
        priority: j["priority"] as String,
        customerName: j["customer_name"] as String,
        address: j["address"] as String,
        startTime: DateTime.parse(j["start_time"] as String),
        endTime: DateTime.parse(j["end_time"] as String),
        equipmentType: j["equipment_type"] as String?,
        equipmentManufacturer: j["equipment_manufacturer"] as String?,
      );
}
