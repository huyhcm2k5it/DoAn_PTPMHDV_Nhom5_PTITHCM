from unittest.mock import MagicMock, patch

from django.test import SimpleTestCase, TestCase

from app.application.settlement_service import drain_outbox
from app.domain.models import BillingEventOutbox
from app.worker.event_bus import publish_event


class PublisherConnectionTests(SimpleTestCase):
    def test_owned_connection_is_closed_after_success(self):
        connection = MagicMock()
        with patch("app.worker.event_bus.get_rabbitmq_connection", return_value=connection):
            self.assertTrue(publish_event("test.exchange", "test.route", {}))
        connection.close.assert_called_once()
        connection.channel.return_value.confirm_delivery.assert_called_once()
        self.assertTrue(connection.channel.return_value.basic_publish.call_args.kwargs["mandatory"])

    def test_owned_connection_is_closed_when_publish_or_declare_fails(self):
        for operation in ("basic_publish", "exchange_declare", "confirm_delivery"):
            with self.subTest(operation=operation):
                connection = MagicMock()
                getattr(connection.channel.return_value, operation).side_effect = RuntimeError("broker failure")
                with patch("app.worker.event_bus.get_rabbitmq_connection", return_value=connection):
                    self.assertFalse(publish_event("test.exchange", "test.route", {}))
                connection.close.assert_called_once()

    def test_shared_worker_channel_opens_no_extra_connection(self):
        channel = MagicMock()
        with patch("app.worker.event_bus.get_rabbitmq_connection") as connect:
            for _ in range(50):
                self.assertTrue(publish_event("test.exchange", "test.route", {}, publisher_channel=channel))
        connect.assert_not_called()
        channel.connection.close.assert_not_called()
        channel.confirm_delivery.assert_not_called()  # Worker enables confirms once.
        self.assertEqual(channel.basic_publish.call_count, 50)

    def test_open_shared_channel_keeps_unconfirmed_message_for_retry(self):
        channel = MagicMock()
        channel.basic_publish.side_effect = RuntimeError("unroutable")
        self.assertFalse(publish_event("test.exchange", "test.route", {}, publisher_channel=channel))
        channel.connection.close.assert_not_called()

    def test_closed_shared_channel_returns_control_to_worker_reconnect(self):
        channel = MagicMock()
        channel.is_open = False
        channel.basic_publish.side_effect = RuntimeError("closed channel")
        with self.assertRaises(RuntimeError):
            publish_event("test.exchange", "test.route", {}, publisher_channel=channel)


class OutboxPublishTests(TestCase):
    def setUp(self):
        self.entry = BillingEventOutbox.objects.create(
            event_type="SettlementDecision", exchange="umc.events.billing.v1",
            routing_key="billing.settlement-decision.v1", payload={"fixture": True},
        )

    def test_confirmed_shared_publish_marks_outbox(self):
        channel = MagicMock()
        with patch("app.worker.event_bus.publish_event", return_value=True) as publish:
            drain_outbox(publisher_channel=channel)
        self.assertIs(publish.call_args.kwargs["publisher_channel"], channel)
        self.entry.refresh_from_db()
        self.assertIsNotNone(self.entry.published_at)
        self.assertEqual(self.entry.attempts, 1)

    def test_failed_shared_publish_retains_outbox(self):
        with patch("app.worker.event_bus.publish_event", return_value=False):
            drain_outbox(publisher_channel=MagicMock())
        self.entry.refresh_from_db()
        self.assertIsNone(self.entry.published_at)
        self.assertEqual(self.entry.attempts, 1)
