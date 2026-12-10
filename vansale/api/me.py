"""Per-user defaults + profile for the SPA.

The PWA reads this on login / PIN unlock and uses the returned values
to pre-fill invoice forms, payment forms, the van stock page, etc. —
so the UI inherits the same scoping that the server enforces via
Vansale Configuration + User Permission.
"""

from __future__ import annotations

import frappe
from frappe import _

from vansale.vansale.doctype.vansale_settings.vansale_settings import global_flags


def _resolve_mode(*modes: str | None, default: bool) -> bool:
    """Collapse a most-specific-first chain of tri-state modes into a bool.

    Each level is "Enabled", "Disabled" or "Follow Global" (also None / "" on
    rows saved before the field existed). The first level that commits wins;
    if every level defers, `default` — the global master switch — decides.

    Kept in one helper so the per-van and per-user chains cannot drift.
    """
    for mode in modes:
        if mode == "Enabled":
            return True
        if mode == "Disabled":
            return False
    return default


@frappe.whitelist(methods=["GET"])
def config_defaults() -> dict:
    """Return the user's Vansale Configuration defaults.

    Shape:
        {
          "user": "ali@example.com",
          "full_name": "Ali",
          "is_van_user": True,
          "is_van_manager": False,
          "company": "Trading Co",
          "branch": null,
          "default_warehouse": "Van-01 - TC",
          "warehouses": ["Van-01 - TC"],
          "default_cost_center": "Van-01 - TC",
          "cost_centers": ["Van-01 - TC", "Main - TC"],
          "van_code": "VAN-RIYADH-01",
          "currency": "SAR"
        }
    """
    user = frappe.session.user
    if user == "Guest":
        frappe.throw(_("Login required"), frappe.AuthenticationError)

    user_doc = frappe.get_doc("User", user)
    roles = [r.role for r in user_doc.roles]

    perms = frappe.get_all(
        "User Permission",
        filters={"user": user},
        fields=["allow", "for_value", "is_default"],
    )

    company: str | None = None
    branch: str | None = None
    default_warehouse: str | None = None
    default_cost_center: str | None = None
    warehouses: list[str] = []
    cost_centers: list[str] = []

    for p in perms:
        allow = p["allow"]
        value = p["for_value"]
        is_default = bool(p.get("is_default"))
        if allow == "Company":
            if is_default or company is None:
                company = value
        elif allow == "Branch":
            if is_default or branch is None:
                branch = value
        elif allow == "Warehouse":
            warehouses.append(value)
            if is_default:
                default_warehouse = value
        elif allow == "Cost Center":
            cost_centers.append(value)
            if is_default:
                default_cost_center = value

    # The van's own warehouse / cost center / branch / company win over User
    # Permission defaults: other apps (e.g. sf_trading's Branch Configuration)
    # reset a user's permission defaults, which silently moved the van.
    default_warehouse = van_default("Warehouse", user) or default_warehouse
    default_cost_center = van_default("Cost Center", user) or default_cost_center
    branch = van_default("Branch", user) or branch
    company = van_default("Company", user) or company

    # Van code + sales person — first Vansale Configuration that lists this user.
    cfg_user = frappe.db.get_value(
        "Vansale Configuration User",
        {"user": user},
        ["parent", "sales_person", "pin_mode"],
        as_dict=True,
    )
    van_code = cfg_user.parent if cfg_user else None
    sales_person = user_to_sales_person(user)
    require_location = False
    selling_price_list: str | None = None
    van_route_mode: str | None = None
    van_pin_mode: str | None = None
    van_uom_mode: str | None = None
    van_customer_price_mode: str | None = None
    if van_code:
        # require_location is new (v1.0.12); guard with has_field so old sites don't crash
        try:
            if frappe.get_meta("Vansale Configuration").has_field("require_location"):
                require_location = bool(
                    frappe.db.get_value("Vansale Configuration", van_code, "require_location") or 0
                )
        except Exception:
            require_location = False
        # selling_price_list is new (v1.0.18); same has_field guard.
        try:
            if frappe.get_meta("Vansale Configuration").has_field("selling_price_list"):
                selling_price_list = (
                    frappe.db.get_value("Vansale Configuration", van_code, "selling_price_list") or None
                )
        except Exception:
            selling_price_list = None
        # route_mode / pin_mode are new (v1.0.26); same has_field guard. On a
        # site that has not migrated, both stay None → "Follow Global" → the
        # global defaults (both on), i.e. the old always-on behaviour.
        try:
            meta = frappe.get_meta("Vansale Configuration")
            wanted = [
                f
                for f in ("route_mode", "pin_mode", "uom_change_mode", "customer_price_mode")
                if meta.has_field(f)
            ]
            if wanted:
                row = frappe.db.get_value(
                    "Vansale Configuration", van_code, wanted, as_dict=True
                ) or {}
                van_route_mode = row.get("route_mode")
                van_pin_mode = row.get("pin_mode")
                van_uom_mode = row.get("uom_change_mode")
                van_customer_price_mode = row.get("customer_price_mode")
        except Exception:
            van_route_mode = van_pin_mode = van_uom_mode = van_customer_price_mode = None

    # Most specific wins: user row → van → global master switch.
    flags = global_flags()
    enable_route = _resolve_mode(van_route_mode, default=flags["enable_route"])
    require_pin = _resolve_mode(
        cfg_user.pin_mode if cfg_user else None,
        van_pin_mode,
        default=flags["require_pin"],
    )
    allow_uom_change = _resolve_mode(van_uom_mode, default=flags["allow_uom_change"])
    use_customer_price = _resolve_mode(
        van_customer_price_mode, default=flags.get("use_customer_price", False)
    )

    sales_person_name = None
    if sales_person:
        sales_person_name = frappe.db.get_value("Sales Person", sales_person, "sales_person_name") or sales_person

    currency = None
    if company:
        currency = frappe.db.get_value("Company", company, "default_currency")

    from vansale.steelforce import approvals, vehicle

    return {
        "user": user_doc.name,
        "full_name": user_doc.full_name,
        "language": user_doc.language or "en",
        "is_van_user": "Van User" in roles,
        "is_van_manager": "Van Manager" in roles,
        # Administrator's own role rows are not its full list of roles.
        "is_system_manager": user == "Administrator" or "System Manager" in roles,
        "roles": roles,
        "company": company,
        "branch": branch,
        "default_warehouse": default_warehouse,
        "warehouses": warehouses,
        "default_cost_center": default_cost_center,
        "cost_centers": cost_centers,
        "van_code": van_code,
        "currency": currency,
        "sales_person": sales_person,
        "sales_person_name": sales_person_name,
        "require_location": require_location,
        "selling_price_list": selling_price_list,
        "enable_route": enable_route,
        "require_pin": require_pin,
        "allow_uom_change": allow_uom_change,
        "use_customer_price": use_customer_price,
        "currency_precision": amount_precision(),
        "rate_precision": rate_precision(),
        "cash_sale_posting": cash_sale_settings(user)["posting"],
        "split_payment": split_payment_allowed(user),
        "advance_payment": advance_payment_allowed(user),
        "invoice_options": invoice_options(),
        "payment_delete": bool(global_flags().get("allow_delete_draft_payment", True)),
        "confirm_submit": bool(global_flags().get("confirm_before_submit", False)),
        "return_without_invoice": return_without_invoice_allowed(user),
        "print_formats": print_formats(user),
        "print": print_behaviour(user),
        "customer_form": customer_form_config(company),
        "selling_flow": selling_flow(user),
        "approvals": {"enabled": approvals.is_available()},
        # The Vehicle screen (sf_fleet): the user is the Employee on a Vehicle.
        "vehicle": {"enabled": vehicle.is_driver(user)},
        "loyalty": loyalty_settings(company, user),
        # sf_trading runs next to the app (its credit / approval rules need a connection).
        "steelforce": steelforce_rules_active(),
        # Lists a line may be priced from instead of the document's (an offer list).
        "row_price_lists": row_price_lists(),
    }


