from rest_framework import serializers

from .models import Conversation, Message


class MessageSerializer(serializers.ModelSerializer):
    class Meta:
        model = Message
        fields = ("id", "role", "content", "mode", "created_at")
        read_only_fields = fields


class ConversationSummarySerializer(serializers.ModelSerializer):
    title = serializers.CharField(required=False, allow_blank=True, max_length=255)
    message_count = serializers.SerializerMethodField()
    last_message_preview = serializers.SerializerMethodField()

    class Meta:
        model = Conversation
        fields = (
            "id",
            "title",
            "message_count",
            "last_message_preview",
            "created_at",
            "updated_at",
        )
        read_only_fields = (
            "id",
            "message_count",
            "last_message_preview",
            "created_at",
            "updated_at",
        )

    def get_message_count(self, obj):
        annotated = getattr(obj, "annotated_message_count", None)
        if annotated is not None:
            return annotated
        return obj.messages.count()

    def get_last_message_preview(self, obj):
        if hasattr(obj, "annotated_last_message"):
            content = obj.annotated_last_message
        else:
            last_msg = obj.messages.order_by("-created_at").values_list("content", flat=True).first()
            content = last_msg
        if not content:
            return ""
        compact = " ".join(content.split())
        if len(compact) <= 120:
            return compact
        return f"{compact[:117].rstrip()}..."

    def validate_title(self, value):
        cleaned = value.strip()
        if self.instance is not None and not cleaned:
            raise serializers.ValidationError("Title cannot be empty.")
        return cleaned or "New conversation"


class ConversationDetailSerializer(serializers.ModelSerializer):
    messages = MessageSerializer(many=True, read_only=True)

    class Meta:
        model = Conversation
        fields = ("id", "title", "created_at", "updated_at", "messages")
        read_only_fields = fields
