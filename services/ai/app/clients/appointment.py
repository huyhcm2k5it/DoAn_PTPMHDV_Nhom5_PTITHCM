"""AP-004 read access only."""

from datetime import date
from uuid import UUID

import httpx

from app.clients.catalog import Envelope, Page
from app.reco.filters import AvailableSlot
from app.schemas import Meta


class AppointmentUnavailable(Exception):
    pass


class AppointmentClient:
    def __init__(self, http: httpx.AsyncClient, correlation_id: str):
        self.http = http
        self.cid = Meta(correlationId=correlation_id).correlationId
        if len(self.cid) > 100:
            raise ValueError("Correlation identifier too long")

    async def available(
        self, doctor: UUID, service: UUID, day: date
    ) -> list[AvailableSlot]:
        try:
            response = await self.http.get(
                "/api/v1/slots/available",
                params={
                    "doctorId": str(doctor),
                    "serviceId": str(service),
                    "date": day.isoformat(),
                },
                headers={"X-Correlation-ID": self.cid},
                follow_redirects=False,
                timeout=4,
            )
            if response.status_code != 200:
                raise AppointmentUnavailable
            items = (
                Envelope[Page[AvailableSlot]]
                .model_validate_json(response.content)
                .data.items
            )
            if any(i.doctor_id != doctor or i.service_id != service for i in items):
                raise AppointmentUnavailable
            return items
        except (ValueError, httpx.HTTPError) as e:
            raise AppointmentUnavailable from e
