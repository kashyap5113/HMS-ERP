frappe.ui.form.on("Hotel Channex Settings", {
    refresh(frm) {
        if (!frm.doc.webhook_url) {
            frm.set_value("webhook_url", window.location.origin + "/api/method/hospitality_core.api.channex.handle_webhook");
        }
        frm.add_custom_button(__("Test Connection"), function() {
            frappe.call({
                method: "hospitality_core.api.channex.test_connection",
                freeze: true,
                freeze_message: __("Testing Channex connection..."),
                callback: function(r) {
                    if (r.message && r.message.success) {
                        frappe.msgprint({
                            title: __("Connection Successful"),
                            message: __("Successfully connected to Channex! {0}", [r.message.details || ""]),
                            indicator: "green"
                        });
                        frm.reload_doc();
                    }
                }
            });
        });

        frm.add_custom_button(__("Poll Revisions Now"), function() {
            frappe.call({
                method: "hospitality_core.api.channex.manual_poll_revisions",
                freeze: true,
                freeze_message: __("Polling Channex revisions feed..."),
                callback: function(r) {
                    if (r.message) {
                        frappe.msgprint({
                            title: __("Poll Complete"),
                            message: __("Processed {0} revisions ({1} new/updated).", [r.message.processed || 0, r.message.created_or_updated || 0]),
                            indicator: "blue"
                        });
                        frm.reload_doc();
                    }
                }
            });
        });
    }
});

