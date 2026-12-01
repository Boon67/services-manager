import 'package:flutter/material.dart';
import 'package:image_picker/image_picker.dart';
import '../api_client.dart';

/// Photos at this job's address: equipment, model/serial plates and the site.
/// Technicians add photos here (camera or gallery), tagged with a type and,
/// optionally, the piece of equipment. Past photos of the address are shown too,
/// so the tech can see what was there last visit.
class JobPhotosSection extends StatefulWidget {
  final String jobId;
  final String? equipmentId;
  const JobPhotosSection({super.key, required this.jobId, this.equipmentId});

  @override
  State<JobPhotosSection> createState() => _JobPhotosSectionState();
}

const photoCategories = <String, String>{
  "EQUIPMENT": "Equipment",
  "MODEL_PLATE": "Model / serial plate",
  "SITE": "Site / address",
  "PROBLEM": "Problem found",
  "COMPLETED_WORK": "Completed work",
  "OTHER": "Other",
};

class _PhotoEquipment {
  final String id;
  final String label;
  _PhotoEquipment(this.id, this.label);
}

String _equipmentLabel(Map<String, dynamic> e) {
  final type = ((e["equipment_type"] as String?) ?? "").replaceAll("_", " ").toLowerCase();
  final makeModel = [e["manufacturer"], e["model"]].whereType<String>().where((s) => s.isNotEmpty).join(" ");
  return [type, makeModel].where((s) => s.isNotEmpty).join(" · ");
}

