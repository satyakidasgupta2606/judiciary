"""Write the API's OpenAPI schema to frontend/openapi.json (the TS types are generated from it).

    python -m scripts.export_openapi && (cd ../frontend && npm run gen:api)

CI runs this and fails if the generated types differ from what is committed.
"""

from __future__ import annotations

import json
import os
from pathlib import Path

os.environ.setdefault("ENVIRONMENT", "test")

from app.main import create_app

OUT = Path(__file__).resolve().parents[2] / "frontend" / "openapi.json"

if __name__ == "__main__":
    OUT.write_text(json.dumps(create_app().openapi(), indent=2, sort_keys=True) + "\n", encoding="utf-8")
    print(f"wrote {OUT}")
