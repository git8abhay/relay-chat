import uuid

from django.contrib.auth import get_user_model
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError as DjangoValidationError
from rest_framework import serializers

User = get_user_model()


class UserSerializer(serializers.ModelSerializer):
    class Meta:
        model = User
        fields = ("id", "username", "email", "first_name")
        read_only_fields = fields


class RegisterSerializer(serializers.Serializer):
    email = serializers.EmailField(required=True)
    password = serializers.CharField(write_only=True, min_length=8)
    username = serializers.CharField(required=False, allow_blank=True, max_length=150)
    first_name = serializers.CharField(required=False, allow_blank=True, max_length=150)

    def validate_email(self, value):
        email = value.strip().lower()
        if User.objects.filter(email__iexact=email).exists():
            raise serializers.ValidationError("A user with this email already exists.")
        return email

    def validate_username(self, value):
        username = value.strip()
        if username and User.objects.filter(username__iexact=username).exists():
            raise serializers.ValidationError("A user with this username already exists.")
        return username

    def _resolve_username(self, email, explicit_username):
        if explicit_username:
            return explicit_username
        candidate = email[:150]
        if not User.objects.filter(username__iexact=candidate).exists():
            return candidate
        suffix = f"_{uuid.uuid4().hex[:6]}"
        return f"{email[:150 - len(suffix)]}{suffix}"

    def validate(self, attrs):
        username = self._resolve_username(attrs["email"], attrs.get("username", ""))
        attrs["username"] = username
        first_name = attrs.get("first_name", "").strip()
        attrs["first_name"] = first_name

        probe_user = User(
            username=username,
            email=attrs["email"],
            first_name=first_name,
        )
        try:
            validate_password(attrs["password"], user=probe_user)
        except DjangoValidationError as exc:
            raise serializers.ValidationError({"password": list(exc.messages)})

        return attrs

    def create(self, validated_data):
        return User.objects.create_user(
            username=validated_data["username"],
            email=validated_data["email"],
            password=validated_data["password"],
            first_name=validated_data.get("first_name", ""),
        )


class LoginSerializer(serializers.Serializer):
    email = serializers.EmailField(required=True)
    password = serializers.CharField(write_only=True, required=True)

    def validate_email(self, value):
        return value.strip().lower()