class _JobPhotosSectionState extends State<JobPhotosSection> {
  String? _locationId;
  List<_PhotoEquipment> _equipment = [];
  List<Map<String, dynamic>> _photos = [];
  bool _loading = true;
  bool _uploading = false;
  String? _error;
  bool _thisJobOnly = false;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() { _loading = true; _error = null; });
    try {
      final ctx = await apiClient.get("/api/photos/context?jobId=${widget.jobId}") as Map<String, dynamic>;
      _locationId = ctx["locationId"] as String;
      _equipment = (ctx["equipment"] as List<dynamic>)
          .map((e) => _PhotoEquipment(e["equipment_id"] as String, _equipmentLabel(e as Map<String, dynamic>)))
          .toList();
      final list = await apiClient.get("/api/photos?locationId=$_locationId") as List<dynamic>;
      _photos = list.cast<Map<String, dynamic>>();
    } catch (e) {
      _error = e.toString();
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _add() async {
    final source = await showModalBottomSheet<ImageSource>(
      context: context,
      builder: (ctx) => SafeArea(
        child: Wrap(children: [
          ListTile(leading: const Icon(Icons.camera_alt), title: const Text("Take a photo"), onTap: () => Navigator.of(ctx).pop(ImageSource.camera)),
          ListTile(leading: const Icon(Icons.photo_library), title: const Text("Choose from gallery"), onTap: () => Navigator.of(ctx).pop(ImageSource.gallery)),
        ]),
      ),
    );
    if (source == null) return;
    final picker = ImagePicker();
    // imageQuality makes the picker return a JPEG (HEIC photos are converted); the
    // server resizes again, so keep plenty of detail for reading model plates.
    final List<XFile> images;
    if (source == ImageSource.camera) {
      final shot = await picker.pickImage(source: source, maxWidth: 3000, imageQuality: 90);
      images = shot == null ? [] : [shot];
    } else {
      images = await picker.pickMultiImage(maxWidth: 3000, imageQuality: 90, limit: 10);
    }
    if (images.isEmpty || !mounted) return;

    final details = await showModalBottomSheet<_PhotoDetails>(
      context: context,
      isScrollControlled: true,
      builder: (ctx) => _PhotoDetailsSheet(
        count: images.length,
        equipment: _equipment,
        initialEquipmentId: widget.equipmentId,
      ),
    );
    if (details == null) return;

    setState(() => _uploading = true);
    var failed = 0;
    String? lastError;
    for (final img in images) {
      try {
        final bytes = await img.readAsBytes();
        final modified = source == ImageSource.camera ? DateTime.now() : await img.lastModified();
        await apiClient.uploadPhoto(
          bytes: bytes,
          filename: img.name.isEmpty ? "photo.jpg" : img.name,
          fields: {
            "jobId": widget.jobId,
            "category": details.category,
            if (details.equipmentId != null) "equipmentId": details.equipmentId!,
            if (details.caption.isNotEmpty) "caption": details.caption,
            "takenAt": modified.toUtc().toIso8601String(),
          },
        );
      } catch (e) {
        failed++;
        lastError = e.toString();
      }
    }
    if (!mounted) return;
    setState(() => _uploading = false);
    final ok = images.length - failed;
    ScaffoldMessenger.of(context).showSnackBar(SnackBar(
      content: Text(failed == 0 ? "$ok photo${ok == 1 ? "" : "s"} uploaded." : "$ok uploaded, $failed failed: $lastError"),
    ));
    _load();
  }

  @override
  Widget build(BuildContext context) {
    final shown = _thisJobOnly ? _photos.where((p) => p["job_id"] == widget.jobId).toList() : _photos;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Row(children: [
          const Icon(Icons.photo_camera, size: 20),
          const SizedBox(width: 8),
          Text("Photos", style: Theme.of(context).textTheme.titleMedium),
          const Spacer(),
          FilledButton.icon(
            onPressed: _uploading || _loading || _locationId == null ? null : _add,
            icon: _uploading
                ? const SizedBox(width: 16, height: 16, child: CircularProgressIndicator(strokeWidth: 2))
                : const Icon(Icons.add_a_photo),
            label: Text(_uploading ? "Uploading…" : "Add"),
          ),
        ]),
        if (_photos.isNotEmpty)
          Wrap(spacing: 8, children: [
            ChoiceChip(label: Text("This address (${_photos.length})"), selected: !_thisJobOnly, onSelected: (_) => setState(() => _thisJobOnly = false)),
            ChoiceChip(
              label: Text("This job (${_photos.where((p) => p["job_id"] == widget.jobId).length})"),
              selected: _thisJobOnly,
              onSelected: (_) => setState(() => _thisJobOnly = true),
            ),
          ]),
        const SizedBox(height: 8),
        if (_loading)
          const Padding(padding: EdgeInsets.all(8), child: Center(child: CircularProgressIndicator()))
        else if (_error != null)
          Text(_error!, style: const TextStyle(color: Colors.red))
        else if (shown.isEmpty)
          const Text("No photos yet. Snap the equipment and its model/serial plate.", style: TextStyle(color: Colors.grey))
        else
          GridView.builder(
            shrinkWrap: true,
            physics: const NeverScrollableScrollPhysics(),
            itemCount: shown.length,
            gridDelegate: const SliverGridDelegateWithFixedCrossAxisCount(crossAxisCount: 3, mainAxisSpacing: 6, crossAxisSpacing: 6),
            itemBuilder: (ctx, i) {
              final p = shown[i];
              return GestureDetector(
                onTap: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => PhotoViewerScreen(photos: shown, initialIndex: i))),
                child: ClipRRect(
                  borderRadius: BorderRadius.circular(6),
                  child: Stack(fit: StackFit.expand, children: [
                    Image.network(apiClient.url("/api/photos/${p["photo_id"]}/file?size=thumb"),
                        headers: apiClient.authHeaders, fit: BoxFit.cover,
                        errorBuilder: (_, _, _) => const ColoredBox(color: Colors.black12, child: Icon(Icons.broken_image))),
                    Positioned(
                      left: 0, right: 0, bottom: 0,
                      child: Container(
                        color: Colors.black54,
                        padding: const EdgeInsets.symmetric(horizontal: 4, vertical: 2),
                        child: Text(photoCategories[p["category"]] ?? "", maxLines: 1, overflow: TextOverflow.ellipsis,
                            style: const TextStyle(color: Colors.white, fontSize: 10)),
                      ),
                    ),
                  ]),
                ),
              );
            },
          ),
      ],
    );
  }
}

class _PhotoDetails {
  final String category;
  final String? equipmentId;
  final String caption;
  _PhotoDetails(this.category, this.equipmentId, this.caption);
}

class _PhotoDetailsSheet extends StatefulWidget {
  final int count;
  final List<_PhotoEquipment> equipment;
  final String? initialEquipmentId;
  const _PhotoDetailsSheet({required this.count, required this.equipment, this.initialEquipmentId});

  @override
  State<_PhotoDetailsSheet> createState() => _PhotoDetailsSheetState();
}

class _PhotoDetailsSheetState extends State<_PhotoDetailsSheet> {
  late String _category;
  String? _equipmentId;
  final _caption = TextEditingController();

  @override
  void initState() {
    super.initState();
    _equipmentId = widget.equipment.any((e) => e.id == widget.initialEquipmentId) ? widget.initialEquipmentId : null;
    _category = _equipmentId != null ? "EQUIPMENT" : "SITE";
  }

