from django.contrib.auth import get_user_model
from django.core.management.base import BaseCommand

User = get_user_model()

DEMO_EMAIL = "demo@relay.dev"
DEMO_PASSWORD = "DemoPass123!"
DEMO_FIRST_NAME = "Demo"


class Command(BaseCommand):
    help = "Seed an idempotent demo user account for local development."

    def handle(self, *args, **options):
        existing = User.objects.filter(email__iexact=DEMO_EMAIL).first()
        if existing is not None:
            self.stdout.write(
                self.style.SUCCESS(f"Demo user already exists: {existing.email}")
            )
            return

        username = "demo"
        if User.objects.filter(username__iexact=username).exists():
            username = DEMO_EMAIL

        User.objects.create_user(
            username=username,
            email=DEMO_EMAIL,
            password=DEMO_PASSWORD,
            first_name=DEMO_FIRST_NAME,
        )
        self.stdout.write(self.style.SUCCESS(f"Created demo user: {DEMO_EMAIL}"))
