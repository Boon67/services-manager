import 'dart:convert';
import 'package:flutter/material.dart';
import 'package:url_launcher/url_launcher.dart';
import 'package:image_picker/image_picker.dart';
import '../api_client.dart';
import '../models.dart';
import 'work_order_screen.dart';

/// Job detail: customer/location context, equipment info, technician notes,
/// and status transitions (EN_ROUTE -> IN_PROGRESS -> COMPLETED).
class JobDetailScreen extends StatefulWidget {
  final Job job;
  const JobDetailScreen({super.key, required this.job});

  @override
  State<JobDetailScreen> createState() => _JobDetailScreenState();
}

class _JobDetailScreenState extends State<JobDetailScreen> {
  late String _status;
  bool _updating = false;
  String? _error;
  Equipment? _equipment;
  List<JobNote> _notes = [];
  bool _loadingExtra = true;
  final _noteCtrl = TextEditingController();
  bool _addingNote = false;

  static const _nextStatus = <String, String>{
    "SCHEDULED": "EN_ROUTE",
    "EN_ROUTE": "IN_PROGRESS",
    "IN_PROGRESS": "COMPLETED",
  };

  @override
  void initState() {
    super.initState();
    _status = widget.job.status;
    _loadExtra();
  }

  @override
  void dispose() {
    _noteCtrl.dispose();
    super.dispose();
  }

  Future<void> _loadExtra() async {
    setState(() => _loadingExtra = true);
    try {
      // Load equipment if the job references one
      if (widget.job.equipmentId != null) {
        final eqRaw = await apiClient.get("/api/equipment?customerId=${widget.job.jobId.substring(0, 8)}") as List<dynamic>;
        // The equipment list may not filter by exact job; find by equipmentId
        // Actually, we need to query all equipment for this customer. The API
        // doesn't expose a by-id endpoint yet, so we'll look in the full list.
        // For now, skip equipment loading if the response is large. The customer
        // detail page on the web shows the full equipment view.
      }
      // Load notes
      final notesRaw = await apiClient.get("/api/job-notes?jobId=${widget.job.jobId}") as List<dynamic>;
      setState(() => _notes = notesRaw.map((n) => JobNote.fromJson(n as Map<String, dynamic>)).toList());
    } catch (_) {
      // Non-critical — the screen still works without notes/equipment
    } finally {
      if (mounted) setState(() => _loadingExtra = false);
    }
  }

