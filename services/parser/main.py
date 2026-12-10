from io import BytesIO
from typing import List, Optional
import pdfplumber
from fastapi import FastAPI, File, UploadFile, HTTPException
from pydantic import BaseModel

app = FastAPI(title="DocVault Table-Aware PDF Parser")


class PageBlock(BaseModel):
    page_number: int
    block_type: str  # "text" | "table"
    content: str


class ParseResponse(BaseModel):
    page_count: int
    is_scanned: bool
    warning: Optional[str] = None
    blocks: List[PageBlock]


def format_table_as_markdown(rows: List[List[Optional[str]]]) -> str:
    cleaned_rows: List[List[str]] = []
    for row in rows:
        if not row:
            continue
        cleaned = [
            (cell or "").replace("\n", " ").replace("|", "\\|").strip()
            for cell in row
        ]
        if any(cleaned):
            cleaned_rows.append(cleaned)

    if not cleaned_rows:
        return ""

    col_count = max(len(r) for r in cleaned_rows)
    normalized = [r + [""] * (col_count - len(r)) for r in cleaned_rows]

    header = "| " + " | ".join(normalized[0]) + " |"
    separator = "| " + " | ".join(["---"] * col_count) + " |"
    body = ["| " + " | ".join(r) + " |" for r in normalized[1:]]
    return "\n".join([header, separator] + body)


def bbox_overlaps(word_bbox, table_bbox) -> bool:
    wx0, wtop, wx1, wbottom = word_bbox
    tx0, ttop, tx1, tbottom = table_bbox
    return not (wx1 < tx0 or wx0 > tx1 or wbottom < ttop or wtop > tbottom)


@app.get("/health")
def health():
    return {"status": "ok"}


@app.post("/parse", response_model=ParseResponse)
async def parse_pdf(file: UploadFile = File(...)):
    raw = await file.read()
    if not raw:
        raise HTTPException(status_code=400, detail="Empty PDF file")

    blocks: List[PageBlock] = []
    total_chars = 0

    try:
        with pdfplumber.open(BytesIO(raw)) as pdf:
            page_count = len(pdf.pages)

            for idx, page in enumerate(pdf.pages, start=1):
                found_tables = page.find_tables(
                    table_settings={
                        "vertical_strategy": "lines",
                        "horizontal_strategy": "lines",
                        "intersection_tolerance": 5,
                    }
                )
                if not found_tables:
                    found_tables = page.find_tables(
                        table_settings={
                            "vertical_strategy": "text",
                            "horizontal_strategy": "lines",
                        }
                    )

                table_bboxes = [t.bbox for t in found_tables]

                # Extract prose outside table bounding boxes so table cells aren't duplicated/garbled
                if table_bboxes:
                    non_table_page = page.filter(
                        lambda obj: obj.get("object_type") != "char"
                        or not any(
                            bbox_overlaps(
                                (obj["x0"], obj["top"], obj["x1"], obj["bottom"]),
                                tb,
                            )
                            for tb in table_bboxes
                        )
                    )
                    prose = (non_table_page.extract_text(layout=False) or "").strip()
                else:
                    prose = (page.extract_text(layout=False) or "").strip()

                if prose:
                    total_chars += len(prose)
                    blocks.append(
                        PageBlock(
                            page_number=idx,
                            block_type="text",
                            content=prose,
                        )
                    )

                for tbl in found_tables:
                    rows = tbl.extract()
                    md_table = format_table_as_markdown(rows)
                    if md_table:
                        total_chars += len(md_table)
                        blocks.append(
                            PageBlock(
                                page_number=idx,
                                block_type="table",
                                content=md_table,
                            )
                        )

    except Exception as exc:
        raise HTTPException(status_code=422, detail=f"Failed to parse PDF: {exc}") from exc

    is_scanned = page_count > 0 and total_chars < 50
    warning = (
        "This PDF appears to be scanned or image-only. Very little selectable text was found; OCR is not enabled in v1."
        if is_scanned
        else None
    )

    return ParseResponse(
        page_count=page_count,
        is_scanned=is_scanned,
        warning=warning,
        blocks=blocks,
    )
