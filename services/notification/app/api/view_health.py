from django.db import connection
from rest_framework.decorators import api_view
from rest_framework.response import Response

@api_view(["GET"])
def health_ready(request):
    try:
        with connection.cursor() as cursor:
            cursor.execute("SELECT 1")
            cursor.fetchone()
    except Exception:
        return Response({"status": "not_ready", "service": "notification", "database": "UNAVAILABLE"}, status=503)
    return Response({"status": "ready", "service": "notification", "database": "OK"}, status=200)

@api_view(["GET"])
def health_live(request):
    return Response({"status": "live", "service": "notification"}, status=200)