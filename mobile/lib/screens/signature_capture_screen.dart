import 'dart:convert';
import 'package:flutter/material.dart';
import 'package:signature/signature.dart';
import '../api_client.dart';
import '../models.dart';

/// Full-screen drawing pad for the customer to sign a work order in person,
/// on the technician's phone. Shows the itemized lines and total being
/// authorized, exports the drawing as a base64 PNG and posts it to
/// PATCH /api/work-orders with action "approve". The customer can also
/// decline, which posts action "decline".
///
/// Pops with `true` on approve, `false` on decline, `null` if backed out.
///
/// This is a good-practice signature capture (immutable snapshot of the
/// terms + drawn signature + typed name + timestamp), not a lawyer-reviewed
/// ESIGN Act/UETA-compliant e-signature implementation. See DEMO_STATUS.md.
class SignatureCaptureScreen extends StatefulWidget {
  final String workOrderId;
  final String termsText;
  final List<WorkOrderLine> lineItems;
  final double total;

  const SignatureCaptureScreen({
    super.key,
    required this.workOrderId,
    required this.termsText,
    this.lineItems = const [],
    required this.total,
  });

  @override
  State<SignatureCaptureScreen> createState() => _SignatureCaptureScreenState();
}

class _SignatureCaptureScreenState extends State<SignatureCaptureScreen> {
  final SignatureController _controller = SignatureController(penStrokeWidth: 3, penColor: Colors.black);
  final TextEditingController _nameController = TextEditingController();
  bool _submitting = false;
  String? _error;

  @override
  void dispose() {
    _controller.dispose();
    _nameController.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    if (_controller.isEmpty) {
      setState(() => _error = "Please draw your signature above.");
      return;
    }
    if (_nameController.text.trim().isEmpty) {
      setState(() => _error = "Please type your full name.");
      return;
    }

    setState(() {
      _submitting = true;
      _error = null;
    });

    try {
      final pngBytes = await _controller.toPngBytes();
      if (pngBytes == null) {
        throw Exception("Could not capture the signature. Please try again.");
      }
      final base64Image = "data:image/png;base64,${base64Encode(pngBytes)}";

      await apiClient.patch("/api/work-orders", {
        "workOrderId": widget.workOrderId,
        "action": "approve",
        "signatureImage": base64Image,
        "approvedByName": _nameController.text.trim(),
      });

      if (mounted) Navigator.of(context).pop(true);
    } catch (e) {
      setState(() => _error = e.toString());
    } finally {
      if (mounted) setState(() => _submitting = false);
    }
  }

  Future<void> _decline() async {
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text("Decline this work order?"),
        content: const Text("The work order will be closed and can no longer be signed."),
        actions: [
          TextButton(onPressed: () => Navigator.of(ctx).pop(false), child: const Text("Go back")),
          FilledButton(
            style: FilledButton.styleFrom(backgroundColor: Colors.red),
            onPressed: () => Navigator.of(ctx).pop(true),
            child: const Text("Decline"),
          ),
        ],
      ),
    );
    if (confirmed != true) return;
    setState(() {
      _submitting = true;
      _error = null;
    });
    try {
      await apiClient.patch("/api/work-orders", {"workOrderId": widget.workOrderId, "action": "decline"});
      if (mounted) Navigator.of(context).pop(false);
    } catch (e) {
      setState(() => _error = e.toString());
    } finally {
      if (mounted) setState(() => _submitting = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text("Customer Signature")),
      body: SingleChildScrollView(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            if (widget.lineItems.isNotEmpty) ...[
              const Text("You are authorizing", style: TextStyle(fontWeight: FontWeight.w600)),
              ...widget.lineItems.map((l) => ListTile(
                    dense: true,
                    contentPadding: EdgeInsets.zero,
                    title: Text("${l.quantity == l.quantity.roundToDouble() ? l.quantity.toStringAsFixed(0) : l.quantity} × ${l.description}"),
                    trailing: Text("\$${l.lineTotal.toStringAsFixed(2)}"),
                  )),
              Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  const Text("Total (incl. tax)", style: TextStyle(fontWeight: FontWeight.w700)),
                  Text("\$${widget.total.toStringAsFixed(2)}", style: const TextStyle(fontWeight: FontWeight.w700)),
                ],
              ),
              const SizedBox(height: 12),
            ],
            Card(
              child: Padding(
                padding: const EdgeInsets.all(12),
                child: Text(widget.termsText, style: Theme.of(context).textTheme.bodyMedium),
              ),
            ),
            const SizedBox(height: 16),
            const Text("Sign below", style: TextStyle(fontWeight: FontWeight.w600)),
            const SizedBox(height: 8),
            Container(
              height: 220,
              decoration: BoxDecoration(border: Border.all(color: Colors.grey.shade400), borderRadius: BorderRadius.circular(8)),
              child: Signature(controller: _controller, backgroundColor: Colors.white),
            ),
            Align(
              alignment: Alignment.centerRight,
              child: TextButton(onPressed: () => _controller.clear(), child: const Text("Clear")),
            ),
            const SizedBox(height: 8),
            TextField(
              controller: _nameController,
              decoration: const InputDecoration(labelText: "Type your full name", border: OutlineInputBorder()),
            ),
            const SizedBox(height: 16),
            if (_error != null) Padding(padding: const EdgeInsets.only(bottom: 12), child: Text(_error!, style: const TextStyle(color: Colors.red))),
            ElevatedButton(
              onPressed: _submitting ? null : _submit,
              child: _submitting
                  ? const SizedBox(height: 16, width: 16, child: CircularProgressIndicator(strokeWidth: 2))
                  : const Text("Confirm & Authorize"),
            ),
            const SizedBox(height: 8),
            TextButton(
              onPressed: _submitting ? null : _decline,
              style: TextButton.styleFrom(foregroundColor: Colors.red),
              child: const Text("Customer declines"),
            ),
          ],
        ),
      ),
    );
  }
}
