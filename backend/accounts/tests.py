from django.contrib.auth import get_user_model
from django.core.management import call_command
from django.urls import reverse
from rest_framework import status
from rest_framework.test import APITestCase

User = get_user_model()


class AuthEndpointsTests(APITestCase):
    def test_register_success_and_duplicate_email(self):
        url = reverse("auth-register")
        payload = {
            "email": "Alice@Example.com",
            "password": "StrongPassword123!",
            "first_name": "Alice",
        }
        response = self.client.post(url, payload, format="json")
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        self.assertIn("access", response.data)
        self.assertIn("refresh", response.data)
        self.assertEqual(response.data["user"]["email"], "alice@example.com")
        self.assertEqual(response.data["user"]["first_name"], "Alice")

        duplicate = self.client.post(url, payload, format="json")
        self.assertEqual(duplicate.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("email", duplicate.data)

    def test_register_rejects_short_password(self):
        url = reverse("auth-register")
        response = self.client.post(
            url,
            {"email": "bob@example.com", "password": "short"},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("password", response.data)

    def test_login_me_and_refresh_flow(self):
        User.objects.create_user(
            username="carol",
            email="carol@example.com",
            password="StrongPassword123!",
            first_name="Carol",
        )

        login_url = reverse("auth-login")
        bad_login = self.client.post(
            login_url,
            {"email": "carol@example.com", "password": "WrongPassword!"},
            format="json",
        )
        self.assertEqual(bad_login.status_code, status.HTTP_401_UNAUTHORIZED)
        self.assertIn("detail", bad_login.data)

        login_resp = self.client.post(
            login_url,
            {"email": "CAROL@example.com", "password": "StrongPassword123!"},
            format="json",
        )
        self.assertEqual(login_resp.status_code, status.HTTP_200_OK)
        access = login_resp.data["access"]
        refresh = login_resp.data["refresh"]

        me_url = reverse("auth-me")
        unauth_me = self.client.get(me_url)
        self.assertEqual(unauth_me.status_code, status.HTTP_401_UNAUTHORIZED)

        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {access}")
        me_resp = self.client.get(me_url)
        self.assertEqual(me_resp.status_code, status.HTTP_200_OK)
        self.assertEqual(
            set(me_resp.data.keys()),
            {"id", "username", "email", "first_name"},
        )
        self.assertEqual(me_resp.data["email"], "carol@example.com")

        self.client.credentials()
        refresh_url = reverse("auth-token-refresh")
        refresh_resp = self.client.post(
            refresh_url, {"refresh": refresh}, format="json"
        )
        self.assertEqual(refresh_resp.status_code, status.HTTP_200_OK)
        self.assertIn("access", refresh_resp.data)

    def test_seed_demo_is_idempotent_and_can_login(self):
        call_command("seed_demo")
        call_command("seed_demo")
        self.assertEqual(User.objects.filter(email="demo@relay.dev").count(), 1)

        login_resp = self.client.post(
            reverse("auth-login"),
            {"email": "demo@relay.dev", "password": "DemoPass123!"},
            format="json",
        )
        self.assertEqual(login_resp.status_code, status.HTTP_200_OK)
