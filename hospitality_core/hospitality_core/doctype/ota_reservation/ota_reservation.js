frappe.ui.form.on("OTA Reservation", {
    refresh(frm) {
        if (frm.doc.import_status === "Pending") {
            frm.add_custom_button(__("Accept Reservation"), function() {
                frappe.confirm(
                    __("Are you sure you want to accept this OTA reservation and create an ERPNext Hotel Reservation?"),
                    function() {
                        frappe.call({
                            method: "hospitality_core.api.channex.accept_ota_reservation",
                            args: { ota_reservation_name: frm.doc.name },
                            freeze: true,
                            freeze_message: __("Creating Hotel Reservation..."),
                            callback: function(r) {
                                if (r.message && r.message.success) {
                                    frappe.show_alert({
                                        message: __("Hotel Reservation {0} created successfully!", [r.message.reservation]),
                                        indicator: "green"
                                    });
                                    frm.reload_doc();
                                }
                            }
                        });
                    }
                );
            }).addClass("btn-primary");

            frm.add_custom_button(__("Reject Reservation"), function() {
                frappe.prompt([
                    {
                        fieldname: "reason",
                        fieldtype: "Small Text",
                        label: __("Rejection Reason"),
                        reqd: 1
                    }
                ], function(values) {
                    frappe.call({
                        method: "hospitality_core.api.channex.reject_ota_reservation",
                        args: {
                            ota_reservation_name: frm.doc.name,
                            reason: values.reason
                        },
                        freeze: true,
                        freeze_message: __("Rejecting OTA Reservation..."),
                        callback: function(r) {
                            if (r.message && r.message.success) {
                                frappe.show_alert({
                                    message: __("OTA Reservation rejected."),
                                    indicator: "orange"
                                });
                                frm.reload_doc();
                            }
                        }
                    });
                }, __("Reject OTA Reservation"), __("Confirm Reject"));
            }).addClass("btn-danger");
        } else if (frm.doc.import_status === "Accepted" && frm.doc.hotel_reservation) {
            frm.add_custom_button(__("View Hotel Reservation"), function() {
                frappe.set_route("Form", "Hotel Reservation", frm.doc.hotel_reservation);
            });
        }
    }
});

