from django.db import connection
from rest_framework.decorators import api_view
from rest_framework.response import Response

@api_view(["GET"])
def health_ready(request):
    """Endpoint bắt buộc để Docker Compose và Gateway kiểm tra trạng thái sẵn sàng."""
    try:
        with connection.cursor() as cursor:
            cursor.execute("SELECT 1")
            cursor.fetchone()
    except Exception:
        return Response({
            "status": "not_ready",
            "service": "identity",
            "database": "UNAVAILABLE",
        }, status=503)
    return Response({
        "status": "ready",
        "service": "identity",
        "database": "OK",
    }, status=200)

@api_view(["GET"])
def health_live(request):
    """Endpoint liveness probe."""
    return Response({"status": "UP"}, status=200)