  @override
  void dispose() {
    _caption.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: EdgeInsets.fromLTRB(16, 16, 16, MediaQuery.of(context).viewInsets.bottom + 16),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text("${widget.count} photo${widget.count == 1 ? "" : "s"}", style: Theme.of(context).textTheme.titleMedium),
          const SizedBox(height: 12),
          const Text("What is it?"),
          Wrap(
            spacing: 6,
            children: photoCategories.entries
                .map((c) => ChoiceChip(label: Text(c.value), selected: _category == c.key, onSelected: (_) => setState(() => _category = c.key)))
                .toList(),
          ),
          const SizedBox(height: 12),
          DropdownButtonFormField<String?>(
            initialValue: _equipmentId,
            isExpanded: true,
            decoration: const InputDecoration(labelText: "Equipment", border: OutlineInputBorder()),
            items: [
              const DropdownMenuItem<String?>(value: null, child: Text("None — the address/site")),
              ...widget.equipment.map((e) => DropdownMenuItem<String?>(value: e.id, child: Text(e.label, overflow: TextOverflow.ellipsis))),
            ],
            onChanged: (v) => setState(() {
              _equipmentId = v;
              if (v != null && _category == "SITE") _category = "EQUIPMENT";
            }),
          ),
          const SizedBox(height: 12),
          TextField(
            controller: _caption,
            maxLength: 500,
            decoration: const InputDecoration(labelText: "Caption (optional)", hintText: "e.g. Data plate on condenser", border: OutlineInputBorder()),
          ),
          const SizedBox(height: 8),
          SizedBox(
            width: double.infinity,
            child: FilledButton(
              onPressed: () => Navigator.of(context).pop(_PhotoDetails(_category, _equipmentId, _caption.text.trim())),
              child: const Text("Upload"),
            ),
          ),
        ],
      ),
    );
  }
}

/// Full-screen photo with its details (date taken, who uploaded it, equipment, camera, GPS).
class PhotoViewerScreen extends StatefulWidget {
  final List<Map<String, dynamic>> photos;
  final int initialIndex;
  const PhotoViewerScreen({super.key, required this.photos, required this.initialIndex});

  @override
  State<PhotoViewerScreen> createState() => _PhotoViewerScreenState();
}

class _PhotoViewerScreenState extends State<PhotoViewerScreen> {
  late final PageController _pages = PageController(initialPage: widget.initialIndex);
  late int _index = widget.initialIndex;

  String _when(String? iso) {
    if (iso == null) return "Unknown";
    final d = DateTime.parse(iso).toLocal();
    return "${d.month}/${d.day}/${d.year} ${d.hour}:${d.minute.toString().padLeft(2, '0')}";
  }

  @override
  Widget build(BuildContext context) {
    final p = widget.photos[_index];
    final equipment = p["equipment_id"] != null ? _equipmentLabel(p) : null;
    final lines = <String>[
      "Taken: ${p["taken_at"] != null ? _when(p["taken_at"] as String?) : "unknown"}",
      "Uploaded: ${_when(p["uploaded_at"] as String?)} by ${p["uploaded_by_name"] ?? "unknown"}",
      if (equipment != null) "Equipment: $equipment${p["serial_number"] != null ? " · S/N ${p["serial_number"]}" : ""}",
      if (p["job_type"] != null) "Job: ${p["job_type"]}",
      if (p["camera"] != null) "Camera: ${p["camera"]}",
      if (p["gps_lat"] != null) "GPS: ${p["gps_lat"]}, ${p["gps_lng"]}",
    ];
    return Scaffold(
      backgroundColor: Colors.black,
      appBar: AppBar(
        backgroundColor: Colors.black,
        foregroundColor: Colors.white,
        title: Text("${photoCategories[p["category"]] ?? "Photo"} (${_index + 1}/${widget.photos.length})"),
      ),
      body: Column(children: [
        Expanded(
          child: PageView.builder(
            controller: _pages,
            itemCount: widget.photos.length,
            onPageChanged: (i) => setState(() => _index = i),
            itemBuilder: (_, i) => InteractiveViewer(
              maxScale: 5,
              child: Image.network(apiClient.url("/api/photos/${widget.photos[i]["photo_id"]}/file"),
                  headers: apiClient.authHeaders, fit: BoxFit.contain,
                  loadingBuilder: (_, child, progress) => progress == null ? child : const Center(child: CircularProgressIndicator())),
            ),
          ),
        ),
        Container(
          width: double.infinity,
          color: Colors.black87,
          padding: const EdgeInsets.all(12),
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            if ((p["caption"] as String?)?.isNotEmpty ?? false)
              Padding(padding: const EdgeInsets.only(bottom: 6), child: Text(p["caption"] as String, style: const TextStyle(color: Colors.white, fontSize: 15))),
            ...lines.map((l) => Text(l, style: const TextStyle(color: Colors.white70, fontSize: 12))),
          ]),
        ),
      ]),
    );
  }
}
