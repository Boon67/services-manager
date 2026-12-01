import 'package:flutter/material.dart';
import '../api_client.dart';
import '../models.dart';

/// Read-only price book lookup — the "look up a part's price without calling
/// the office" screen from the PRD's mobile day-planner module.
class PriceBookScreen extends StatefulWidget {
  const PriceBookScreen({super.key});
  @override
  State<PriceBookScreen> createState() => _PriceBookScreenState();
}

class _PriceBookScreenState extends State<PriceBookScreen> {
  List<PriceBookItem> _items = [];
  bool _loading = true;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    try {
      final raw = await apiClient.get("/api/pricebook") as List<dynamic>;
      setState(() {
        _items = raw.map((i) => PriceBookItem.fromJson(i as Map<String, dynamic>)).toList();
        _loading = false;
      });
    } catch (e) {
      setState(() {
        _error = e.toString();
        _loading = false;
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text("Price Book")),
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : _error != null
              ? Center(child: Text(_error!, style: const TextStyle(color: Colors.red)))
              : ListView.builder(
                  itemCount: _items.length,
                  itemBuilder: (context, i) {
                    final item = _items[i];
                    return ListTile(
                      title: Text(item.name),
                      subtitle: Text(item.itemType),
                      trailing: Text("\$${item.unitPrice.toStringAsFixed(2)}", style: const TextStyle(fontWeight: FontWeight.w600)),
                    );
                  },
                ),
    );
  }
}
