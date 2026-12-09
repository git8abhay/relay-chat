from django.db.models import Count, OuterRef, Subquery
from rest_framework import viewsets
from rest_framework.permissions import IsAuthenticated

from .models import Conversation, Message
from .serializers import ConversationDetailSerializer, ConversationSummarySerializer


class ConversationViewSet(viewsets.ModelViewSet):
    permission_classes = [IsAuthenticated]
    lookup_field = "id"
    http_method_names = ["get", "post", "patch", "delete", "head", "options"]

    def get_queryset(self):
        queryset = Conversation.objects.filter(user=self.request.user)
        if self.action == "retrieve":
            return queryset.prefetch_related("messages")

        latest_message = (
            Message.objects.filter(conversation=OuterRef("pk"))
            .order_by("-created_at")
            .values("content")[:1]
        )
        return queryset.annotate(
            annotated_message_count=Count("messages"),
            annotated_last_message=Subquery(latest_message),
        )

    def get_serializer_class(self):
        if self.action == "retrieve":
            return ConversationDetailSerializer
        return ConversationSummarySerializer

    def perform_create(self, serializer):
        title = serializer.validated_data.get("title") or "New conversation"
        serializer.save(user=self.request.user, title=title)
