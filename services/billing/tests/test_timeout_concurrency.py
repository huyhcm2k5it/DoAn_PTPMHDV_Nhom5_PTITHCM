from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from threading import Barrier, Event, local
from unittest import skipUnless
from unittest.mock import patch

from django.db import connection, connections
from django.db.models.query import QuerySet
from django.test import TestCase, TransactionTestCase
from django.utils import timezone

from app.application.settlement_service import apply_settlement_reserved, decision_payload, mark_in_doubt
from app.domain.models import Payment, Receipt, SettlementSaga
from tests.test_cancellation_settlement import charge_request, pending_settlement, reservation


def expired_attempt():
    charge, saga = pending_settlement(charge_request())
    saga.deadline_at = timezone.now() - timedelta(seconds=1)
    saga.save(update_fields=["deadline_at"])
    return charge, saga


class TimeoutStateTests(TestCase):
    def test_terminal_commit_after_candidate_scan_is_preserved(self):
        for state in ("ACCEPTED", "REJECTED"):
            charge, saga = expired_attempt()
            fetch = QuerySet._fetch_all
            committed = False

            def commit_after_scan(query):
                nonlocal committed
                first = query._result_cache is None
                fetch(query)
                if first and not committed and query.model is SettlementSaga and query._fields == ("id", "charge_id"):
                    committed = True
                    apply_settlement_reserved(reservation(charge, saga, state))

            with patch.object(QuerySet, "_fetch_all", commit_after_scan):
                self.assertEqual(mark_in_doubt(), 0)
            saga.refresh_from_db()
            self.assertEqual(saga.state, "SUCCEEDED" if state == "ACCEPTED" else "FAILED")


@skipUnless(connection.vendor == "postgresql", "Requires PostgreSQL row locks and independent sessions")
class TimeoutConcurrencyTests(TransactionTestCase):
    def run_pair(self, first, second):
        def run(operation):
            connections.close_all()
            try:
                return operation()
            finally:
                connections.close_all()

        with ThreadPoolExecutor(max_workers=2) as pool:
            futures = [pool.submit(run, op) for op in (first, second)]
            return [future.result(timeout=30) for future in futures]

    def check_terminal_before_timeout_lock(self, state):
        charge, saga = expired_attempt()
        scanned, committed = Event(), Event()
        thread = local()
        fetch = QuerySet._fetch_all

        def pause_candidate_scan(query):
            first = query._result_cache is None
            fetch(query)
            if (first and getattr(thread, "timeout", False) and query.model is SettlementSaga
                    and query._fields == ("id", "charge_id")):
                scanned.set()
                self.assertTrue(committed.wait(timeout=15))

        def timeout():
            thread.timeout = True
            return mark_in_doubt()

        def commit():
            self.assertTrue(scanned.wait(timeout=15))
            try:
                return apply_settlement_reserved(reservation(charge, saga, state))
            finally:
                committed.set()

        with patch.object(QuerySet, "_fetch_all", pause_candidate_scan):
            self.assertEqual(self.run_pair(timeout, commit), [0, "APPLIED"])
        saga.refresh_from_db()
        payment = Payment.objects.get(saga=saga)
        expected = "SUCCEEDED" if state == "ACCEPTED" else "FAILED"
        self.assertEqual((saga.state, payment.state), (expected, expected))
        self.assertEqual(decision_payload(saga, payment)["state"], expected)
        self.assertEqual(Receipt.objects.filter(charge=charge).count(), int(state == "ACCEPTED"))

    def test_success_committed_after_scan_before_timeout_lock(self):
        self.check_terminal_before_timeout_lock("ACCEPTED")

    def test_failure_committed_after_scan_before_timeout_lock(self):
        self.check_terminal_before_timeout_lock("REJECTED")

    def test_timeout_locks_first_then_late_reservation_succeeds(self):
        charge, saga = expired_attempt()
        locked, reservation_started = Event(), Event()
        thread = local()
        save = SettlementSaga.save

        def pause_timeout_save(instance, *args, **kwargs):
            result = save(instance, *args, **kwargs)
            if getattr(thread, "timeout", False) and instance.state == "IN_DOUBT":
                locked.set()
                self.assertTrue(reservation_started.wait(timeout=15))
            return result

        def timeout():
            thread.timeout = True
            return mark_in_doubt()

        def commit():
            self.assertTrue(locked.wait(timeout=15))
            reservation_started.set()
            return apply_settlement_reserved(reservation(charge, saga, "ACCEPTED"))

        with patch.object(SettlementSaga, "save", pause_timeout_save):
            self.assertEqual(self.run_pair(timeout, commit), [1, "APPLIED"])
        saga.refresh_from_db()
        self.assertEqual(saga.state, "SUCCEEDED")
        self.assertEqual(Payment.objects.get(saga=saga).state, "SUCCEEDED")
        self.assertEqual(Receipt.objects.filter(charge=charge).count(), 1)

    def test_two_timeout_workers_count_one_transition(self):
        _, saga = expired_attempt()
        ready = Barrier(2)
        fetch = QuerySet._fetch_all

        def synchronize_scan(query):
            first = query._result_cache is None
            fetch(query)
            if first and query.model is SettlementSaga and query._fields == ("id", "charge_id"):
                ready.wait(timeout=15)

        with patch.object(QuerySet, "_fetch_all", synchronize_scan):
            self.assertEqual(sorted(self.run_pair(mark_in_doubt, mark_in_doubt)), [0, 1])
        saga.refresh_from_db()
        self.assertEqual(saga.state, "IN_DOUBT")
        self.assertEqual(Payment.objects.get(saga=saga).state, "IN_DOUBT")
