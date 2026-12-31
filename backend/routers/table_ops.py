"""Spreadsheet export for Snip-to-Spreadsheet."""
from __future__ import annotations

import base64
import io

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

router = APIRouter(prefix="/api/table", tags=["table"])


class RowsRequest(BaseModel):
    rows: list[list[str]]
    sheet_name: str = "Sheet1"


@router.post("/xlsx")
def to_xlsx(req: RowsRequest) -> dict:
    if not req.rows:
        raise HTTPException(status_code=400, detail="No rows to export")
    from openpyxl import Workbook
    from openpyxl.styles import Font

    wb = Workbook()
    ws = wb.active
    ws.title = req.sheet_name[:31] or "Sheet1"
    for row in req.rows:
        ws.append([str(cell) for cell in row])
    for cell in ws[1]:
        cell.font = Font(bold=True)
    for col in ws.columns:
        width = max(len(str(cell.value or "")) for cell in col) + 2
        ws.column_dimensions[col[0].column_letter].width = min(60, width)
    buf = io.BytesIO()
    wb.save(buf)
    return {"ok": True, "xlsx_b64": base64.b64encode(buf.getvalue()).decode("ascii")}
