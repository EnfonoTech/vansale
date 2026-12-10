"""The Vehicle screen (sf_fleet): whether the signed-in user gets it.

The screen calls `sf_fleet.api.driver` itself (their vehicle, Request Service, their requests); vansale only says
whether to show it, in the user's settings (`api.me.config_defaults` -> `vehicle.enabled`). A driver is whom sf_fleet
calls one: the active Employee whose User ID is the user, named as Employee on at least one Vehicle. No role is
needed. On a site without sf_fleet, or with an sf_fleet older than its service requests, the answer is no.
"""

from __future__ import annotations

import frappe

FLEET_APP = "sf_fleet"
REQUEST_DOCTYPE = "Vehicle Service Request"


def is_available() -> bool:
    """sf_fleet is installed on this site and has its service requests."""
    return FLEET_APP in frappe.get_installed_apps() and bool(frappe.db.table_exists(REQUEST_DOCTYPE))


def is_driver(user: str | None = None) -> bool:
    """The user is the Employee on at least one Vehicle. Never raises: the user's settings, which every screen of
    the app waits on, must not fail because of the fleet app."""
    try:
        if not is_available():
            return False
        from sf_fleet.service_request import employee_of, vehicles_of

        return bool(vehicles_of(employee_of(user or frappe.session.user)))
    except Exception:
        frappe.log_error(title="vansale: Vehicle screen check failed")
        return False