def loyalty_settings(company: str | None, user: str | None = None) -> dict | None:
    """Steel Force "Loyalty" (written off when the customer pays): the
    company's maximum, and whether a cash sale can carry it (it rides on the
    Payment Entry sf_trading makes, so only a cash sale posted by Payment
    Entry and submitted at once; a cheque always). None where not set up."""
    from vansale import steelforce

    config = steelforce.loyalty_config(company)
    if not config:
        return None
    cash = cash_sale_settings(user)
    return {
        "max": config["max"],
        "on_cash": cash["posting"] == "Payment Entry" and cash["payment_entry_status"] == "Submit",
        "on_collection": collection_payment_entry_status(user) == "Submit",
    }


def current_user_sales_person() -> str | None:
    """Shared helper — used by invoice.save to auto-tag sales_team."""
    return user_to_sales_person(frappe.session.user)


def user_to_sales_person(user: str | None) -> str | None:
    """Map a User to their Sales Person.

    Vansale Configuration User.sales_person first; else the user's "Sales
    Person" User Permission (default one first) — how sites without a
    sales person on the van row (e.g. Badria) link salesmen.

    Used by the Van Route Plan desk-side customer filter (route.py
    customer_query) — the driver they're building the route for may
    not be the logged-in admin, so we can't use session.user.
    """
    if not user:
        return None
    return frappe.db.get_value(
        "Vansale Configuration User",
        {"user": user},
        "sales_person",
    ) or frappe.db.get_value(
        "User Permission",
        {"user": user, "allow": "Sales Person"},
        "for_value",
        order_by="is_default desc, creation asc",
    )