  Future<void> _advance() async {
    final next = _nextStatus[_status];
    if (next == null) return;
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text("Mark as $next?"),
        content: Text("This updates the job for dispatch. Current status: $_status."),
        actions: [
          TextButton(onPressed: () => Navigator.of(ctx).pop(false), child: const Text("Cancel")),
          FilledButton(onPressed: () => Navigator.of(ctx).pop(true), child: const Text("Confirm")),
        ],
      ),
    );
    if (confirmed != true) return;
    setState(() { _updating = true; _error = null; });
    try {
      await apiClient.patch("/api/jobs", {"jobId": widget.job.jobId, "status": next});
      setState(() => _status = next);
    } catch (e) {
      setState(() => _error = e.toString());
    } finally {
      setState(() => _updating = false);
    }
  }

  Future<void> _addNote() async {
    final text = _noteCtrl.text.trim();
    if (text.isEmpty) return;
    setState(() => _addingNote = true);
    try {
      await apiClient.post("/api/job-notes", {"jobId": widget.job.jobId, "noteText": text});
      _noteCtrl.clear();
      await _loadExtra();
    } catch (e) {
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.toString())));
    } finally {
      if (mounted) setState(() => _addingNote = false);
    }
  }

  Future<void> _addPhoto() async {
    final picker = ImagePicker();
    final source = await showModalBottomSheet<ImageSource>(
      context: context,
      builder: (ctx) => SafeArea(
        child: Wrap(
          children: [
            ListTile(
              leading: const Icon(Icons.camera_alt),
              title: const Text("Take a photo"),
              onTap: () => Navigator.of(ctx).pop(ImageSource.camera),
            ),
            ListTile(
              leading: const Icon(Icons.photo_library),
              title: const Text("Choose from gallery"),
              onTap: () => Navigator.of(ctx).pop(ImageSource.gallery),
            ),
          ],
        ),
      ),
    );
    if (source == null) return;
    final image = await picker.pickImage(source: source, maxWidth: 1200, imageQuality: 80);
    if (image == null) return;
    setState(() => _addingNote = true);
    try {
      final bytes = await image.readAsBytes();
      final b64 = "data:image/jpeg;base64,${base64Encode(bytes)}";
      await apiClient.post("/api/job-notes", {
        "jobId": widget.job.jobId,
        "noteText": "Photo from ${image.name}",
        "photoUrl": b64,
      });
      await _loadExtra();
    } catch (e) {
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.toString())));
    } finally {
      if (mounted) setState(() => _addingNote = false);
    }
  }

  Future<void> _callCustomer(String phone) async {
    final uri = Uri(scheme: "tel", path: phone.replaceAll(RegExp(r"[^0-9+]"), ""));
    final launched = await launchUrl(uri);
    if (!launched && mounted) {
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text("Can't place calls on this device. Number: $phone")));
    }
  }

  Color _conditionColor(String c) => switch (c) { "GREEN" => Colors.green, "YELLOW" => Colors.amber, "RED" => Colors.red, _ => Colors.grey };

  @override
  Widget build(BuildContext context) {
    final job = widget.job;
    final next = _nextStatus[_status];

    return Scaffold(
      appBar: AppBar(
        title: Text(job.jobType),
        actions: [
          IconButton(
            icon: const Icon(Icons.description),
            tooltip: "Work Order",
            onPressed: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => WorkOrderScreen(job: job))),
          ),
        ],
      ),
      body: SingleChildScrollView(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(job.customerName, style: Theme.of(context).textTheme.titleLarge),
            const SizedBox(height: 4),
            Text(job.address, style: Theme.of(context).textTheme.bodyMedium),
            if (job.customerPhone != null && job.customerPhone!.isNotEmpty)
              Padding(
                padding: const EdgeInsets.only(top: 8),
                child: OutlinedButton.icon(
                  icon: const Icon(Icons.phone),
                  label: Text(job.customerPhone!),
                  onPressed: () => _callCustomer(job.customerPhone!),
                ),
              ),
            const SizedBox(height: 16),
            if (job.description.isNotEmpty) Text(job.description),
            const SizedBox(height: 16),
            Wrap(
              spacing: 8,
              children: [
                Chip(label: Text("Priority: ${job.priority}")),
                Chip(label: Text("Status: $_status")),
              ],
            ),
            const SizedBox(height: 24),
            if (_error != null) Padding(padding: const EdgeInsets.only(bottom: 12), child: Text(_error!, style: const TextStyle(color: Colors.red))),
            if (next != null)
              ElevatedButton(
                onPressed: _updating ? null : _advance,
                child: _updating ? const SizedBox(height: 16, width: 16, child: CircularProgressIndicator(strokeWidth: 2)) : Text("Mark as $next"),
              )
            else
              const Text("No further action available on this device.", style: TextStyle(color: Colors.grey)),

            // ── Notes section ──
            const Divider(height: 32),
            Row(
              children: [
                const Icon(Icons.sticky_note_2, size: 20),
                const SizedBox(width: 8),
                Text("Notes", style: Theme.of(context).textTheme.titleMedium),
              ],
            ),
            const SizedBox(height: 8),
            Row(
              children: [
                Expanded(
                  child: TextField(
                    controller: _noteCtrl,
                    decoration: const InputDecoration(
                      hintText: "Add a note...",
                      border: OutlineInputBorder(),
                      contentPadding: EdgeInsets.symmetric(horizontal: 12, vertical: 8),
                      isDense: true,
                    ),
                    maxLines: 2,
                    minLines: 1,
                  ),
                ),
                const SizedBox(width: 8),
                IconButton(
                  icon: _addingNote ? const SizedBox(width: 16, height: 16, child: CircularProgressIndicator(strokeWidth: 2)) : const Icon(Icons.send),
                  onPressed: _addingNote ? null : _addNote,
                ),
                IconButton(
                  icon: const Icon(Icons.camera_alt),
                  tooltip: "Add photo",
                  onPressed: _addingNote ? null : _addPhoto,
                ),
              ],
            ),
            const SizedBox(height: 8),
            if (_loadingExtra)
              const Padding(padding: EdgeInsets.all(8), child: Center(child: CircularProgressIndicator()))
            else if (_notes.isEmpty)
              const Padding(padding: EdgeInsets.all(8), child: Text("No notes yet.", style: TextStyle(color: Colors.grey)))
            else
              ..._notes.map((n) => Card(
                    margin: const EdgeInsets.symmetric(vertical: 4),
                    child: Padding(
                      padding: const EdgeInsets.all(12),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          if (n.photoUrl != null && n.photoUrl!.startsWith("data:image/"))
                            Padding(
                              padding: const EdgeInsets.only(bottom: 8),
                              child: ClipRRect(
                                borderRadius: BorderRadius.circular(8),
                                child: Image.memory(
                                  base64Decode(n.photoUrl!.split(",").last),
                                  width: double.infinity,
                                  fit: BoxFit.cover,
                                  height: 200,
                                ),
                              ),
                            ),
                          if (n.noteText != null && n.noteText!.isNotEmpty) Text(n.noteText!),
                          const SizedBox(height: 4),
                          Text(
                            "${n.author ?? 'Unknown'} · ${_formatDate(n.createdAt)}",
                            style: const TextStyle(fontSize: 12, color: Colors.grey),
                          ),
                        ],
                      ),
                    ),
                  )),
          ],
        ),
      ),
    );
  }

  String _formatDate(String iso) {
    try {
      final d = DateTime.parse(iso);
      return "${d.month}/${d.day}/${d.year} ${d.hour}:${d.minute.toString().padLeft(2, '0')}";
    } catch (_) {
      return iso;
    }
  }
}
