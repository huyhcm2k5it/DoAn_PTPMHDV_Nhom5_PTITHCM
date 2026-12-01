"""Recover scoped Identity snapshots rejected before a validator deployment."""
import uuid
from collections import Counter

from django.core.management.base import BaseCommand
from django.db import transaction

from app.application.identity_projection import validate
from app.domain.models import DeadLetter
from app.worker.consumer import route_event

ROUTING_KEY = 'identity.identity-access-changed.v1'


class Command(BaseCommand):
    help = 'Validate/replay stored Identity events for explicitly selected users; retain error-store history.'

    def add_arguments(self, parser):
        parser.add_argument('--user-id', action='append', type=uuid.UUID, required=True)
        parser.add_argument('--apply', action='store_true', help='Without this flag, validate only.')

    def handle(self, *args, **options):
        users = [str(value) for value in options['user_id']]
        rows = DeadLetter.objects.filter(routing_key=ROUTING_KEY, envelope__payload__userId__in=users).order_by('created_at', 'pk')
        counts = Counter()
        for row in rows.iterator():
            try:
                validate(row.envelope)
                if options['apply']:
                    # Normal handler supplies inbox deduplication, row locks, monotonic
                    # version/token checks, and an atomic rollback for invalid events.
                    with transaction.atomic():
                        outcome = route_event(ROUTING_KEY, row.envelope)
                    counts[outcome] += 1
                else:
                    counts['VALID'] += 1
            except (ValueError, KeyError, TypeError):
                counts['INVALID'] += 1
        # No envelopes, phone numbers or tokens in operational output.
        self.stdout.write(('APPLY ' if options['apply'] else 'DRY_RUN ') + ' '.join(f'{key}={value}' for key, value in sorted(counts.items())))
