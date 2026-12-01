"""Bootstrap consumer projections through Identity's durable, versioned outbox."""
from django.core.management.base import BaseCommand
from django.db import transaction

from app.application.access_events import publish_access
from app.domain.models import User


class Command(BaseCommand):
    help = "Republish current users as new IdentityAccessChanged versions; run the Identity worker to deliver."

    def handle(self, *args, **options):
        count = 0
        for user_id in User.objects.order_by("id").values_list("id", flat=True).iterator():
            with transaction.atomic():
                user = User.objects.select_for_update().get(id=user_id)
                publish_access(user)
            count += 1
        self.stdout.write(f"Queued {count} current account access events.")
