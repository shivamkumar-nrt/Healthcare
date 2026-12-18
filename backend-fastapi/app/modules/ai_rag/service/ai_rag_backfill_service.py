"""BackfillAiMasterEmbeddings.ts: `python -m app.modules.ai_rag.service.ai_rag_backfill_service`."""

import sys

from app.config import load_settings
from app.db import make_engine
from app.modules.ai_rag.service import ai_rag_service as sync


def main() -> int:
    try:
        result = sync.backfill_all(make_engine(load_settings().database_url))
    except Exception as error:  # noqa: BLE001
        print(f"AI master embeddings backfill failed: {error}")
        return 1
    print(f"AI master embeddings backfill completed. processed={result['processed']}"
          f" failed={result['failed']}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
