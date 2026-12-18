import importlib
import importlib.util
import os
import pkgutil

from fastapi import FastAPI
from starlette.middleware.cors import CORSMiddleware

from app import modules
from app.config import Settings, load_settings
from app.common.interceptors import form_limits
from app.common.interceptors.body_limit import BodyLimitMiddleware
from app.common.interceptors.security_headers import SecurityHeadersMiddleware
from app.common.startup_checks import assert_secure_startup
from app.common.filters.errors import install_error_handlers
from app.core.public_files import install_public_files
from app.core.schedule import lifespan
from app.common.guards.throttle import make_throttle
from app.db import make_engine


def cors_origins() -> list[str]:
    """CORS_ORIGINS, a comma list; '*' (what app.enableCors() allows) when unset."""
    listed = [o.strip() for o in os.environ.get("CORS_ORIGINS", "").split(",") if o.strip()]
    return listed or ["*"]


def create_app(settings: Settings | None = None) -> FastAPI:
    assert_secure_startup()
    settings = settings or load_settings()
    # Docs stay off: the NestJS rule is no public API schema without the proxy secret.
    app = FastAPI(title="Klinivate EMR API", docs_url=None, redoc_url=None, openapi_url=None,
                  redirect_slashes=False,  # NestJS answers 404 on a trailing slash
                  lifespan=lifespan)  # every scheduled job starts and stops here
    app.state.settings = settings
    app.state.engine = make_engine(settings.database_url)
    app.state.throttle = make_throttle(app.state.engine)
    install_error_handlers(app)
    form_limits.install()
    app.add_middleware(BodyLimitMiddleware)
    app.add_middleware(SecurityHeadersMiddleware)
    # Added last, so outermost: a 413 or a preflight carries the CORS headers too.
    app.add_middleware(CORSMiddleware, allow_origins=cors_origins(),
                       allow_methods=["GET", "HEAD", "PUT", "PATCH", "POST", "DELETE"],
                       allow_headers=["*"])
    install_public_files(app)  # /public/*, open to everyone as in NestJS
    # Every package under app/modules that has a router.py is served.
    for found in sorted(pkgutil.iter_modules(modules.__path__), key=lambda m: m.name):
        # Layered modules expose their router from module.py; older ones from router.py.
        base = f"app.modules.{found.name}"
        wired = importlib.util.find_spec(f"{base}.module") is not None
        app.include_router(importlib.import_module(f"{base}.{'module' if wired else 'router'}").router)
    return app
