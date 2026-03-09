"""
routers/report.py
──────────────────
Router FastAPI para generación del documento Word SORA 2.5.
"""

import logging
from typing import Any

from fastapi import APIRouter, HTTPException
from fastapi.responses import Response
from pydantic import BaseModel

from services.word_generator import generate_sora_report

logger = logging.getLogger(__name__)
router = APIRouter()


class ReportRequest(BaseModel):
    sora_data:       dict[str, Any]
    analysis_result: dict[str, Any] = {}
    airspaces:       list[dict[str, Any]] = []
    operator_info:   dict[str, Any] = {}


@router.post("/generate")
async def generate_report(req: ReportRequest) -> Response:
    """
    Genera y devuelve el fichero .docx del estudio SORA 2.5.
    El frontend recibe el fichero como attachment descargable.
    """
    try:
        docx_bytes = generate_sora_report(req.model_dump())
    except Exception as e:
        logger.exception("Error generando el informe SORA")
        raise HTTPException(500, f"Error generando el informe: {e}")

    op_name = req.sora_data.get("operation_name", "SORA").replace(" ", "_")
    filename = f"SORA_2.5_{op_name}.docx"

    return Response(
        content=docx_bytes,
        media_type=(
            "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
        ),
        headers={
            "Content-Disposition": f'attachment; filename="{filename}"',
            "Content-Length": str(len(docx_bytes)),
        },
    )
