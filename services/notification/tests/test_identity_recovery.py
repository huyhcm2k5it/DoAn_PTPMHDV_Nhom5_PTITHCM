import uuid
from io import StringIO
from django.core.management import call_command
from django.test import TestCase
from django.utils import timezone
from app.domain.models import DeadLetter, IdentityAccessProjection, Notification


class IdentityRecoveryTests(TestCase):
    def store(self, user, version, status='ACTIVE'):
        event = {'messageId': str(uuid.uuid4()), 'messageKind': 'EVENT', 'messageType': 'IdentityAccessChanged', 'schemaVersion': 1, 'producer': 'identity', 'aggregateId': str(user), 'aggregateVersion': version, 'correlationId': str(uuid.uuid4()), 'causationId': None, 'requestId': None, 'occurredAt': timezone.now().isoformat(), 'payload': {'userId': str(user), 'status': status, 'actorType': 'STAFF', 'capabilities': ['RECEPTION'], 'tokenVersion': version, 'phoneVerified': True, 'version': version, 'phone': '0900000000'}}
        DeadLetter.objects.create(message_id=event['messageId'], routing_key='identity.identity-access-changed.v1', envelope=event, reason='INVALID_MESSAGE')

    def test_scoped_dry_run_and_idempotent_recovery_preserve_revocation(self):
        user, other = uuid.uuid4(), uuid.uuid4()
        self.store(user, 3, 'BLOCKED')
        self.store(user, 2)  # An older arrival must never reopen access.
        self.store(other, 2)
        call_command('replay_identity_dead_letters', user_id=[user], stdout=StringIO())
        self.assertFalse(IdentityAccessProjection.objects.exists())
        for _ in range(2):
            call_command('replay_identity_dead_letters', user_id=[user], apply=True, stdout=StringIO())
        row = IdentityAccessProjection.objects.get(user_id=user)
        self.assertEqual((row.version, row.token_version, row.status), (3, 3, 'BLOCKED'))
        self.assertFalse(IdentityAccessProjection.objects.filter(user_id=other).exists())
        self.assertEqual(DeadLetter.objects.count(), 3)
        self.assertFalse(Notification.objects.exists())