def is_salesman(user: str | None = None) -> bool:
    """A van driver / salesman: has the Van User role, sits on a Vansale
    Configuration, or is linked to a Sales Person (how sites like Badria link
    salesmen without a van row)."""
    user = user or frappe.session.user
    if user == "Administrator":
        return False
    return (
        "Van User" in frappe.get_roles(user)
        or bool(frappe.db.exists("Vansale Configuration User", {"user": user}))
        or bool(user_to_sales_person(user))
    )


def is_office_user(user: str | None = None, default_roles: frozenset[str] | set[str] = frozenset()) -> bool:
    """Whether `user` sees everyone's data (office staff, not a driver).

    Vansale Settings "Office roles" decides when set. Without it, a salesman
    is never office staff, whatever manager roles a role profile gave them
    (Badria's drivers hold Accounts / Stock Manager, which made them see every
    salesman's payments); other users fall back to the caller's `default_roles`.
    """
    user = user or frappe.session.user
    roles = set(frappe.get_roles(user))
    configured = set(
        frappe.get_all("Vansale Office Role", filters={"parenttype": "Vansale Settings"}, pluck="role")
    )
    if configured:
        return bool(roles & configured)
    if is_salesman(user):
        return False
    return bool(roles & set(default_roles))


# Second customer name fields seen on sites, most common first.
_CUSTOMER_NAME_2_CANDIDATES = (
    "custom_customer_name_english",
    "custom_customer_name_arabic",
    "customer_name_in_arabic",
    "custom_arabic_name",
)


def customer_name_2_field() -> str | None:
    """Customer field for a second name (e.g. Arabic / English).

    Vansale Settings "Second customer name field" if it exists on Customer,
    else the first known field that exists; None when the site has none.
    """
    meta = frappe.get_meta("Customer")
    configured = frappe.db.get_single_value("Vansale Settings", "customer_name_2_field")
    for fieldname in ([configured] if configured else []) + list(_CUSTOMER_NAME_2_CANDIDATES):
        if fieldname and meta.has_field(fieldname):
            return fieldname
    return None


def cr_number_field() -> str | None:
    """Customer field for the Commercial Registration number: Vansale Settings
    "CR number field" when it exists on Customer, else the first known one
    (`custom_cr_number`, or sf_trading's `custom_commercial_registration_number`,
    which refuses a VAT customer without it)."""
    meta = frappe.get_meta("Customer")
    configured = frappe.db.get_single_value("Vansale Settings", "cr_number_field") if frappe.get_meta(
        "Vansale Settings"
    ).has_field("cr_number_field") else None
    for fieldname in ([configured] if configured else []) + ["custom_cr_number", "custom_commercial_registration_number"]:
        if fieldname and meta.has_field(fieldname):
            return fieldname
    return None


