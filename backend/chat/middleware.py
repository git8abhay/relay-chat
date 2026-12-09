from urllib.parse import parse_qs

from channels.db import database_sync_to_async
from django.contrib.auth import get_user_model
from django.contrib.auth.models import AnonymousUser
from rest_framework_simplejwt.exceptions import InvalidToken, TokenError
from rest_framework_simplejwt.tokens import AccessToken

User = get_user_model()


@database_sync_to_async
def get_user_for_token(raw_token):
    if not raw_token:
        return AnonymousUser()

    try:
        validated_token = AccessToken(raw_token)
        user_id = validated_token.get("user_id")
        if user_id is None:
            return AnonymousUser()
        user = User.objects.filter(id=user_id, is_active=True).first()
        return user if user is not None else AnonymousUser()
    except (InvalidToken, TokenError):
        return AnonymousUser()


class JWTAuthMiddleware:
    """Attach an authenticated Django user to WebSocket scope from ?token=<jwt>."""

    def __init__(self, inner):
        self.inner = inner

    async def __call__(self, scope, receive, send):
        query_bytes = scope.get("query_string", b"")
        query_params = parse_qs(query_bytes.decode("utf-8"))
        token_values = query_params.get("token", [])
        raw_token = token_values[0].strip() if token_values else ""

        scope["user"] = await get_user_for_token(raw_token)
        return await self.inner(scope, receive, send)
