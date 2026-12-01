/// Data models mirroring the shapes returned by the shared Next.js API routes
/// (see web/app/api/*/route.ts). Kept intentionally simple/flat to match what
/// the routes already return — no separate DTO/mapping layer for this demo.
library;

class Job {
  final String jobId;
  final String jobType;
  final String description;
  final String priority;
  final String status;
  final String customerName;
  final String? customerPhone;
  final String address;
  final String? equipmentId;
  final String? appointmentId;
  final String? technicianId;
  final String? technicianName;

  Job({
    required this.jobId,
    required this.jobType,
    required this.description,
    required this.priority,
    required this.status,
    required this.customerName,
    this.customerPhone,
    required this.address,
    this.equipmentId,
    this.appointmentId,
    this.technicianId,
    this.technicianName,
  });

  factory Job.fromJson(Map<String, dynamic> j) => Job(
        jobId: j["job_id"] as String,
        jobType: j["job_type"] as String,
        description: (j["description"] as String?) ?? "",
        priority: j["priority"] as String,
        status: j["status"] as String,
        customerName: j["customer_name"] as String,
        customerPhone: j["primary_phone"] as String?,
        equipmentId: j["equipment_id"] as String?,
        address: j["address"] as String,
        appointmentId: j["appointment_id"] as String?,
        technicianId: j["technician_id"] as String?,
        technicianName: j["technician_name"] as String?,
      );
}

class PriceBookItem {
  final String priceBookItemId;
  final String name;
  final String itemType;
  final double unitPrice;

  PriceBookItem({required this.priceBookItemId, required this.name, required this.itemType, required this.unitPrice});

  factory PriceBookItem.fromJson(Map<String, dynamic> j) => PriceBookItem(
        priceBookItemId: j["price_book_item_id"] as String,
        name: j["name"] as String,
        itemType: j["item_type"] as String,
        unitPrice: double.parse(j["unit_price"].toString()),
      );
}

class Invoice {
  final String invoiceId;
  final String invoiceNumber;
  final String status;
  final double total;

  Invoice({required this.invoiceId, required this.invoiceNumber, required this.status, required this.total});

  factory Invoice.fromJson(Map<String, dynamic> j) => Invoice(
        invoiceId: j["invoice_id"] as String,
        invoiceNumber: j["invoice_number"] as String,
        status: j["status"] as String,
        total: double.parse(j["total"].toString()),
      );
}

/// One itemized line on a work order, as returned in `line_items` by
/// GET /api/work-orders.
class WorkOrderLine {
  final String description;
  final double quantity;
  final double unitPrice;
  final double lineTotal;

  WorkOrderLine({required this.description, required this.quantity, required this.unitPrice, required this.lineTotal});

  factory WorkOrderLine.fromJson(Map<String, dynamic> j) => WorkOrderLine(
        description: j["description"] as String,
        quantity: double.parse(j["quantity"].toString()),
        unitPrice: double.parse(j["unit_price"].toString()),
        lineTotal: double.parse(j["line_total"].toString()),
      );
}

/// A priced, itemized estimate tied to a job that the customer authorizes
/// in person (drawn signature on the technician's phone) before the job can
/// be invoiced. See web/app/api/work-orders/route.ts for the server side.
class WorkOrder {
  final String workOrderId;
  final String workOrderNumber;
  final String status;
  final double subtotal;
  final double taxAmount;
  final double total;
  final String? termsText;
  final String? approvedByName;
  final String? approvedAt;
  final List<WorkOrderLine> lineItems;

  WorkOrder({
    required this.workOrderId,
    required this.workOrderNumber,
    required this.status,
    required this.subtotal,
    required this.taxAmount,
    required this.total,
    this.termsText,
    this.approvedByName,
    this.approvedAt,
    this.lineItems = const [],
  });

  bool get isFinal => status == "APPROVED" || status == "DECLINED";

  factory WorkOrder.fromJson(Map<String, dynamic> j) => WorkOrder(
        workOrderId: j["work_order_id"] as String,
        workOrderNumber: j["work_order_number"] as String,
        status: j["status"] as String,
        subtotal: double.parse(j["subtotal"].toString()),
        taxAmount: double.parse(j["tax_amount"].toString()),
        total: double.parse(j["total"].toString()),
        termsText: j["terms_text"] as String?,
        approvedByName: j["approved_by_name"] as String?,
        approvedAt: j["approved_at"] as String?,
        lineItems: ((j["line_items"] as List<dynamic>?) ?? [])
            .map((l) => WorkOrderLine.fromJson(l as Map<String, dynamic>))
            .toList(),
      );
}

/// Equipment (HVAC unit) installed at a service location.
class Equipment {
  final String equipmentId;
  final String equipmentType;
  final String? manufacturer;
  final String? model;
  final String? serialNumber;
  final double? tonnage;
  final double? seerAfueRating;
  final String? refrigerantType;
  final String? installDate;
  final String? warrantyExpires;
  final bool warrantyActive;
  final String? lastServiceDate;
  final String? locationOnSite;
  final String condition;
  final bool recommendReplacement;
  final String? notes;

  Equipment({
    required this.equipmentId,
    required this.equipmentType,
    this.manufacturer,
    this.model,
    this.serialNumber,
    this.tonnage,
    this.seerAfueRating,
    this.refrigerantType,
    this.installDate,
    this.warrantyExpires,
    this.warrantyActive = false,
    this.lastServiceDate,
    this.locationOnSite,
    this.condition = "GREEN",
    this.recommendReplacement = false,
    this.notes,
  });

  factory Equipment.fromJson(Map<String, dynamic> j) => Equipment(
        equipmentId: j["equipment_id"] as String,
        equipmentType: j["equipment_type"] as String,
        manufacturer: j["manufacturer"] as String?,
        model: j["model"] as String?,
        serialNumber: j["serial_number"] as String?,
        tonnage: j["tonnage"] != null ? double.tryParse(j["tonnage"].toString()) : null,
        seerAfueRating: j["seer_afue_rating"] != null ? double.tryParse(j["seer_afue_rating"].toString()) : null,
        refrigerantType: j["refrigerant_type"] as String?,
        installDate: j["install_date"] as String?,
        warrantyExpires: j["warranty_expires"] as String?,
        warrantyActive: j["warranty_active"] == true,
        lastServiceDate: j["last_service_date"] as String?,
        locationOnSite: j["location_on_site"] as String?,
        condition: (j["condition"] as String?) ?? "GREEN",
        recommendReplacement: j["recommend_replacement"] == true,
        notes: j["notes"] as String?,
      );
}

/// A technician note attached to a job.
class JobNote {
  final String noteId;
  final String? noteText;
  final String? photoUrl;
  final String? author;
  final String createdAt;

  JobNote({required this.noteId, this.noteText, this.photoUrl, this.author, required this.createdAt});

  factory JobNote.fromJson(Map<String, dynamic> j) => JobNote(
        noteId: j["note_id"] as String,
        noteText: j["note_text"] as String?,
        photoUrl: j["photo_url"] as String?,
        author: j["author"] as String?,
        createdAt: j["created_at"] as String,
      );
}

/// Summary of a customer's active service agreement (returned inline on job data).
class AgreementSummary {
  final String tierName;
  final double discountPct;

  AgreementSummary({required this.tierName, required this.discountPct});

  factory AgreementSummary.fromJson(Map<String, dynamic> j) => AgreementSummary(
        tierName: j["tier_name"] as String,
        discountPct: double.parse(j["discount_pct"].toString()),
      );
}