def row_price_lists() -> list[str]:
    from vansale import steelforce

    return steelforce.row_price_lists()


def steelforce_rules_active() -> bool:
    from vansale import steelforce

    return steelforce.is_active()


def _can_create_b2b() -> bool:
    from vansale import steelforce

    return steelforce.can_create_b2b()


def customer_form_config(company: str | None = None) -> dict:
    """Optional customer fields this site has, for the app's customer form.
    `company`: the user's company — its country is the form's default country
    (the KSA / ZATCA rules follow the country)."""
    from vansale import steelforce

    meta = frappe.get_meta("Customer")
    name_2 = customer_name_2_field()
    return {
        "name_2": {"field": name_2, "label": _(meta.get_label(name_2))} if name_2 else None,
        "cr_number": bool(cr_number_field()),
        # Steel Force (sf_trading): a VAT-registered customer needs its CR number and a
        # document on file before it can be billed; every customer needs a phone.
        "vat_needs_cr_and_document": steelforce_rules_active(),
        "mobile_required": steelforce_rules_active(),
        # Shortest mobile accepted (Steel Force: 10 digits for a Saudi company's customer).
        "mobile_min_digits": steelforce.mobile_min_digits(company),
        "country": frappe.db.get_value("Company", company, "country") if company else None,
        # B2B (company) customers: Steel Force lets only a B2B Creator make one.
        "b2b": _can_create_b2b(),
        # ZATCA "additional number" only where the site's Address has a field for it.
        "additional_number": any(
            frappe.get_meta("Address").has_field(f) for f in ("custom_additional_number", "additional_number")
        ),
    }


def user_to_van_config(user: str | None) -> str | None:
    """Return the Vansale Configuration van_code a user is assigned to."""
    if not user:
        return None
    return frappe.db.get_value(
        "Vansale Configuration User",
        {"user": user},
        "parent",
    )


_VAN_DEFAULT_SOURCES = {
    # allow -> (child doctype, field) on Vansale Configuration; first row wins
    "Warehouse": ("Vansale Configuration Warehouse", "warehouse"),
    "Cost Center": ("Vansale Configuration Cost Center", "cost_center"),
}


def van_default(allow: str, user: str | None = None) -> str | None:
    """The user's van value for a User Permission type (Warehouse, Cost Center,
    Branch, Company), or None when the user has no van / the van leaves it blank.

    Callers prefer this over the user's default User Permission and fall back
    to that, so sites without a van row keep working as before.
    """
    van = user_to_van_config(user or frappe.session.user)
    if not van:
        return None
    if allow in _VAN_DEFAULT_SOURCES:
        child, field = _VAN_DEFAULT_SOURCES[allow]
        return frappe.db.get_value(
            child, {"parent": van, "parenttype": "Vansale Configuration"}, field, order_by="idx asc"
        )
    if allow in ("Branch", "Company"):
        return frappe.db.get_value("Vansale Configuration", van, allow.lower()) or None
    return None


def rate_precision() -> int:
    """Decimals for rates — the precision ERPNext uses for Sales Invoice
    Item.rate: the field's own (Customize Form), else System Settings
    currency precision."""
    from frappe.model.meta import get_field_precision

    return get_field_precision(frappe.get_meta("Sales Invoice Item").get_field("rate"))


def amount_precision() -> int:
    """Decimals for amounts and totals — Sales Invoice grand_total's
    precision, normally System Settings currency precision."""
    from frappe.model.meta import get_field_precision

    return get_field_precision(frappe.get_meta("Sales Invoice").get_field("grand_total"))


DEFAULT_INVOICE_PRINT_FORMAT = "Vansale Tax Invoice"
DEFAULT_RECEIPT_PRINT_FORMAT = "Vansale Payment Receipt"


def _van_value(fieldname: str, user: str | None = None):
    """A field of the user's Vansale Configuration (None if unset / no van)."""
    van = user_to_van_config(user or frappe.session.user)
    if not van or not frappe.get_meta("Vansale Configuration").has_field(fieldname):
        return None
    return frappe.db.get_value("Vansale Configuration", van, fieldname)


