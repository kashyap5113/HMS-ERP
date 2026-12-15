frappe.ui.form.on("Hotel Settings", {
    refresh(frm) {
        frm.add_custom_button(__("Create POS Profiles"), function() {
            frappe.confirm(
                __("This will automatically create standard Restaurant and Room Service POS profiles for {0} and configure them in Hotel Settings. Continue?", [frm.doc.company || __("the selected company")]),
                function() {
                    frappe.call({
                        method: "hospitality_core.hospitality_core.doctype.hotel_settings.hotel_settings.create_pos_profiles",
                        args: { company: frm.doc.company },
                        freeze: true,
                        callback: function(r) {
                            if (!r.exc && r.message) {
                                frappe.msgprint({
                                    title: __("Profiles Configured"),
                                    indicator: "green",
                                    message: __("Created/Configured Profiles:<br><b>Restaurant:</b> {0}<br><b>Room:</b> {1}", [r.message.restaurant, r.message.room])
                                });
                                frm.reload_doc();
                            }
                        }
                    });
                }
            );
        }, __("Actions"));

        if (frappe.user.has_role("System Manager")) {
            frm.add_custom_button(__("Load Demo Data"), function() {
                frappe.confirm(
                    __("Load the RJ Hotel & Resorts demo? This fills Property Details and creates room types, rooms, rate plans, guests, demo users, reservations, invoices and payments in {0}. Run it on a demo or test site only.", [frm.doc.company || __("the default company")]),
                    function() {
                        frappe.realtime.off("hospitality_demo_loaded");
                        frappe.realtime.on("hospitality_demo_loaded", function(d) {
                            frappe.realtime.off("hospitality_demo_loaded");
                            frappe.msgprint({ title: __("Demo Data"), indicator: d.indicator, message: d.message });
                            frm.reload_doc();
                        });
                        frappe.call({
                            method: "hospitality_core.demo.loader.load_demo_data",
                            freeze: true,
                            callback: function(r) {
                                if (!r.exc) frappe.show_alert({ message: __("Loading demo data in the background. You will be notified when it finishes."), indicator: "blue" }, 10);
                            }
                        });
                    }
                );
            }, __("Actions"));
        }
    }
});

