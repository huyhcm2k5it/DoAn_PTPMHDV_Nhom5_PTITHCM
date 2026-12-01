"""Issue short-lived credentials locally; no public machine-token endpoint."""
import json

from django.core.management.base import BaseCommand

from app.application.token_service import SERVICE_OWNERS, generate_refund_service_credentials


class Command(BaseCommand):
    help = "Owner admin only: print a sensitive BI-007 SERVICE token/lease pair. Never log or commit it."

    def add_arguments(self, parser):
        parser.add_argument("owner", choices=SERVICE_OWNERS)

    def handle(self, *args, **options):
        self.stdout.write(json.dumps(generate_refund_service_credentials(options["owner"])))