def _van_or_global(van_field: str, global_key: str, default, user: str | None = None):
    value = _van_value(van_field, user)
    if value and value != "Follow Global":
        return value
    return global_flags().get(global_key) or default


def cash_sale_settings(user: str | None = None) -> dict:
    """How a cash sale is posted: van → Vansale Settings.

    posting: "POS Invoice" (is_pos; ERPNext applies the company's POS Profile)
             or "Payment Entry" (normal invoice + Payment Entry against it).
    payment_entry_status: "Submit" or "Draft" (office submits later).
    """
    return {
        "posting": _van_or_global("cash_sale_posting_mode", "cash_sale_posting", "POS Invoice", user),
        "payment_entry_status": _van_or_global(
            "cash_payment_entry_status_mode", "cash_payment_entry_status", "Submit", user
        ),
    }


def collection_payment_entry_status(user: str | None = None) -> str:
    """Draft / Submit for Payment Entries from Payment Collection: van →
    Vansale Settings; "Same as cash sale" (the default) keeps the cash-sale
    status, as before the two were separate."""
    status = _van_or_global(
        "collection_payment_entry_status_mode", "collection_payment_entry_status", "Same as cash sale", user
    )
    if status in ("Submit", "Draft"):
        return status
    return cash_sale_settings(user)["payment_entry_status"]


def update_stock_enabled(user: str | None = None) -> bool:
    """Whether an invoice moves stock out of the salesman's warehouse (a van
    sale) or not (an order taker: delivery is done from the branch).
    Van → Vansale Settings (default on)."""
    return _resolve_mode(
        _van_value("update_stock_mode", user), default=global_flags().get("update_stock_on_invoice", True)
    )


def quotation_next_step() -> str:
    """What a submitted quotation becomes in the app: "Sales Order",
    "Sales Invoice" or "Both" (Vansale Settings, default Sales Order)."""
    value = global_flags().get("quotation_next_step")
    return value if value in ("Sales Order", "Sales Invoice", "Both") else "Sales Order"


def selling_flow(user: str | None = None) -> dict:
    """The selling-flow settings the app's screens follow."""
    from vansale import steelforce

    return {
        "update_stock": update_stock_enabled(user),
        "quotation_next_step": quotation_next_step(),
        "return_reasons": steelforce.return_reason_options(),
        "draft_sale_print": steelforce.draft_sale_printable(),
        # Delivery person on cash sales (Steel Force drivers), when asked for.
        "ask_driver": bool(global_flags().get("ask_driver")) and steelforce.has_driver_field(),
        # Cash / credit chosen on sales orders (sites that keep it on the order).
        "order_payment_type": steelforce.has_order_payment_mode(),
    }


def invoice_options() -> dict:
    """Invoice screen options from Vansale Settings: line discount shown, what
    the additional discount applies to (ERPNext `apply_discount_on`), and the
    payment type a new invoice starts on."""
    flags = global_flags()
    apply_on = flags.get("apply_discount_on")
    return {
        "line_discount": bool(flags.get("allow_line_discount", True)),
        "apply_discount_on": apply_on if apply_on in ("Grand Total", "Net Total") else "Grand Total",
        "default_payment": "credit" if flags.get("default_payment_type") == "Credit" else "cash",
    }


def advance_payment_allowed(user: str | None = None) -> bool:
    """Whether a collection may be taken as an advance (left unallocated):
    van → Vansale Settings (default off)."""
    return _resolve_mode(
        _van_value("advance_payment_mode", user), default=global_flags().get("allow_advance_payment", False)
    )


def split_payment_allowed(user: str | None = None) -> bool:
    """Whether a cash sale may be paid with several modes: van → Vansale Settings (default off)."""
    return _resolve_mode(
        _van_value("split_payment_mode", user), default=global_flags().get("allow_split_payment", False)
    )


def return_without_invoice_allowed(user: str | None = None) -> bool:
    """Whether a return may be made without an original invoice: van → Vansale Settings (default off)."""
    return _resolve_mode(
        _van_value("return_without_invoice_mode", user),
        default=global_flags().get("allow_return_without_invoice", False),
    )


