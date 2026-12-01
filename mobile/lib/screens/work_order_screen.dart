import 'package:flutter/material.dart';
import '../api_client.dart';
import '../models.dart';
import 'signature_capture_screen.dart';

/// Work order detail for a job: itemized pricing (parts/services from the
/// price book) building toward a total the customer authorizes in person by
/// drawing their signature on this device. Once APPROVED (or DECLINED), the
/// work order is immutable — no further line-item edits are accepted by the
/// server (see web/app/api/work-orders/route.ts).
class WorkOrderScreen extends StatefulWidget {
  final Job job;
  const WorkOrderScreen({super.key, required this.job});

  @override
  State<WorkOrderScreen> createState() => _WorkOrderScreenState();
}

class _LineDraft {
  final String? priceBookItemId;
  final String description;
  final double quantity;
  final double unitPrice;
  _LineDraft({this.priceBookItemId, required this.description, required this.quantity, required this.unitPrice});
  double get total => quantity * unitPrice;
}

class _WorkOrderScreenState extends State<WorkOrderScreen> {
  WorkOrder? _workOrder;
  List<PriceBookItem> _priceBook = [];
  final List<_LineDraft> _draftLines = [];
  String? _selectedPriceBookItemId;
  double _quantity = 1;
  bool _loading = true;
  bool _saving = false;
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
      final priceBookRaw = await apiClient.get("/api/pricebook") as List<dynamic>;
      final priceBook = priceBookRaw.map((p) => PriceBookItem.fromJson(p as Map<String, dynamic>)).toList();

      final workOrdersRaw = await apiClient.get("/api/work-orders?jobId=${widget.job.jobId}") as List<dynamic>;
      final workOrders = workOrdersRaw.map((w) => WorkOrder.fromJson(w as Map<String, dynamic>)).toList();

