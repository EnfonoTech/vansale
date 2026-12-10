"""Desk impersonation (User > Impersonate) and the web app, without a site.

Run: cd ~/frappe-bench/sites && PYTHONPATH=$HOME/dev/vansale \
     ../env/bin/python -m unittest vansale.tests.test_impersonation -v
"""

from __future__ import annotations

import unittest

import frappe

from vansale.api import auth
from vansale.steelforce import approvals_push
from vansale.tests.test_approvals_api import SiteFreeCase
from vansale.utils.impersonation import impersonated_by


def signed_in(user: str, impersonator: str | None = None) -> None:
    """The request's session as Frappe v15 keeps it: the impersonator is in the session data."""
    data = frappe._dict(impersonated_by=impersonator) if impersonator else frappe._dict()
    frappe.local.session = frappe._dict(user=user, data=data)


class TestImpersonatedBy(SiteFreeCase):
    def test_the_administrator_while_impersonating(self):
        signed_in("driver@example.com", "Administrator")
        self.assertEqual(impersonated_by(), "Administrator")

    def test_nobody_in_the_user_own_session(self):
        signed_in("driver@example.com")
        self.assertIsNone(impersonated_by())

    def test_nobody_for_a_token_call_which_has_no_session_data(self):
        frappe.local.session = frappe._dict(user="driver@example.com")
        self.assertIsNone(impersonated_by())


class TestWhoAmI(SiteFreeCase):
    def setUp(self):
        super().setUp()
        frappe.local.db.get_value.return_value = frappe._dict(
            full_name="Driver One", email="driver@example.com", language="ar"
        )
        frappe.local.db.exists.return_value = "PIN-0001"
        self.require_pin = self._patch("vansale.api.auth._require_pin_for", return_value=True)

    def test_the_user_the_session_belongs_to(self):
        signed_in("driver@example.com")
        self.assertEqual(
            auth.whoami(),
            {
                "user": "driver@example.com",
                "full_name": "Driver One",
                "email": "driver@example.com",
                "language": "ar",
                "has_pin": True,
                "require_pin": True,
                "impersonated_by": None,
            },
        )
        self.require_pin.assert_called_once_with("driver@example.com")

    def test_names_the_administrator_impersonating_them(self):
        signed_in("driver@example.com", "Administrator")
        answer = auth.whoami()
        self.assertEqual(answer["user"], "driver@example.com")
        self.assertEqual(answer["impersonated_by"], "Administrator")

    def test_never_hands_out_an_api_token(self):
        signed_in("driver@example.com", "Administrator")
        self.assertFalse({"api_key", "api_secret"} & set(auth.whoami()))

    def test_a_user_with_no_pin_and_no_name(self):
        frappe.local.db.get_value.return_value = None
        frappe.local.db.exists.return_value = None
        signed_in("driver@example.com")
        answer = auth.whoami()
        self.assertEqual(answer["full_name"], "driver@example.com")
        self.assertEqual(answer["email"], "driver@example.com")
        self.assertEqual(answer["language"], "en")
        self.assertIs(answer["has_pin"], False)

    def test_a_guest_is_refused(self):
        signed_in("Guest")
        with self.assertRaises(frappe.AuthenticationError):
            auth.whoami()


class TestPinWhileImpersonating(SiteFreeCase):
    def setUp(self):
        super().setUp()
        if auth.bcrypt is None:
            self.skipTest("bcrypt is not installed")
        self.get_doc = self._patch("frappe.get_doc")
        self.secret = self._patch("vansale.api.auth.get_or_create_stable_secret", return_value=("key", "secret"))

    def test_setting_a_pin_is_refused_and_nothing_is_written(self):
        signed_in("driver@example.com", "Administrator")
        with self.assertRaises(frappe.PermissionError):
            auth.setup_pin("1234")
        self.get_doc.assert_not_called()
        frappe.local.db.commit.assert_not_called()

    def test_changing_the_pin_is_refused(self):
        signed_in("driver@example.com", "Administrator")
        with self.assertRaises(frappe.PermissionError):
            auth.change_pin("1234", "5678")
        self.get_doc.assert_not_called()

    def test_the_user_still_sets_their_own_pin(self):
        signed_in("driver@example.com")
        frappe.local.db.get_value.return_value = None
        answer = auth.setup_pin("1234")
        self.assertEqual(answer["user"], "driver@example.com")
        self.get_doc.return_value.insert.assert_called_once_with(ignore_permissions=True)


class TestPushWhileImpersonating(SiteFreeCase):
    def test_turning_notifications_on_is_refused(self):
        enabled = self._patch("vansale.steelforce.approvals_push.is_enabled", return_value=True)
        signed_in("driver@example.com", "Administrator")
        with self.assertRaises(frappe.PermissionError):
            approvals_push.push_subscribe("https://push.example.com/abc", "p256dh", "auth")
        enabled.assert_not_called()


if __name__ == "__main__":
    unittest.main()
