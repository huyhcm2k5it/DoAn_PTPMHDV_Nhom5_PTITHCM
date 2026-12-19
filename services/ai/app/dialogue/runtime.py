"""Composition root. The host owns the HTTP pools and verified Identity adapter."""

from app.clients.appointment import AppointmentClient
from app.clients.catalog import CatalogClient
from app.dialogue.fsm import Dialogue
from app.nlu.intent import predict_intent
from app.nlu.specialty import Specialty
from app.reco.handoff import recheck
from app.reco.rank import rank
from app.reco.search import search


def dialogue(
    model,
    version,
    catalog_http,
    appointment_http,
    facility,
    *,
    faq=None,
    specialty=None,
):
    if not facility.strip() or not version.strip():
        raise ValueError("Missing site or model version")

    def catalog(cid):
        return CatalogClient(catalog_http, cid)

    def appointments(cid):
        return AppointmentClient(appointment_http, cid)

    def predict(text):
        result = predict_intent(text, model)
        return None if result.ask_again else result.intent

    async def options(slots, cid, now):
        result = await search(slots, catalog(cid), appointments(cid), now)
        return rank(result, slots, facility)

    async def handoff(slots, card, cid, now):
        return await recheck(
            slots, card, catalog(cid), appointments(cid), now, facility
        )

    return Dialogue(
        predict,
        version,
        catalog,
        options,
        handoff,
        faq=faq,
        specialty=specialty or Specialty(),
    )
