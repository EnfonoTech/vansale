"""`vansale.steelforce.vehicle` without a site: who gets the Vehicle screen.

Run: cd ~/frappe-bench/sites && PYTHONPATH=$HOME/dev/vansale \
     ../env/bin/python -m unittest vansale.tests.test_vehicle_flag -v
"""

from __future__ import annotations

import sys
import types
import unittest
from unittest.mock import patch

import frappe

from vansale.steelforce import vehicle
from vansale.tests.test_approvals_api import SiteFreeCase


class TestIsDriver(SiteFreeCase):
    def setUp(self):
        super().setUp()
        self.apps = self._patch("frappe.get_installed_apps", return_value=["frappe", "erpnext", "sf_fleet"])
        frappe.local.db.table_exists.return_value = True
        self.log = self._patch("frappe.log_error")
        # sf_fleet's own definition of a driver, stood in for: user -> employee -> vehicles
        self.employees = {"driver@example.com": "HR-EMP-1", "clerk@example.com": "HR-EMP-2"}
        self.vehicles = {"HR-EMP-1": ["ABC 1234"]}
        rules = types.ModuleType("sf_fleet.service_request")
        rules.employee_of = lambda user=None: self.employees.get(user)
        rules.vehicles_of = lambda employee: self.vehicles.get(employee, []) if employee else []
        package = types.ModuleType("sf_fleet")
        package.service_request = rules
        modules = patch.dict(sys.modules, {"sf_fleet": package, "sf_fleet.service_request": rules})
        modules.start()
        self.addCleanup(modules.stop)

    def test_the_employee_on_a_vehicle_is_a_driver(self):
        self.assertIs(vehicle.is_driver("driver@example.com"), True)

    def test_an_employee_on_no_vehicle_is_not(self):
        self.assertIs(vehicle.is_driver("clerk@example.com"), False)

    def test_a_user_with_no_employee_is_not(self):
        self.assertIs(vehicle.is_driver("someone@example.com"), False)

    def test_the_signed_in_user_by_default(self):
        frappe.local.session.user = "driver@example.com"
        self.assertIs(vehicle.is_driver(), True)

    def test_nobody_without_sf_fleet(self):
        self.apps.return_value = ["frappe", "erpnext"]
        self.assertIs(vehicle.is_driver("driver@example.com"), False)

    def test_nobody_with_an_sf_fleet_older_than_service_requests(self):
        frappe.local.db.table_exists.return_value = False
        self.assertIs(vehicle.is_driver("driver@example.com"), False)
        frappe.local.db.table_exists.assert_called_with("Vehicle Service Request")

    def test_a_failure_is_logged_and_answers_no(self):
        sys.modules["sf_fleet.service_request"].vehicles_of = lambda employee: 1 / 0
        self.assertIs(vehicle.is_driver("driver@example.com"), False)
        self.log.assert_called_once()


if __name__ == "__main__":
    unittest.main()
