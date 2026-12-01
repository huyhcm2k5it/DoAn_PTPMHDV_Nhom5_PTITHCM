from django.db import connection
from rest_framework.decorators import api_view
from rest_framework.response import Response

@api_view(["GET"])
def health_ready(request):
    """Health check endpoint kiểm tra service đã sẵn sàng nhận traffic."""
    try:
        with connection.cursor() as cursor:
            cursor.execute("SELECT 1")
            cursor.fetchone()
    except Exception:
        return Response({"status": "not_ready", "service": "billing", "database": "UNAVAILABLE"}, status=503)
    return Response({"status": "ok", "service": "billing", "database": "OK"}, status=200)

@api_view(["GET"])
def health_live(request):
    """Liveness probe endpoint kiểm tra service còn sống."""
    return Response({"status": "ok", "service": "billing"}, status=200)