def print_formats(user: str | None = None) -> dict:
    """Print formats the app uses: van → Vansale Settings → (Steel Force) the
    company's desk print format → the app's own.

    Quotation / Sales Order have no app layout: they fall back to the
    doctype's default print format (Customize Form), else Standard.
    """
    from vansale import steelforce
    from vansale.utils.company import get_user_company

    # Steel Force: what the company's desk prints (Company > Print Formats)
    # when the van and Vansale Settings choose nothing.
    company = van_default("Company", user) or get_user_company(user)

    def company_or(doctype: str, fallback: str) -> str:
        return steelforce.company_print_format(company, doctype) or fallback

    return {
        "invoice": _van_or_global(
            "invoice_print_format", "invoice_print_format",
            company_or("Sales Invoice", DEFAULT_INVOICE_PRINT_FORMAT), user,
        ),
        "receipt": _van_or_global(
            "receipt_print_format", "receipt_print_format",
            company_or("Payment Entry", DEFAULT_RECEIPT_PRINT_FORMAT), user,
        ),
        "quotation": _van_or_global(
            "quotation_print_format", "quotation_print_format",
            company_or("Quotation", _desk_print_format("Quotation")), user,
        ),
        "sales_order": _van_or_global(
            "sales_order_print_format", "sales_order_print_format",
            company_or("Sales Order", _desk_print_format("Sales Order")), user,
        ),
    }


def _desk_print_format(doctype: str) -> str:
    """The doctype's default print format as desk prints it, else Standard."""
    fmt = frappe.get_meta(doctype).default_print_format
    if fmt and not frappe.db.get_value("Print Format", fmt, "disabled"):
        return fmt
    return "Standard"


def print_behaviour(user: str | None = None) -> dict:
    """Print button / after-submit behaviour, copies and the PDF button: van → Vansale Settings."""
    flags = global_flags()
    return {
        "direct": _resolve_mode(_van_value("direct_print_mode", user), default=flags.get("direct_print", False)),
        "after_submit": _resolve_mode(
            _van_value("print_after_submit_mode", user), default=flags.get("print_after_submit", False)
        ),
        "copies": max(1, int(_van_value("print_copies", user) or flags.get("print_copies") or 1)),
        "pdf_button": _resolve_mode(_van_value("pdf_button_mode", user), default=flags.get("show_pdf_button", True)),
        "share_button": bool(flags.get("show_share_button", True)),
    }


def customer_price_enabled(user: str | None = None) -> bool:
    """Whether customer-specific Item Prices apply for this user's van.

    Van `customer_price_mode` → Vansale Settings `use_customer_price` (off by
    default, since most sites price from the price list only).
    """
    van = user_to_van_config(user or frappe.session.user)
    van_mode = None
    if van and frappe.get_meta("Vansale Configuration").has_field("customer_price_mode"):
        van_mode = frappe.db.get_value("Vansale Configuration", van, "customer_price_mode")
    return _resolve_mode(van_mode, default=global_flags().get("use_customer_price", False))


def current_user_van_price_list() -> str | None:
    """Return the `selling_price_list` configured on the current user's van.

    Used by `item._customer_price_list` to slot van-wide pricing between
    the Customer-specific default and Customer Group defaults. Guarded
    with `has_field` so older sites that haven't migrated yet keep
    working (the field lands in the v3 doctype bump).
    """
    van = user_to_van_config(frappe.session.user)
    if not van:
        return None
    try:
        if not frappe.get_meta("Vansale Configuration").has_field("selling_price_list"):
            return None
    except Exception:
        return None
    return frappe.db.get_value("Vansale Configuration", van, "selling_price_list") or None


@frappe.whitelist(methods=["GET"])
def vans() -> list[dict]:
    """For Van Managers: list all Vansale Configurations (admin picker)."""
    roles = frappe.get_roles(frappe.session.user)
    if "System Manager" not in roles and "Van Manager" not in roles:
        return []
    return frappe.get_all(
        "Vansale Configuration",
        fields=["name", "van_code", "van_name", "company", "branch"],
        order_by="van_code asc",
        limit=200,
    )