      setState(() {
        _priceBook = priceBook;
        _selectedPriceBookItemId = priceBook.isNotEmpty ? priceBook.first.priceBookItemId : null;
        _workOrder = workOrders.isNotEmpty ? workOrders.first : null;
      });
    } catch (e) {
      setState(() => _error = e.toString());
    } finally {
      setState(() => _loading = false);
    }
  }

  void _addDraftLine() {
    if (_quantity <= 0) {
      setState(() => _error = "Quantity must be greater than zero.");
      return;
    }
    final item = _priceBook.firstWhere(
      (p) => p.priceBookItemId == _selectedPriceBookItemId,
      orElse: () => _priceBook.first,
    );
    setState(() {
      _error = null;
      _draftLines.add(_LineDraft(priceBookItemId: item.priceBookItemId, description: item.name, quantity: _quantity, unitPrice: item.unitPrice));
    });
  }

  Future<void> _createWorkOrder() async {
    if (_draftLines.isEmpty) {
      setState(() => _error = "Add at least one line item first.");
      return;
    }
    setState(() {
      _saving = true;
      _error = null;
    });
    try {
      await apiClient.post("/api/work-orders", {
        "jobId": widget.job.jobId,
        "lineItems": _draftLines
            .map((l) => {"priceBookItemId": l.priceBookItemId, "description": l.description, "quantity": l.quantity, "unitPrice": l.unitPrice})
            .toList(),
      });
      _draftLines.clear();
      await _load();
    } catch (e) {
      setState(() => _error = e.toString());
    } finally {
      setState(() => _saving = false);
    }
  }

  Future<void> _openSignatureCapture() async {
    final wo = _workOrder;
    if (wo == null) return;
    final approved = await Navigator.of(context).push<bool>(
      MaterialPageRoute(
        builder: (_) => SignatureCaptureScreen(
          workOrderId: wo.workOrderId,
          termsText: wo.termsText ?? "",
          lineItems: wo.lineItems,
          total: wo.total,
        ),
      ),
    );
    if (approved != null) _load();
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text("Work Order")),
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : SingleChildScrollView(
              padding: const EdgeInsets.all(16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(widget.job.jobType, style: Theme.of(context).textTheme.titleLarge),
                  Text(widget.job.customerName, style: Theme.of(context).textTheme.bodyMedium),
                  const SizedBox(height: 16),
                  if (_error != null) Padding(padding: const EdgeInsets.only(bottom: 12), child: Text(_error!, style: const TextStyle(color: Colors.red))),
                  if (_workOrder != null) _buildExisting(_workOrder!) else _buildDraftForm(),
                ],
              ),
            ),
    );
  }

  Widget _buildExisting(WorkOrder wo) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Row(
          children: [
            Chip(label: Text(wo.workOrderNumber, style: const TextStyle(fontFamily: "monospace"))),
            const SizedBox(width: 8),
            Chip(label: Text(wo.status)),
          ],
        ),
        const SizedBox(height: 12),
        ...wo.lineItems.map((l) => ListTile(
              dense: true,
              contentPadding: EdgeInsets.zero,
              title: Text("${_qty(l.quantity)} × ${l.description}"),
              subtitle: Text("\$${l.unitPrice.toStringAsFixed(2)} each"),
              trailing: Text("\$${l.lineTotal.toStringAsFixed(2)}"),
            )),
        if (wo.lineItems.isNotEmpty) const Divider(),
        _totalRow("Subtotal", wo.subtotal),
        _totalRow("Tax", wo.taxAmount),
        _totalRow("Total", wo.total, bold: true),
        const SizedBox(height: 16),
        if (wo.status == "APPROVED") ...[
          const Text("Signed and authorized", style: TextStyle(color: Colors.green, fontWeight: FontWeight.w600)),
          if (wo.approvedByName != null) Text("By ${wo.approvedByName}"),
          if (wo.approvedAt != null) Text(wo.approvedAt!, style: const TextStyle(color: Colors.grey)),
        ] else if (wo.status == "DECLINED") ...[
          const Text("Declined by customer", style: TextStyle(color: Colors.red, fontWeight: FontWeight.w600)),
        ] else ...[
          if (wo.termsText != null)
            Padding(
              padding: const EdgeInsets.only(bottom: 16),
              child: Card(child: Padding(padding: const EdgeInsets.all(12), child: Text(wo.termsText!))),
            ),
          ElevatedButton(onPressed: _openSignatureCapture, child: const Text("Get Customer Signature")),
        ],
      ],
    );
  }

  String _qty(double q) => q == q.roundToDouble() ? q.toStringAsFixed(0) : q.toString();

  Widget _totalRow(String label, double amount, {bool bold = false}) {
    final style = TextStyle(fontWeight: bold ? FontWeight.w700 : FontWeight.normal, fontSize: bold ? 16 : 14);
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 2),
      child: Row(
        mainAxisAlignment: MainAxisAlignment.spaceBetween,
        children: [Text(label, style: style), Text("\$${amount.toStringAsFixed(2)}", style: style)],
      ),
    );
  }

  Widget _buildDraftForm() {
    final draftTotal = _draftLines.fold<double>(0, (sum, l) => sum + l.total);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        const Text("No work order yet for this job.", style: TextStyle(color: Colors.grey)),
        const SizedBox(height: 12),
        if (_priceBook.isNotEmpty) ...[
          Row(
            children: [
              Expanded(
                child: DropdownButton<String>(
                  isExpanded: true,
                  value: _selectedPriceBookItemId,
                  items: _priceBook
                      .map((p) => DropdownMenuItem(value: p.priceBookItemId, child: Text("${p.name} (\$${p.unitPrice.toStringAsFixed(2)})")))
                      .toList(),
                  onChanged: (v) => setState(() => _selectedPriceBookItemId = v),
                ),
              ),
              SizedBox(
                width: 60,
                child: TextField(
                  keyboardType: TextInputType.number,
                  decoration: const InputDecoration(labelText: "Qty"),
                  onChanged: (v) => _quantity = double.tryParse(v) ?? 1,
                ),
              ),
              IconButton(icon: const Icon(Icons.add_circle), onPressed: _addDraftLine),
            ],
          ),
        ],
        if (_draftLines.isNotEmpty) ...[
          const SizedBox(height: 8),
          ..._draftLines.asMap().entries.map((e) => ListTile(
                dense: true,
                title: Text("${_qty(e.value.quantity)} × ${e.value.description}"),
                trailing: Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Text("\$${e.value.total.toStringAsFixed(2)}"),
                    IconButton(
                      icon: const Icon(Icons.remove_circle_outline),
                      tooltip: "Remove line",
                      onPressed: () => setState(() => _draftLines.removeAt(e.key)),
                    ),
                  ],
                ),
              )),
          const Divider(),
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 16),
            child: Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                const Text("Subtotal", style: TextStyle(fontWeight: FontWeight.w600)),
                Text("\$${draftTotal.toStringAsFixed(2)}", style: const TextStyle(fontWeight: FontWeight.w600)),
              ],
            ),
          ),
          const SizedBox(height: 16),
          ElevatedButton(
            onPressed: _saving ? null : _createWorkOrder,
            child: _saving ? const SizedBox(height: 16, width: 16, child: CircularProgressIndicator(strokeWidth: 2)) : const Text("Create Work Order"),
          ),
        ],
      ],
    );
  }
}
