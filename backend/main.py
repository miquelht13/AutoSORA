"""
SORA 2.5 Web App - Backend Principal
FastAPI application que actúa como proxy de Enaire y motor de generación de reportes.
"""

import os
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from dotenv import load_dotenv

from routers import airspace, report

load_dotenv()

app = FastAPI(
    title="SORA 2.5 Tool API",
    description="API para automatización de estudios SORA 2.5 con datos de Enaire",
    version="1.0.0",
)

# ── CORS ─────────────────────────────────────────────────────────────────────
# En producción reemplazar "*" por el dominio del frontend.
app.add_middleware(
    CORSMiddleware,
    allow_origins=os.getenv("ALLOWED_ORIGINS", "*").split(","),
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# ── Routers ───────────────────────────────────────────────────────────────────
app.include_router(airspace.router, prefix="/api/airspace", tags=["Airspace"])
app.include_router(report.router,   prefix="/api/report",   tags=["Report"])


@app.get("/api/health")
async def health():
    return {"status": "ok", "service": "SORA 2.5 Tool API"}
