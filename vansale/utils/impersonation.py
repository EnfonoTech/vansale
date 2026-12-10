"""Who is acting as the signed-in user, when it is not themselves.

Frappe v15's desk lets the Administrator open a user's session from the User
form (Impersonate). The browser's session cookie then belongs to that user, so
the web app, which runs on the same cookie, acts as them too. Frappe marks the
session with the Administrator's name (`impersonated_by` in the session data,
the same value the desk's "Impersonating" pill and Version log read).
"""

from __future__ import annotations

import frappe


def impersonated_by() -> str | None:
    """The user impersonating the signed-in user, or None.

    A call signed with an API token (the APK) runs without a session, so it is
    never impersonated.
    """
    session = getattr(frappe.local, "session", None) or {}
    data = session.get("data") or {}
    return data.get("impersonated_by") or None
